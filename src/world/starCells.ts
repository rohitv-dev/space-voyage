import { dot, type Vec3 } from '../space/vec3';
import type { Cell, CellSource } from './cells';
import { starDensity, type GalaxyShape } from './galaxyShape';
import { mixSeed, seededRandom } from './random';
import { inGap, type Gap } from './surveys';

/** Stars per cubic light-year near the Sun. This one is real. */
const LOCAL_DENSITY = 0.004;
const CAPACITY = 192;
/** Share of the tries that are kept near the Sun. The centre keeps all of them. */
const CROWD = 0.6;

export interface GalaxyAxes { readonly x: Vec3; readonly y: Vec3; readonly z: Vec3; readonly radius: number }

/**
 * Imagined stars of the Milky Way, in light-years from its centre. Numbers per star: place, brightness at one
 * light-year, heat (0 orange .. 1 blue), seed.
 */
export function starCells(seed: number, shape: GalaxyShape, axes: GalaxyAxes, crowdNearSun: number, gaps: readonly Gap[]): CellSource {
  const sizes = Array.from({ length: 13 }, (_, i) => 8 * 2 ** i);
  return {
    sizes, capacity: CAPACITY,
    fill({ level, x, y, z }: Cell, into) {
      const size = sizes[level], random = seededRandom(mixSeed(seed, level, x, y, z));
      const real = LOCAL_DENSITY * size ** 3; // as many as really fit near the Sun
      const tries = Math.min(CAPACITY * 1.6, real / CROWD), room = Math.floor(tries) + (random() < tries % 1 ? 1 : 0);
      let kept = 0;
      for (let i = 0; i < room && kept < CAPACITY; i++) {
        const a = random(), b = random(), c = random(), chance = random(), bright = random(), heat = random(), own = random();
        const p: Vec3 = [(x + a) * size, (y + b) * size, (z + c) * size];
        const crowd = starDensity(shape, dot(p, axes.x) / axes.radius, dot(p, axes.y) / axes.radius, dot(p, axes.z) / axes.radius) / crowdNearSun;
        if (chance > CROWD * crowd || inGap(gaps, ...p)) continue;
        // Each level covers a factor of 4 in brightness, so together they form one smooth range.
        const luminosity = size * size * (1 - bright * 0.875) ** (-1 / 1.5);
        into.set([a, b, c, luminosity, heat, own], kept++ * 8);
      }
    },
  };
}
