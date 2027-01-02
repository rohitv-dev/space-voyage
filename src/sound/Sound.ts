/**
 * The sound of the game, and the only thing to use from outside. Space is silent: all of it is our own. A fault in here
 * makes it silent and goes no further.
 */
import { gainInto, unit } from './audio';
import { Effects } from './Effects';
import { GeneratedMusic } from './GeneratedMusic';
import { type Mood, musicMoodOf, QUIET } from './mood';
import type { MakeMusic, Music } from './Music';
import type { WarpCues } from '../game/warpCues';
import { WarpSound } from './WarpSound';

/** The one place that chooses the music. */
const chooseMusic: MakeMusic = (context, out) => new GeneratedMusic(context, out);

/** Seconds: how often more is arranged, and how far ahead. Timers are slowed to once a second in the background. */
const EVERY = 0.25, AHEAD = 3;
/** All that is heard is made this much louder, so that their levels keep their balance and none needs a loud device. */
const LOUDNESS = 3.6;
/** Milliseconds for the sound to fade before the context rests: when the page is hidden, and when it is stopped. */
const HIDING = 300, STOPPING = 2500;
/** Hidden in a warp it rests at once, as the picture stops at once and the sound's clock must not run on past it. */
const HIDING_WARP = 50;

/** Whether the player has yet to click, tap or press a key, where the browser tells. */
const untouched = (): boolean => typeof navigator !== 'undefined' && navigator.userActivation?.hasBeenActive === false;

interface Parts {
  readonly context: BaseAudioContext;
  readonly master: GainNode;
  readonly music: Music;
  readonly effects: Effects;
  /** Nothing if it could not be made. */
  readonly warp?: WarpSound;
}

