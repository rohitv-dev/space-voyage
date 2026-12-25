/**
 * Quiet phrases, made as they are heard: a few short soft notes over chords of a wandering key (harmony.ts), with a
 * breath of filtered noise under them, and then a rest. Brightness, register, loudness and how much is played wander at
 * their own pace, so nothing comes round again. No note is held: each comes gently and at once begins to fade.
 */
import { gainInto, Glide, lowpassInto, noiseBuffer, softWave, unit } from './audio';
import { between, Harmony, noteFor, Wander } from './harmony';
import type { MusicMood } from './mood';
import type { Music } from './Music';

interface Style {
  /** Notes in a phrase. */
  readonly notes: readonly [number, number];
  /** Seconds a note lasts, most of them fading. */
  readonly length: readonly [number, number];
  /** Seconds from one note of a phrase to the next. */
  readonly apart: readonly [number, number];
  /** Seconds of silence after a phrase. */
  readonly rest: readonly [number, number];
  /** Loudness of one note, and of the breath under a phrase. */
  readonly level: number;
  readonly breath: number;
  /** Where the low-pass lies, on average. */
  readonly hertz: number;
  /** Seconds a chord lasts. */
  readonly chord: readonly [number, number];
}

const STYLES: Record<MusicMood, Style> = {
  warm: {
    notes: [2, 5], length: [6, 11], apart: [1.2, 3.5], rest: [3, 10], level: 0.05, breath: 0.3, hertz: 850,
    chord: [20, 50],
  },
  open: {
    notes: [2, 4], length: [7, 12], apart: [1.8, 4.5], rest: [5, 14], level: 0.048, breath: 0.3, hertz: 750,
    chord: [25, 60],
  },
  sparse: {
    notes: [1, 3], length: [8, 13], apart: [2.5, 6], rest: [10, 24], level: 0.05, breath: 0.28, hertz: 650,
    chord: [35, 75],
  },
  hush: {
    notes: [1, 1], length: [9, 14], apart: [4, 8], rest: [25, 60], level: 0.014, breath: 0.07, hertz: 500,
    chord: [60, 120],
  },
};

/** Strengths of harmonics: all close to a pure tone, so that nothing rings high. */
const WAVES = [[1, 0.1], [1, 0.22, 0.05], [1, 0.04, 0.09]];

/** Seconds, the time constants of the fades. */
const CHANGE = 3.5, BEGIN = 1.5, END = 0.3;
/** After this long, in seconds, a mood that was left is silent and makes no more notes. */
const GONE = 20;
/** MIDI notes: from about 165 to 440 Hz, which a phone's speaker plays without shrillness. */
const RANGE = [52, 69] as const;
/** Seconds of the noise that the breaths are made of. */
const NOISE = 7;

const hertzOf = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** One mood: its own fader and filter, and what wanders. */
interface Part {
  readonly style: Style;
  readonly fade: Glide;
  readonly into: AudioNode;
  readonly brightness: Glide;
  readonly loudness: Glide;
  /** When the next phrase begins. */
  next: number;
  /** The last note played. */
  last: number | null;
  /** How long the rests are, how high, and how bright and loud. */
  readonly density: Wander;
  readonly register: Wander;
  readonly bright: Wander;
  readonly swell: Wander;
  /** When it was left; infinite while it is the mood. */
  left: number;
}

/** What one start to stop has made. */
interface Session {
  readonly out: GainNode;
  readonly waves: readonly PeriodicWave[];
  readonly noise: AudioBuffer;
  readonly harmony: Harmony;
  readonly parts: Map<MusicMood, Part>;
  readonly sounding: Set<AudioScheduledSourceNode>;
  /** The notes of all moods that are sounding or arranged: one mood fading into another is heard with it. */
  held: Held[];
}

interface Held { readonly midi: number; readonly from: number; readonly end: number }
/** Seconds two notes may overlap without regard to one another: the end of one is faint. */
const FAINT = 3;

