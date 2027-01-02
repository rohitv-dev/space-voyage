/**
 * The warp jump as heard, all our own: a charge that climbs as the view stretches and lets go into the tunnel, an
 * engine bed while it lasts, and at the end the rush drawn away as glass rings in its place, loudest as the goal stops dead. A warp within a system has the same,
 * shorter and lighter. Its cues come from game/warpCues.ts, with the picture. Without an enter() the others do nothing,
 * so that a warp begun before the sound was on is wholly silent. The reverb and the noise are made ahead. A fault in
 * here silences the warp alone. The audio clock runs on while this thread works, so a time read is soon past: see
 * soon() and sweep().
 */
import { NEAR_ENTRY, spring, STRETCH } from '../flight/warpJump';
import type { WarpCues } from '../game/warpCues';
import { gainInto, noiseBuffer, softWave } from './audio';

/** Loudness of the parts, set by measuring. */
const CHARGE = 0.072, WHOOSH = 0.2, THUMP = 0.16, BED = 0.041, GLASS = 0.038, WET = 0.6;
/** A warp within a system: its hum, air, way out and the length of its tail against those of the tunnel. */
const NEAR = { hum: 0.55, air: 1.35, shimmer: 0.5, exit: 0.8, tail: 0.8 };
const FAR = { hum: 1, air: 1, shimmer: 1, exit: 1, tail: 1 };
/** How far the music is turned down in the tunnel (about -5 dB), and its time constant on the way back. */
const DUCKED = 0.56, BACK = 0.65;
/** Seconds: the time constant of an early end, and how far a curve starts after the clock's time. */
const CUT = 0.06, AHEAD = 0.02;
/** Seconds: the least climb to the crest, so that a late cue gives no hit, and the bed's lingering beyond it. */
const CLIMB = 0.2, LINGER = 0.2;
/** Hertz above which little of a warp is let through, so that nothing is shrill. */
const SOFTEST = 5000;
/** Seconds of noise (shared with the other effects' length) and of the reverb. */
const NOISE = 11, REVERB = 2.8;

/** One warp: where its parts go, and what is still to stop. */
interface Voice {
  readonly near: boolean;
  readonly out: GainNode;
  /** Into the reverb. */
  readonly send: GainNode;
  readonly wet: GainNode;
  readonly sources: Set<AudioScheduledSourceNode>;
  /** The charge that climbs as the view stretches: its gate, and what stops once it has let go. */
  charge?: { readonly gate: GainNode; readonly sources: AudioScheduledSourceNode[] };
  /** The engine bed, its gate that the pull-in closes, and what stops with it. */
  bed?: { readonly suck: GainNode; readonly sources: AudioScheduledSourceNode[] };
  /** The impact has been arranged. */
  struck: boolean;
}

const curve = (of: (x: number) => number, points = 96) => Float32Array.from({ length: points }, (_, i) => of(i / (points - 1)));
/** 0 to 1, gently at both ends. */
const ease = (from: number, to: number, at: number) => {
  const x = Math.min(1, Math.max(0, (at - from) / (to - from)));
  return x * x * (3 - 2 * x);
};

/** A plate-like impulse: noise that dies away, its top dying first. Made once: a few ms. */
function impulse(context: BaseAudioContext): AudioBuffer {
  const rate = context.sampleRate, length = Math.round(REVERB * rate);
  const buffer = context.createBuffer(2, length, rate);
  const fall = Math.exp(-6.9 / (0.9 * length)), dull = Math.exp(-2.2 / length), onset = 0.02 * rate;
  for (let channel = 0; channel < 2; channel++) {
    const values = buffer.getChannelData(channel);
    let loud = 1, open = 0.5, low = 0;
    for (let i = 0; i < length; i++, loud *= fall, open *= dull) {
      low += open * (Math.random() * 2 - 1 - low);
      values[i] = low * loud * (i < onset ? i / onset : 1);
    }
  }
  return buffer;
}

