/** Small helpers. No gain is ever set at once: everything glides. */

/** 0..1, and 0 for what is not a number. */
export const unit = (value: number): number => (value > 0 ? Math.min(value, 1) : 0);

/** A gain that begins at this value, connected to out. */
export function gainInto(context: BaseAudioContext, out: AudioNode | AudioParam, value: number): GainNode {
  const node = context.createGain();
  node.gain.value = value; // nothing sounds through it yet
  node.connect(out as AudioNode);
  return node;
}

export function lowpassInto(context: BaseAudioContext, out: AudioNode, hertz: number): BiquadFilterNode {
  const node = context.createBiquadFilter();
  node.type = 'lowpass';
  node.frequency.value = hertz;
  node.Q.value = -3; // decibels: no peak at the edge
  node.connect(out);
  return node;
}

/** A soft wave with these strengths of the first harmonics. */
export function softWave(context: BaseAudioContext, harmonics: readonly number[]): PeriodicWave {
  const imag = new Float32Array([0, ...harmonics]);
  return context.createPeriodicWave(new Float32Array(imag.length), imag);
}

const noises = new WeakMap<BaseAudioContext, Map<number, AudioBuffer>>();

/** So many seconds of white noise. Made once for a context: a new start of the sound would else take some ms more. */
export function noiseBuffer(context: BaseAudioContext, seconds: number): AudioBuffer {
  const made = noises.get(context) ?? new Map<number, AudioBuffer>();
  noises.set(context, made);
  const kept = made.get(seconds);
  if (kept) return kept;
  const buffer = context.createBuffer(1, seconds * context.sampleRate, context.sampleRate);
  const values = buffer.getChannelData(0);
  for (let i = 0; i < values.length; i++) values[i] = Math.random() * 2 - 1;
  made.set(seconds, buffer);
  return buffer;
}

/**
 * A value that glides to where it is asked to be. Asking again for the same does nothing, so it may be asked every
 * frame. `seconds` is the time constant: most of the way takes about three of them.
 */
export class Glide {
  constructor(private readonly param: AudioParam, private asked: number = param.value) {}

  to(value: number, at: number, now: number, seconds: number): void {
    if (Math.abs(value - this.asked) <= 0.005 * Math.abs(this.asked)) return;
    this.asked = value;
    this.param.cancelScheduledValues(now); // forgets what had not begun; what is under way carries on from where it is
    this.param.setTargetAtTime(value, at, seconds);
  }
}
