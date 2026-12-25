/**
 * Imagined ring galaxies (RING_GALAXY in blueprints.ts), in the manner of the real ones (ringGalaxies.ts): Hoag's Object,
 * AM 0644-741 and the Cartwheel. All numbers chosen. There are STEPS looks of each variant, each known by a code, so that
 * the far picture (render/cells/web.wgsl.ts) can take the same from a table. Codes lie above those of the portraits.
 */
import { pick, RING_GALAXY } from './blueprints';
import type { GalaxyShape, Hoop, Wheel } from './galaxyShape';
import { WORLD_SEED } from './seed';
import { mixSeed, seededRandom } from './random';

export const RING_CODE = 384;
export const RING_STEPS = 8;
export type RingId = keyof typeof RING_GALAXY.variants;
export const RING_IDS = Object.keys(RING_GALAXY.variants) as RingId[];

const float = new Float32Array(1), bits = new Uint32Array(float.buffer);

/** The code of the ring galaxy that has this own number, if it is one. Copied as ringOwn in web.wgsl.ts. */
export function ringCodeOf(own: number): number | undefined {
  float[0] = own;
  const picked = pick(RING_GALAXY, [bits[0]]);
  return picked && RING_CODE + RING_IDS.indexOf(picked.id) * RING_STEPS + Math.floor(picked.dice[0] * RING_STEPS);
}

export const ringIdOf = (code: number): RingId => RING_IDS[Math.floor((code - RING_CODE) / RING_STEPS)];

/** The values of one code, within the blueprint's ranges. */
export function ringValues(code: number): Record<keyof typeof RING_GALAXY.ranges, number> {
  const random = seededRandom(mixSeed(WORLD_SEED, RING_GALAXY.salt, code));
  const { sets } = RING_GALAXY.variants[ringIdOf(code)];
  return Object.fromEntries(Object.entries(RING_GALAXY.ranges).map(([name, range]) => {
    const [from, to] = sets[name as keyof typeof sets] ?? range;
    return [name, from + (to - from) * random()];
  })) as Record<keyof typeof RING_GALAXY.ranges, number>;
}

/** A vector of this length at a turn 0..1 in the disc's plane. */
const aside = (length: number, turn: number): [number, number] => [length * Math.cos(2 * Math.PI * turn), length * Math.sin(2 * Math.PI * turn)];

/** seed: of the noise, which only the close view shows. */
export function ringShape(code: number, seed = 0): GalaxyShape {
  const id = ringIdOf(code), { radius, sides, off, way, lean, leanWay, inner, spokes } = ringValues(code);
  const base = { seed, arms: 0, turn: 0, bar: 0, dust: 0, young: 0 };
  // An offset ring is brightest on the side that it reaches furthest to, so that it is lopsided at a glance.
  const at = aside(off, way), uneven = aside(lean, id === 'offset-ring' ? way : leanWay);
  const hoop = (own: Omit<Hoop, 'inner' | 'outer'>, within: number, beyond: number): Hoop => ({ ...own, inner: within * sides, outer: beyond * sides });
  if (id === 'one-ring') {
    const wheel: Wheel = {
      hoops: [
        hoop({ radius, light: 0.06, colour: [0.42, 0.6, 0.95], knots: 0.3, stars: 0.14 }, 0.24, 0.24),
        hoop({ radius: radius * 0.815, light: 0.135, colour: [0.6, 0.78, 0.98], knots: 0.34, stars: 0.08 }, 0.11, 0.12),
      ],
      warmth: [1, 1.02, 0.55],
    };
    return { ...base, pitch: 0.2, disc: 0.03, thickness: 0.012, bulge: 0.04, halo: { size: 0.085, light: 0.05 }, flatness: 1.05, wheel };
  }
  if (id === 'offset-ring') {
    const wheel: Wheel = {
      hoops: [hoop({ radius, light: 0.11, colour: [0.36, 0.55, 1], knots: 0.65, stars: 0.16, at, uneven }, 0.17, 0.13)],
      warmth: [1.05, 0.98, 0.6],
    };
    return { ...base, pitch: 0.2, disc: 0.05, thickness: 0.013, bulge: 0.04, halo: { size: 0.085, light: 0.08 }, flatness: 1.4, wheel };
  }
  const hoops: Wheel['hoops'] = [
    hoop({ radius, light: 0.1, colour: [0.36, 0.55, 1], knots: 0.55, stars: 0.14, at, uneven }, 0.14, 0.12),
    // The inner ring, yellow-white: older stars.
    hoop({ radius: radius * inner, light: 0.42, colour: [1, 0.8, 0.58], knots: 0.03, stars: 0.2, fresh: 0.1, at: [at[0] * 0.2, at[1] * 0.2] }, 0.06, 0.04),
  ];
  const wheel: Wheel = {
    hoops,
    spokes: id === 'spoked-rings'
      ? { count: Math.floor(spokes), light: 0.12, from: radius * inner + 0.02, curve: 0.6, stars: 0.012, uneven: aside(0.6, way) }
      : undefined,
    warmth: [1, 0.98, 0.86],
  };
  return { ...base, pitch: 0.55, disc: 0.07, thickness: 0.013, bulge: 0.024, halo: { size: 0.066, light: 0.06 }, flatness: 1.6, edge: [0.18, 0.33], wheel };
}