export class WarpSound implements WarpCues {
  /** Two, used in turn, so that a new warp never opens onto the tail of one that was broken off. */
  private readonly rooms: { readonly into: ConvolverNode; readonly wet: GainNode }[];
  private next = 0;
  /** The warp that the cues are for, and all that still sound: one that has struck rings on beside the next. */
  private voice: Voice | null = null;
  private readonly voices = new Set<Voice>();
  private warned = false;
  private readonly hum: PeriodicWave;
  private readonly rich: PeriodicWave;
  private readonly deep: PeriodicWave;
  private readonly saturation = curve((x) => Math.tanh(1.8 * (2 * x - 1)) / Math.tanh(1.8), 513);

  constructor(private readonly context: BaseAudioContext, private readonly out: AudioNode, private readonly duck: AudioParam) {
    const buffer = impulse(context);
    this.rooms = [0, 1].map(() => {
      const into = context.createConvolver(), wet = gainInto(context, out, 0);
      into.buffer = buffer;
      into.connect(wet);
      return { into, wet };
    });
    this.hum = softWave(context, [1, 0.8, 0.6, 0.42, 0.28, 0.18, 0.11]);
    this.rich = softWave(context, [1, 0.5, 0.3, 0.18, 0.1, 0.05]);
    this.deep = softWave(context, [1, 0.45, 0.25]);
    noiseBuffer(context, NOISE);
  }

  /** Whether any warp is heard, or is about to be. */
  get sounding(): boolean { return this.voices.size > 0; }

  enter(near: boolean): void {
    this.safely(() => this.charge(near));
  }

  private charge(near: boolean): void {
    for (const one of this.voices) if (!one.struck) this.fade(one);
    const context = this.context, now = context.currentTime, room = this.rooms[this.next ^= 1];
    // All of it through one gain for an early end, and one low-pass; the reverb is fed past the same.
    const out = gainInto(context, this.filter('lowpass', SOFTEST, -3, this.out), 1);
    const send = gainInto(context, this.filter('lowpass', SOFTEST, -3, room.into), 1);
    const voice: Voice = { near, out, send, wet: room.wet, sources: new Set(), struck: false };
    this.voice = voice;
    this.voices.add(voice);
    this.glide(room.wet.gain, WET, now, 0.03);

    const lasts = near ? NEAR_ENTRY : STRETCH, level = CHARGE * (near ? 0.75 : 1);
    // The curves start a moment late (sweep), and are that much shorter, to be at their top as it lets go.
    const climbs = lasts - AHEAD;
    const gate = gainInto(context, out, 1), sources: AudioScheduledSourceNode[] = [];
    voice.charge = { gate, sources };
    const swell = gainInto(context, gate, 0);
    this.sweep(swell.gain, curve((x) => level * (0.15 * Math.min(1, 12 * x) + 0.85 * x * x)), now, climbs);
    // The tone: a little saturated, climbing ever faster. An A with its octave and fifth.
    const soft = this.filter('lowpass', 700, -3, swell), shape = context.createWaveShaper();
    shape.curve = this.saturation;
    shape.connect(soft);
    this.sweep(soft.frequency, curve((x) => 700 + 1500 * x * x), now, climbs);
    const drive = gainInto(context, shape, 0.4);
    const top = near ? 2 : 4;
    for (const [hertz, cents, side, loud] of [[55, -8, -0.5, 1], [55, 8, 0.5, 1], [110, 3, 0, 0.6], [165, -4, 0.3, 0.45]]) {
      const tone = this.tone(voice, this.rich, hertz, now, this.panned(gainInto(context, drive, loud), side));
      tone.detune.value = cents;
      this.sweep(tone.frequency, curve((x) => hertz * top ** (x ** 2.2)), now, climbs);
      sources.push(tone);
    }
    const air = this.filter('bandpass', 300, 1.3, gainInto(context, swell, 2.2));
    this.sweep(air.frequency, curve((x) => 300 * 8 ** (x * x)), now, climbs);
    sources.push(this.noise(voice, now, air));
    this.glide(this.duck, DUCKED, now, 0.35);

    if (near) this.release(voice, now + lasts);
  }

  tunnel(): void {
    this.safely(() => {
      const voice = this.voice;
      if (voice && !voice.near && !voice.bed && !voice.struck) this.release(voice, this.context.currentTime);
    });
  }