export class GeneratedMusic implements Music {
  private readonly volume: GainNode;
  private readonly level: Glide;
  private mood: MusicMood = 'open';
  private session: Session | null = null;

  constructor(private readonly context: BaseAudioContext, out: AudioNode) {
    this.volume = gainInto(context, out, 1);
    this.level = new Glide(this.volume.gain);
    noiseBuffer(context, NOISE); // takes long, so made before it is wanted
  }

  setVolume(volume: number): void {
    const now = this.context.currentTime;
    this.level.to(unit(volume), now, now, 0.15);
  }

  start(): void {
    if (this.session) return;
    const context = this.context;
    this.session = {
      out: gainInto(context, this.volume, 1), waves: WAVES.map((wave) => softWave(context, wave)),
      noise: noiseBuffer(context, NOISE), harmony: new Harmony(), parts: new Map(), sounding: new Set(), held: [],
    };
    this.turnTo(this.mood, BEGIN);
  }

  setMood(mood: MusicMood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    if (this.session) this.turnTo(mood, CHANGE);
  }

  stop(): void {
    const session = this.session;
    if (!session) return;
    this.session = null;
    const now = this.context.currentTime;
    session.out.gain.setTargetAtTime(0, now, END);
    for (const source of session.sounding) source.stop(now + 8 * END);
  }

  update(until: number): void {
    const session = this.session;
    if (!session) return;
    const now = this.context.currentTime;
    for (const part of session.parts.values()) {
      if (now - part.left > GONE) continue;
      const { style } = part;
      part.brightness.to(style.hertz * (0.7 + 0.6 * part.bright.at(now)), now, now, 4);
      part.loudness.to(0.7 + 0.45 * part.swell.at(now), now, now, 4);
      // After a sleep, go on from now rather than making up for the lost time.
      // A little late is only the time to the next call: then at once.
      if (part.next < now) part.next = now - part.next > 2 ? now + Math.random() * 3 : now;
      // In the order of time, so that the chords follow one another however far ahead this arranges.
      while (part.next < until) this.phrase(session, part);
    }
  }

  private turnTo(mood: MusicMood, seconds: number): void {
    const session = this.session!, now = this.context.currentTime;
    let part = session.parts.get(mood);
    if (!part) {
      const style = STYLES[mood], fader = gainInto(this.context, session.out, 0);
      const swell = gainInto(this.context, fader, 1), into = lowpassInto(this.context, swell, style.hertz);
      part = {
        style, fade: new Glide(fader.gain), into, brightness: new Glide(into.frequency, style.hertz),
        loudness: new Glide(swell.gain, 1), next: 0, last: null,
        density: new Wander([40, 110]), register: new Wander([50, 130]),
        bright: new Wander([20, 60]), swell: new Wander([30, 90]), left: -Infinity,
      };
      session.parts.set(mood, part);
    }
    // One that had fallen silent starts afresh, at once.
    if (now - part.left > GONE) part.next = now + 0.05;
    for (const [name, other] of session.parts) {
      if (name === mood) continue;
      other.left = Math.min(other.left, now);
      other.fade.to(0, now, now, seconds);
    }
    part.left = Infinity;
    part.fade.to(1, now, now, seconds);
  }

  /** A few notes, one after another, and a breath under them; then silence. */
  private phrase(session: Session, part: Part): void {
    const { style } = part, begin = part.next;
    const chord = session.harmony.at(begin, style.chord);
    const count = Math.round(between(style.notes));
    let start = begin, end = begin;
    for (let i = 0; i < count; i++) {
      end = Math.max(end, this.note(session, part, start));
      start += between(style.apart);
    }
    this.breath(session, part, chord.root, begin, end);
    // Where the music is at its fullest the rests are shorter.
    part.next = end + between(style.rest) * (1.5 - part.density.at(begin));
  }

