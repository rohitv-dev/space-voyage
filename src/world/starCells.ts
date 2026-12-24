import { dot, type Vec3 } from '../space/vec3';
import { knownShare, type Completeness } from './brightness';
import type { Cell, CellSource } from './cells';
import { starDensity, type GalaxyShape } from './galaxyShape';
import { mixSeed, seededRandom } from './random';
import { inGap, type Gap } from './surveys';

/** Stars per cubic light-year near the Sun. This one is real. */
const LOCAL_DENSITY = 0.004;
const CAPACITY = 192;
/** Share of the tries that are kept near the Sun. The centre keeps all of them. */
const CROWD = 0.6;
/** Cell sizes in light-years, smallest first. The real stars are sorted by brightness into the same. */
export const STAR_SIZES: readonly number[] = Array.from({ length: 13 }, (_, i) => 8 * 2 ** i);

export interface GalaxyAxes { readonly x: Vec3; readonly y: Vec3; readonly z: Vec3; readonly radius: number }

/**
 * Imagined stars of the Milky Way, in light-years from its centre. Numbers per star: place, brightness at one
 * light-year, heat (0 orange .. 1 blue), seed.
 *
 * sun: where the Sun is. known: how complete the real stars are as seen from there. That share is left out, so that
 * real and imagined together are as many as there should be.
 */
export function starCells(
  seed: number, shape: GalaxyShape, axes: GalaxyAxes, crowdNearSun: number, gaps: readonly Gap[], sun: Vec3, known: Completeness,
): CellSource {
  const sizes = STAR_SIZES;
  return {
    sizes, capacity: CAPACITY,
    fill({ level, x, y, z }: Cell, into) {
      const size = sizes[level], random = seededRandom(mixSeed(seed, level, x, y, z));
      const real = LOCAL_DENSITY * size ** 3; // as many as really fit near the Sun
      const tries = Math.min(CAPACITY * 1.6, real / CROWD), room = Math.floor(tries) + (random() < tries % 1 ? 1 : 0);
      let kept = 0, placed = 0; // placed counts those left out near the Sun too, so that the rest stay as they are
      for (let i = 0; i < room && placed < CAPACITY; i++) {
        const a = random(), b = random(), c = random(), chance = random(), bright = random(), heat = random(), own = random();
        const p: Vec3 = [(x + a) * size, (y + b) * size, (z + c) * size];
        const crowd = starDensity(shape, dot(p, axes.x) / axes.radius, dot(p, axes.y) / axes.radius, dot(p, axes.z) / axes.radius) / crowdNearSun;
        if (chance > CROWD * crowd || inGap(gaps, ...p)) continue;
        // Each level covers a factor of 4 in brightness, so together they form one smooth range.
        const luminosity = size * size * (1 - bright * 0.875) ** (-1 / 1.5);
        placed++;
        const seen = luminosity / ((p[0] - sun[0]) ** 2 + (p[1] - sun[1]) ** 2 + (p[2] - sun[2]) ** 2);
        // Decided by a number made from the star's own, which takes nothing from the sequence.
        if (mixSeed(Math.floor(own * 4294967296)) / 4294967296 < knownShare(seen, known)) continue;
        into.set([a, b, c, luminosity, heat, own], kept++ * 8);
      }
    },
  };
}