  /** The charge lets go with a whoosh that flies past over a low thump, and the bed comes up behind it. */
  private release(voice: Voice, at: number): void {
    const level = voice.near ? 0.7 : 1, side = Math.random() < 0.5 ? -1 : 1;
    const { gate, sources } = voice.charge!;
    gate.gain.setTargetAtTime(0, at, 0.05);
    for (const source of sources) source.stop(at + 0.5);
    const stops = at + 1.6;
    // Two halves: one flies past, one follows the other way, wider.
    for (const [from, to, pan, loud] of [[2600, 220, side, 1], [1500, 160, -side, 0.6]]) {
      const panner = this.panner(voice.out);
      panner.pan.setValueAtTime(-0.8 * pan, this.soon(at));
      panner.pan.linearRampToValueAtTime(0.8 * pan, at + 0.7);
      const gain = this.hit(panner, WHOOSH * level * loud, at, 0.04, 0.28);
      gain.connect(voice.send);
      const band = this.filter('bandpass', from, 1.1, gain);
      band.frequency.setValueAtTime(from, this.soon(at));
      band.frequency.exponentialRampToValueAtTime(to, at + 0.9);
      this.noise(voice, at, band, stops);
    }
    const thump = this.tone(voice, this.deep, 70, at, this.hit(voice.out, THUMP * level, at, 0.02, 0.2), stops);
    thump.frequency.setValueAtTime(70, this.soon(at));
    thump.frequency.exponentialRampToValueAtTime(38, at + 0.45);
    this.bed(voice, at);
  }

  /** The engine: nothing in it repeats soon, as all that moves it turns at a pace of its own. */
  private bed(voice: Voice, at: number): void {
    const context = this.context, mix = voice.near ? NEAR : FAR, sources: AudioScheduledSourceNode[] = [];
    const suck = gainInto(context, voice.out, 1), rise = gainInto(context, suck, 0);
    const from = this.soon(at);
    rise.gain.setValueAtTime(0, from);
    rise.gain.setTargetAtTime(BED, from + 0.05, voice.near ? 0.18 : 0.3);
    const noise = (into: AudioNode, rate: number) => { sources.push(this.noise(voice, at, into, undefined, rate)); };
    /** A slow or slowish swing added to a setting. */
    const sway = (param: AudioParam, hertz: number, by: number) => {
      const swing = context.createOscillator();
      swing.frequency.value = hertz;
      swing.connect(gainInto(context, param, by));
      this.run(voice, swing, at);
      sources.push(swing);
      return swing;
    };

    // The hum, A and E, two of them beating, under a throb whose pace wanders.
    const throb = gainInto(context, gainInto(context, rise, mix.hum), 0.72);
    sway(sway(throb.gain, 2.9, 0.22).frequency, 0.13, 0.8);
    sway(throb.gain, 0.071, 0.08);
    for (const [hertz, side, loud] of [[55, -0.25, 0.8], [55.43, 0.25, 0.8], [82.5, 0, 0.55], [110.3, 0, 0.25]]) {
      sources.push(this.tone(voice, this.hum, hertz, at, this.panned(gainInto(context, throb, loud), side)));
    }
    // Rushing air on each side, each with a copy a little late by a changing time, which sweeps through it.
    for (const [side, rate, hertz, pace] of [[-0.8, 0.91, 420, 0.083], [0.8, 1.07, 560, 0.059]]) {
      const gain = gainInto(context, this.panned(rise, side), 1.5 * mix.air);
      const band = this.filter('bandpass', hertz, 0.6, gain);
      const late = context.createDelay(0.02);
      late.delayTime.value = 0.004;
      band.connect(late).connect(gain);
      sway(late.delayTime, pace, 0.0028);
      sway(band.frequency, pace * 1.7, 0.35 * hertz);
      noise(band, rate);
    }
    // Streaks going by, faint and high.
    for (const [hertz, flicker, pace] of [[2700, 6.3, 0.31], [3600, 8.9, 0.23]]) {
      const panner = this.panner(rise), gain = gainInto(context, panner, 0.22 * mix.shimmer);
      sway(gain.gain, flicker, 0.16 * mix.shimmer);
      sway(panner.pan, pace, 0.9);
      noise(this.filter('bandpass', hertz, 9, gain), 1);
    }
    voice.bed = { suck, sources };
  }

