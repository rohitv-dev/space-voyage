import type { Origin } from './types';

/** Seeded stars around the galactic centre. They are made up, so they carry the "imagined" label. */
export interface Stars {
  readonly origin: Origin;
  readonly count: number;
  /** Four numbers per star: position in light-years from the centre, then luminosity. */
  readonly data: Float32Array;
}

const NEAREST = 0.03, FARTHEST = 40; // light-years
/** Share of stars inside radius r grows as r to this power: crowded in the middle, as in the real cluster. */
const CROWDING = 0.95;

export function imagineStars(count: number, seed: number): Stars {
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const data = new Float32Array(count * 4);
  const low = NEAREST ** CROWDING, high = FARTHEST ** CROWDING;
  for (let i = 0; i < count; i++) {
    const r = (low + (high - low) * random()) ** (1 / CROWDING);
    const z = 2 * random() - 1, a = 2 * Math.PI * random(), s = Math.sqrt(1 - z * z);
    // Many faint stars and a few brilliant ones.
    const luminosity = Math.min(random() ** -1.15, 4000);
    data.set([r * s * Math.cos(a), r * z, r * s * Math.sin(a), luminosity], i * 4);
  }
  return { origin: 'imagined', count, data };
}