  /** One soft note, which fades from soon after it begins. Returns when it has ended. */
  private note(session: Session, part: Part, start: number): number {
    const { style } = part, length = between(style.length), end = start + length;
    const chord = session.harmony.at(start, style.chord);
    const centre = 57 + 9 * part.register.at(start);
    const midi = noteFor(chord.notes, RANGE, centre, part.last, this.heard(session, start, end));
    if (midi === null) return start;

    const attack = between([1.5, 3.5]);
    const { envelope, panned, nodes } = this.envelope(part.into, 0.7);
    const gain = envelope.gain, top = style.level * between([0.6, 1.1]) * panned, left = length - attack;
    gain.setValueAtTime(0, start);
    gain.linearRampToValueAtTime(top, start + attack);
    gain.linearRampToValueAtTime(top * 0.4, start + attack + 0.25 * left);
    gain.linearRampToValueAtTime(top * 0.12, start + attack + 0.6 * left);
    gain.linearRampToValueAtTime(0, end);

    const oscillator = this.context.createOscillator();
    oscillator.setPeriodicWave(session.waves[Math.floor(Math.random() * session.waves.length)]);
    oscillator.frequency.value = hertzOf(midi);
    oscillator.connect(envelope);
    oscillator.start(start);
    oscillator.stop(end);
    this.keep(session, oscillator, nodes);
    session.held.push({ midi, from: start, end });
    part.last = midi;
    return end;
  }

  /** Air: noise through a broad band, near the chord's root but with no pitch that could be named. */
  private breath(session: Session, part: Part, root: number, start: number, end: number): void {
    if (end <= start) return;
    const { envelope, panned, nodes } = this.envelope(part.into, 1.2);
    const gain = envelope.gain, top = part.style.breath * between([0.6, 1.2]) * panned, length = end - start;
    gain.setValueAtTime(0, start);
    gain.linearRampToValueAtTime(top * 0.7, start + 0.2 * length);
    gain.linearRampToValueAtTime(top, start + 0.4 * length);
    gain.linearRampToValueAtTime(top * 0.3, start + 0.7 * length);
    gain.linearRampToValueAtTime(0, end);

    const noise = this.context.createBufferSource(), band = this.context.createBiquadFilter();
    noise.buffer = session.noise;
    noise.loop = true;
    band.type = 'bandpass';
    band.frequency.value = hertzOf(60 + root) * between([0.8, 1.25]);
    band.Q.value = 0.9;
    noise.connect(band).connect(envelope);
    noise.start(start, Math.random() * NOISE);
    noise.stop(end);
    this.keep(session, noise, [band, ...nodes]);
  }

  /** The notes that will be heard along with one from start to end. */
  private heard(session: Session, start: number, end: number): number[] {
    const now = this.context.currentTime;
    session.held = session.held.filter((held) => held.end > now);
    return session.held.filter((held) => held.end > start + FAINT && end > held.from + FAINT).map((held) => held.midi);
  }

  /**
   * A silent gain for one note, placed somewhere between left and right where that can be done. `panned` makes up for
   * what the placing takes from the loudness; `nodes` are what to let go of when the note has ended.
   */
  private envelope(into: AudioNode, width: number): { envelope: GainNode; panned: number; nodes: AudioNode[] } {
    if (!('createStereoPanner' in this.context)) {
      const envelope = gainInto(this.context, into, 0);
      return { envelope, panned: 1, nodes: [envelope] };
    }
    const panner = this.context.createStereoPanner();
    panner.pan.value = width * between([-0.5, 0.5]);
    panner.connect(into);
    const envelope = gainInto(this.context, panner, 0);
    return { envelope, panned: Math.SQRT2, nodes: [envelope, panner] };
  }

  /** Remembers a source so that a stop reaches it, and lets its nodes go when it ends. */
  private keep(session: Session, source: AudioScheduledSourceNode, nodes: readonly AudioNode[]): void {
    session.sounding.add(source);
    source.onended = () => {
      session.sounding.delete(source);
      source.disconnect();
      for (const node of nodes) node.disconnect();
    };
  }
}