  arrive(seconds: number): void {
    this.safely(() => this.strike(seconds));
  }

  private strike(seconds: number): void {
    const voice = this.voice;
    // A tunnel that was never heard to begin would give half a warp.
    if (!voice?.bed || voice.struck) return;
    voice.struck = true;
    const now = this.context.currentTime, crest = now + Math.max(seconds, CLIMB);
    this.glide(voice.wet.gain, WET, now, 0.05);
    // The bed gives way under the swell, and is gone just after its crest.
    const { suck, sources } = voice.bed;
    suck.gain.setValueAtTime(1, this.soon(now));
    suck.gain.linearRampToValueAtTime(0, crest + LINGER);
    for (const source of sources) source.stop(crest + LINGER + 0.02);
    this.glass(voice, now, crest);
    this.glide(this.duck, 1, crest + 0.1, BACK);
  }

  /**
   * The way out: the rush is drawn away softly, and glass rings in its place, bending with the shaking and spreading
   * outward, over a quiet low swell. Nothing of it is a hit: all climbs to the crest and goes on into its tail.
   */
  private glass(voice: Voice, now: number, crest: number): void {
    const context = this.context, mix = voice.near ? NEAR : FAR, level = GLASS * mix.exit, long = mix.tail;
    /** From nothing to `level` at the crest, held, then dying. Straight pieces, not a curve, so the tail has no step. */
    const swell = (out: AudioNode, level: number, hold: number, fall: number) => {
      const gain = gainInto(context, out, 0), from = this.soon(now);
      gain.gain.setValueAtTime(0, from);
      gain.gain.linearRampToValueAtTime(0.22 * level, from + 0.6 * (crest - from));
      gain.gain.linearRampToValueAtTime(level, crest);
      gain.gain.setTargetAtTime(0, crest + hold, fall);
      return gain;
    };
    /** Moves a setting from now until `until` seconds after the crest, as `of` gives it by seconds after the crest. */
    const course = (param: AudioParam, until: number, of: (after: number) => number) => {
      const from = Math.max(now, context.currentTime + AHEAD), lasts = crest + until - from;
      if (lasts > AHEAD) this.sweep(param, curve((x) => of(from + x * lasts - crest), 200), from, lasts);
    };

    const rush = this.filter('bandpass', 300, 0.8, swell(voice.out, level * 3, 0, 0.22));
    course(rush.frequency, 0, (t) => 300 * (2600 / 300) ** ease(now - crest, 0, t));
    this.noise(voice, now, rush, crest + 2);
    for (const [hertz, side] of [[440, -0.25], [659.3, 0.35], [880, -0.6], [987.8, 0.7], [1318.5, -0.9], [1760, 0.95]]) {
      const panner = this.panner(voice.out);
      course(panner.pan, 1.3, (t) => side * ease(-0.1, 1.3, t));
      const rings = swell(panner, level * (440 / hertz) ** 0.6, 0.1, 0.85 * long);
      rings.connect(gainInto(context, voice.send, 0.7));
      const tone = this.tone(voice, null, hertz, now, rings, crest + 5.5 * long);
      course(tone.detune, 1.3, (t) => (t > 0 ? 38 * spring(t) : 0));
    }
    for (const [hertz, loud] of [[110, 0.8], [164.8, 0.45], [220, 0.3]]) {
      this.tone(voice, this.deep, hertz, now, swell(voice.out, level * loud, 0.2, 0.75 * long), crest + 5 * long);
    }
  }

  /** Breaks off all that sounds, the tails of finished ones and the reverb too: gone in about 0.3 s. */
  end(): void {
    this.safely(() => {
      for (const voice of this.voices) this.fade(voice);
      const now = this.context.currentTime;
      for (const { wet } of this.rooms) this.glide(wet.gain, 0, now, CUT);
      this.glide(this.duck, 1, now, 0.3);
    });
  }

  private fade(voice: Voice): void {
    this.voices.delete(voice);
    if (this.voice === voice) this.voice = null;
    const now = this.context.currentTime;
    voice.out.gain.setTargetAtTime(0, now, CUT);
    voice.send.gain.setTargetAtTime(0, now, CUT);
    this.glide(voice.wet.gain, 0, now, CUT);
    for (const source of voice.sources) source.stop(now + 8 * CUT);
  }

