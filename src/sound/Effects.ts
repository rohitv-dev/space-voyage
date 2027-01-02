/**
 * Sounds of travel and places: a rush of air with warp speed, slow breaths by black holes, pulses by neutron stars.
 * Their volume is apart from the music's. They are made of filtered noise, mostly between 150 and 500 Hz, which a
 * phone's speaker can play: no tone is held. Their colour and loudness wander.
 */
import { gainInto, Glide, lowpassInto, noiseBuffer, softWave, unit } from './audio';
import { between } from './harmony';
import type { Mood } from './mood';

/** At most one swell begins in this many seconds. */
export const SWELL_APART = 1;

/** Keeps swells apart. */
export class SwellGate {
  private on = false;
  private from = -Infinity;
  /** When the last swell that was heard began. */
  private begun = -Infinity;
  /** When what is asked for now may begin. */
  at(flying: boolean, now: number): number {
    if (this.on && now > this.from) this.begun = this.from;
    if (flying && !this.on) this.from = Math.max(now, this.begun + SWELL_APART);
    this.on = flying;
    return flying ? Math.max(now, this.from) : now;
  }
}

/**
 * One turn of a neutron star as heard: one pulse in each real turn, and how long it lasts, in seconds. It is rounded and
 * shorter than the turn. A fast one only ripples the sound (pulseBuffer).
 */
export function pulseOf(turn: number): { readonly seconds: number; readonly lasts: number } {
  const seconds = Math.min(Math.max(turn, 0.001), 60);
  return { seconds, lasts: Math.min(0.6 * seconds, 0.7) };
}

/** A turn shorter than this, in seconds, is heard as a flutter: its pulses only ripple the noise. */
const FLUTTER = 0.08;

/** A buffer of one turn, to be played round and round as the loudness of the noise. */
function pulseBuffer(context: BaseAudioContext, turn: number): AudioBuffer {
  const { seconds, lasts } = pulseOf(turn), rate = context.sampleRate;
  const buffer = context.createBuffer(1, Math.round(seconds * rate), rate), values = buffer.getChannelData(0);
  const count = Math.min(Math.round(lasts * rate), values.length);
  // The faster, the shallower, so that a fast star purrs softly and does not buzz.
  const depth = Math.min(Math.max(seconds / FLUTTER, 0.3), 1);
  values.fill(1 - depth);
  for (let i = 0; i < count; i++) values[i] += depth * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / count)) ** 1.5;
  return buffer;
}

/** Seconds of noise, long enough that its coming round is not heard through the filter and the swell. */
const NOISE = 11;
/** Time constants in seconds. */
const SWELL = 1.2, DRONE = 2, PULSE = 1, END = 0.3;
/** Loudness. */
const SWELL_LEVEL = 0.22, DRONE_LEVEL = 0.6, PULSE_LEVEL = 0.72;

/** The chime: its notes in hertz, an E and an A, and the seconds from one to the next. */
const CHIME = [329.6, 440], AFTER = 0.35;
/** Its loudness, the seconds it takes to come and to fade away (a time constant), and how long it is heard. */
const CHIME_LEVEL = 0.045, RISE = 0.3, FALL = 0.5, RUNG = 4;

/** Seconds between new aims of what wanders. */
const DRIFT = [3, 11] as const;
/** By a black hole: seconds a breath takes to come and to go, and the rest after it. */
const INHALE = [3, 6] as const, EXHALE = [5, 9] as const, PAUSE = [1, 7] as const;

/** What swells and dies away again and again, each time in its own time and to its own height. */
interface Breath { readonly param: AudioParam; readonly height: number; next: number }

function breathe(breaths: readonly Breath[], until: number, now: number): void {
  for (const b of breaths) {
    for (b.next = Math.max(b.next, now); b.next < until;) {
      const rise = between(INHALE), fall = between(EXHALE);
      b.param.setTargetAtTime(b.height * between([0.5, 1]), b.next, rise / 3);
      b.param.setTargetAtTime(0, b.next + rise, fall / 3);
      b.next += rise + fall + between(PAUSE);
    }
  }
}

/** A setting that glides to one random value after another within its range, each in its own time. */
interface Drift { readonly param: AudioParam; readonly range: readonly [number, number]; next: number }
const drift = (param: AudioParam, from: number, to: number): Drift => ({ param, range: [from, to], next: 0 });

function wander(drifts: readonly Drift[], until: number, now: number): void {
  for (const d of drifts) {
    // After a sleep, go on from now rather than making up for the lost time.
    for (d.next = Math.max(d.next, now); d.next < until;) {
      const seconds = between(DRIFT);
      d.param.setTargetAtTime(between(d.range), d.next, seconds / 3);
      d.next += seconds;
    }
  }
}

interface Pulses {
  readonly drifts: Drift[];
  readonly turn: number;
  readonly out: GainNode;
  readonly level: Glide;
  readonly sources: AudioScheduledSourceNode[];
}

interface Session {
  readonly out: GainNode;
  readonly swell: Glide;
  readonly open: Glide;
  readonly drone: Glide;
  readonly sources: AudioScheduledSourceNode[];
  readonly drifts: Drift[];
  readonly breaths: Breath[];
  /** The middle of the swell's noise, set anew for each flight. */
  readonly band: AudioParam;
  flying: boolean;
  pulses: Pulses | null;
}

export class Effects {
  /** The effects' volume: the warp's sounds go through it too. */
  readonly volume: GainNode;
  private readonly level: Glide;
  private session: Session | null = null;
  private mood: Mood | null = null;
  /** Kept over a stop and a new start. */
  private readonly gate = new SwellGate();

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
    const context = this.context, out = gainInto(context, this.volume, 1);
    const sources: AudioScheduledSourceNode[] = [], drifts: Drift[] = [], breaths: Breath[] = [];