export class Sound {
  private parts: Parts | null = null;
  private mood: Mood = QUIET;
  private playing = false;
  private music = true;
  private readonly volume = { music: 0.8, effects: 0.8 };
  private hidden = false;
  private broken = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  private sleep: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly makeContext: () => BaseAudioContext = () => new AudioContext(),
    private readonly makeMusic: MakeMusic = chooseMusic,
  ) {}

  /**
   * Makes all that takes long (some 50 ms) and leaves it at rest, so that a later start, which may come in flight, only
   * has to wake it. For one who has the sound off.
   */
  prepare(): void {
    this.safely(() => {
      if (this.parts) return;
      this.parts = this.build();
      this.suspend(); // some browsers would let it run already
    });
  }

  /**
   * Browsers let sound be heard only after a tap or a key: call this from one. Called before, it makes all that takes
   * long and holds it still, so that the tap or key only has to wake it.
   */
  start(): void {
    this.safely(() => {
      this.parts ??= this.build();
      // Some browsers would let it play already.
      if (untouched()) this.suspend();
      const was = this.playing;
      this.playing = true;
      this.wake();
      if (was) return;
      const { music, effects } = this.parts;
      music.setVolume(this.volume.music);
      effects.setVolume(this.volume.effects);
      music.setMood(musicMoodOf(this.mood));
      effects.setMood(this.mood);
      if (this.music) music.start();
      effects.start();
      // A context that renders to memory has no time of its own to keep: update() is called for it.
      if (!('startRendering' in this.parts.context)) this.timer = setInterval(() => this.update(), EVERY * 1000);
      this.update();
    });
  }

  /** A soft chime, if the sound is playing. None is kept for later while it is held still. */
  chime(): void {
    this.safely(() => {
      if (this.playing && (this.parts?.context as AudioContext).state !== 'suspended') this.parts!.effects.chime();
    });
  }

  /** The sounds of a warp jump. Like the chime, one that begins while the sound is not playing is not heard at all. */
  readonly warp: WarpCues = {
    enter: (near) => this.safely(() => {
      if (this.playing && (this.parts?.context as AudioContext).state !== 'suspended') this.parts!.warp?.enter(near);
    }),
    tunnel: () => this.safely(() => this.parts?.warp?.tunnel()),
    arrive: (seconds) => this.safely(() => this.parts?.warp?.arrive(seconds)),
    end: () => this.safely(() => this.parts?.warp?.end()),
  };

  /** May be called every frame. */
  setMood(mood: Mood): void {
    this.mood = mood;
    this.safely(() => {
      this.parts?.music.setMood(musicMoodOf(mood));
      this.parts?.effects.setMood(mood);
    });
  }

  stop(): void {
    this.safely(() => {
      // Asked again and again while off: the rest must not be put off each time.
      if (!this.playing) return;
      this.playing = false;
      clearInterval(this.timer);
      this.parts?.music.stop();
      this.parts?.effects.stop();
      this.parts?.warp?.end();
      this.rest(STOPPING);
    });
  }

  /** The music alone; the effects go on. */
  playMusic(on: boolean): void {
    this.music = on;
    this.safely(() => {
      if (!this.parts || !this.playing) return;
      if (on) this.parts.music.start();
      else this.parts.music.stop();
      this.update();
    });
  }

  setMusicVolume(volume: number): void {
    this.volume.music = unit(volume);
    this.safely(() => this.parts?.music.setVolume(this.volume.music));
  }

  setEffectsVolume(volume: number): void {
    this.volume.effects = unit(volume);
    this.safely(() => this.parts?.effects.setVolume(this.volume.effects));
  }

  /** Arranges what is heard up to this time of the audio clock. */
  update(until?: number): void {
    this.safely(() => {
      if (!this.parts || !this.playing) return;
      const to = until ?? this.parts.context.currentTime + AHEAD;
      this.parts.music.update(to);
      this.parts.effects.update(to);
    });
  }

  /** Silent while the page is hidden. */
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    this.safely(() => {
      if (!this.parts) return;
      const { context, master, warp } = this.parts, soon = hidden && warp?.sounding;
      master.gain.cancelScheduledValues(context.currentTime);
      master.gain.setTargetAtTime(hidden ? 0 : 1, context.currentTime, soon ? 0.012 : hidden ? 0.04 : 0.4);
      if (hidden) this.rest(soon ? HIDING_WARP : HIDING);
      else if (this.playing) this.wake();
      else this.rest(STOPPING);
    });
  }

  /** Call at a tap too: a phone stops the sound for a call, and may need one to go on. */
  wake(): void {
    this.safely(() => {
      const context = this.parts?.context;
      // Asked even of one that says 'running': it says so still just after it was told to suspend.
      if (!context || !this.playing || this.hidden || untouched() || !('close' in context)) return;
      clearTimeout(this.sleep);
      // Should the rest have just begun, this comes after it and undoes it.
      (context as AudioContext).resume().catch(() => {});
    });
  }

  /** Once it has faded, the context rests. */
  private rest(after: number): void {
    clearTimeout(this.sleep);
    this.sleep = setTimeout(() => this.safely(() => this.suspend()), after);
  }

  private suspend(): void {
    const context = this.parts?.context;
    // One that renders to memory is left alone.
    if (context && 'suspend' in context && 'close' in context) void (context as AudioContext).suspend().catch(() => {});
  }

  private build(): Parts {
    // An iPhone's silent switch mutes it, and the player's own music plays on beside it.
    const session = typeof navigator === 'undefined' ? undefined : (navigator as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'ambient';
    const context = this.makeContext();
    // Only the loudest moments reach the limiter.
    const limit = context.createDynamicsCompressor();
    limit.threshold.value = -10;
    limit.knee.value = 8;
    limit.ratio.value = 8;
    limit.attack.value = 0.02;
    limit.release.value = 0.6;
    // The compressor raises what it is given by a fixed amount; this takes that back.
    limit.connect(gainInto(context, context.destination, 0.7));
    const master = gainInto(context, gainInto(context, limit, LOUDNESS), 1);
    // The music alone is turned down in a warp's tunnel.
    const duck = gainInto(context, master, 1), effects = new Effects(context, master);
    let warp: WarpSound | undefined;
    try { warp = new WarpSound(context, effects.volume, duck.gain); } catch (error) { console.warn('The sound of the warp failed.', error); }
    return { context, master, music: this.makeMusic(context, duck), effects, warp };
  }

  private safely(run: () => void): void {
    if (this.broken) return;
    try {
      run();
    } catch (error) {
      this.broken = true;
      clearInterval(this.timer);
      console.warn('The sound stopped.', error);
      try {
        this.parts?.master.disconnect();
        void (this.parts?.context as AudioContext | undefined)?.close?.().catch(() => {});
      } catch { /* silent already */ }
    }
  }
}