  /** A fault cuts the warp off and lets the music back; the rest of the sound plays on. */
  private safely(run: () => void): void {
    try {
      run();
    } catch (error) {
      if (!this.warned) console.warn('The sound of the warp failed.', error);
      this.warned = true;
      // Each by itself, as what failed may fail again.
      const attempt = (step: () => void) => { try { step(); } catch { /* gone already */ } };
      for (const { out, send, sources } of this.voices) {
        attempt(() => out.disconnect());
        attempt(() => send.disconnect());
        for (const source of sources) {
          attempt(() => source.stop());
          attempt(() => source.disconnect());
        }
      }
      this.voices.clear();
      this.voice = null;
      const now = this.context.currentTime;
      for (const { wet } of this.rooms) attempt(() => this.glide(wet.gain, 0, now, CUT));
      attempt(() => this.glide(this.duck, 1, now, 0.3));
    }
  }

  /** The time, or now if it has passed: an event before a value that was just set would be lost under it. */
  private soon(at: number): number {
    return Math.max(at, this.context.currentTime);
  }

  /**
   * A curve from this time on, or a little after the clock's time if that is later. A curve must not have another event
   * of its setting within it, and setting a value is an event at the clock's time then.
   */
  private sweep(param: AudioParam, values: Float32Array<ArrayBuffer>, at: number, lasts: number): void {
    param.setValueCurveAtTime(values, Math.max(at, this.context.currentTime + AHEAD), lasts);
  }

  private glide(param: AudioParam, to: number, at: number, seconds: number): void {
    param.cancelScheduledValues(at);
    param.setTargetAtTime(to, at, seconds);
  }

  /** A gain that comes up over `attack` seconds at `at`, dies away by the time constant `fall`. */
  private hit(out: AudioNode, level: number, at: number, attack: number, fall: number): GainNode {
    const gain = gainInto(this.context, out, 0);
    at = this.soon(at);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + attack);
    gain.gain.setTargetAtTime(0, at + attack, fall);
    return gain;
  }

  private filter(type: BiquadFilterType, hertz: number, q: number, out: AudioNode): BiquadFilterNode {
    const node = this.context.createBiquadFilter();
    node.type = type;
    node.frequency.value = hertz;
    node.Q.value = q;
    node.connect(out);
    return node;
  }

  private panner(out: AudioNode, side = 0): StereoPannerNode {
    const node = this.context.createStereoPanner();
    node.pan.value = side;
    node.connect(out);
    return node;
  }

  /** The node, heard from a side. */
  private panned(out: AudioNode, side: number): AudioNode {
    return side ? this.panner(out, side) : out;
  }

  /** A pure tone if no wave is given. */
  private tone(voice: Voice, wave: PeriodicWave | null, hertz: number, at: number, out: AudioNode, stops?: number): OscillatorNode {
    const node = this.context.createOscillator();
    if (wave) node.setPeriodicWave(wave);
    node.frequency.value = hertz;
    node.connect(out);
    this.run(voice, node, at, stops);
    return node;
  }

  private noise(voice: Voice, at: number, out: AudioNode, stops?: number, rate = 1): AudioBufferSourceNode {
    const node = this.context.createBufferSource();
    node.buffer = noiseBuffer(this.context, NOISE);
    node.loop = true;
    node.playbackRate.value = rate;
    node.connect(out);
    this.run(voice, node, at, stops, Math.random() * NOISE);
    return node;
  }

  /** Starts a source. When the last of a warp has ended, all of it is let go. */
  private run(voice: Voice, source: AudioScheduledSourceNode, at: number, stops?: number, from?: number): void {
    voice.sources.add(source);
    source.onended = () => {
      source.disconnect();
      voice.sources.delete(source);
      if (voice.sources.size) return;
      voice.out.disconnect();
      voice.send.disconnect();
      this.voices.delete(voice);
    };
    if (from === undefined) source.start(at);
    else (source as AudioBufferSourceNode).start(at, from);
    if (stops !== undefined) source.stop(stops);
  }
}