    const swell = gainInto(context, out, 0), surge = gainInto(context, swell, 0.8);
    const open = lowpassInto(context, surge, 260);
    const wind = this.air(open, 320, 0.8);
    sources.push(wind.source);
    drifts.push(drift(surge.gain, 0.45, 1.1), drift(wind.band.detune, -500, 500));

    const drone = gainInto(context, out, 0), deep = lowpassInto(context, drone, 600);
    drifts.push(drift(deep.frequency, 400, 750));
    // Two breaths of air, low and higher, which come and go each in its own time.
    for (const [hertz, height] of [[190, 1], [360, 0.55]]) {
      const gain = gainInto(context, deep, 0), air = this.air(gain, hertz, 1.2);
      sources.push(air.source);
      drifts.push(drift(air.band.detune, -350, 350));
      breaths.push({ param: gain.gain, height, next: 0 });
    }

    this.session = {
      out, swell: new Glide(swell.gain), open: new Glide(open.frequency, 260),
      drone: new Glide(drone.gain), sources, drifts, breaths, band: wind.band.frequency, flying: false, pulses: null,
    };
    if (this.mood) this.setMood(this.mood);
  }

  setMood(mood: Mood): void {
    this.mood = mood;
    const session = this.session;
    if (!session) return;
    const now = this.context.currentTime, speed = unit(mood.speed), closeness = unit(mood.closeness);

    const from = this.gate.at(mood.flying, now);
    if (mood.flying && !session.flying) this.newFlight(session, from);
    session.flying = mood.flying;
    session.swell.to(mood.flying ? SWELL_LEVEL * (0.25 + 0.75 * speed) : 0, from, now, SWELL);
    session.open.to(mood.flying ? 260 + 140 * speed : 260, from, now, SWELL);
    session.drone.to(mood.near === 'blackHole' ? DRONE_LEVEL * closeness : 0, now, now, DRONE);

    const turn = mood.near === 'neutronStar' && closeness > 0 && mood.turn! > 0 ? mood.turn! : 0;
    if (session.pulses && session.pulses.turn !== turn) {
      this.fadeAway(session.pulses.out, session.pulses.sources, now);
      session.pulses = null;
    }
    if (!turn) return;
    session.pulses ??= this.pulses(turn, session.out);
    session.pulses.level.to(PULSE_LEVEL * closeness, now, now, PULSE);
  }

  /** A soft, low chime. It ends with a stop, as all else does. */
  chime(): void {
    const session = this.session;
    if (!session) return;
    const context = this.context, now = context.currentTime, wave = softWave(context, [1, 0.08]);
    CHIME.forEach((hertz, i) => {
      const start = now + i * AFTER, gain = gainInto(context, session.out, 0);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(CHIME_LEVEL, start + RISE);
      gain.gain.setTargetAtTime(0, start + RISE, FALL);
      const oscillator = context.createOscillator();
      oscillator.setPeriodicWave(wave);
      oscillator.frequency.value = hertz;
      oscillator.connect(gain);
      oscillator.onended = () => gain.disconnect();
      oscillator.start(start);
      oscillator.stop(start + RUNG);
    });
  }

  /** Arranges the wandering up to this time of the audio clock. */
  update(until: number): void {
    const session = this.session;
    if (!session) return;
    const now = this.context.currentTime;
    wander(session.drifts, until, now);
    breathe(session.breaths, until, now);
    if (session.pulses) wander(session.pulses.drifts, until, now);
  }

  /** Each flight has a breath of its own. It glides, as the last swell may still be heard. */
  private newFlight(session: Session, at: number): void {
    session.band.setTargetAtTime(between([240, 430]), at, 0.5);
  }

  stop(): void {
    const session = this.session;
    if (!session) return;
    this.session = null;
    this.gate.at(false, this.context.currentTime); // the flight's swell ends here
    const sources = [...session.sources, ...(session.pulses?.sources ?? [])];
    this.fadeAway(session.out, sources, this.context.currentTime);
  }

  private fadeAway(out: GainNode, sources: readonly AudioScheduledSourceNode[], now: number): void {
    out.gain.cancelScheduledValues(now);
    out.gain.setTargetAtTime(0, now, END);
    for (const source of sources) source.stop(now + 8 * END);
    if (sources[0]) sources[0].onended = () => out.disconnect();
  }

  /** Noise through a broad band, without end. */
  private air(out: AudioNode, hertz: number, q: number): { source: AudioBufferSourceNode; band: BiquadFilterNode } {
    const source = this.context.createBufferSource(), band = this.context.createBiquadFilter();
    source.buffer = noiseBuffer(this.context, NOISE);
    source.loop = true;
    band.type = 'bandpass';
    band.frequency.value = hertz;
    band.Q.value = q;
    source.connect(band).connect(out);
    source.start(0, Math.random() * NOISE);
    return { source, band };
  }

  private pulses(turn: number, into: AudioNode): Pulses {
    const context = this.context, out = gainInto(context, into, 0), soft = lowpassInto(context, out, 430);
    const beat = gainInto(context, soft, 0); // the pulses alone open it
    const envelope = context.createBufferSource();
    envelope.buffer = pulseBuffer(context, turn);
    envelope.loop = true;
    envelope.connect(beat.gain);
    envelope.start();
    const loudness = gainInto(context, beat, 0.8), air = this.air(loudness, 260, 0.9);
    // Only the colour and loudness wander; the rate is that of the star and stays.
    const drifts = [drift(soft.frequency, 350, 520), drift(loudness.gain, 0.6, 1), drift(air.band.detune, -400, 400)];
    return { drifts, turn, out, level: new Glide(out.gain), sources: [envelope, air.source] };
  }
}
