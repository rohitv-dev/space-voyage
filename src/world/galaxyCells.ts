import { dot, sub, type Vec3 } from '../space/vec3';
import { DUST, knownShare, type Completeness } from './brightness';
import { STRIDE, type Cell, type CellSource } from './cells';
import { GALACTIC_POLE } from './directions';
import { smooth } from '../space/smooth';
import { mixSeed, seededRandom } from './random';
import { inGap, type Gap } from './surveys';
import { webDensity } from './web';

const CAPACITY = 256;
/** Places tried in the smallest cell. Larger cells are mostly void, so they need more tries to show the web. */
const TRIES = 900;
const MORE_TRIES = 1.35; // per level
/** Most galaxies in a small group, and how far they stray from its middle, in megaparsecs. */
const GROUP = 5;
const GROUP_SIZE = 0.9;

/** The number that decides a galaxy's kind, see galaxyKind. Crowds are full of round ones; faint ones are often small. */
function pickKind(crowd: number, share: number, pick: number, own: number): number {
  const round = 0.06 + 0.7 * Math.min(1, crowd * 1.6);
  if (pick < round) return 0.61 + 0.23 * own;
  return share < 1.5 && pick > 1 - (1 - round) * 0.4 ? 0.86 + 0.13 * own : 0.59 * own;
}

/** Cell sizes in megaparsecs, smallest first. The real galaxies are sorted by brightness into the same. */
export const GALAXY_SIZES: readonly number[] = Array.from({ length: 7 }, (_, i) => 4 * 2 ** i);

/** Where the Sun is, in megaparsecs, and how complete the real galaxies are as seen from there. */
export interface Catalogued { readonly sun: Vec3; readonly known: Completeness }

/** The share of imagined galaxies to leave out at a place, as the catalogue has them. */
export function galaxiesKnown(luminosity: number, at: Vec3, { sun: from, known }: Catalogued): number {
  const way = sub(at, from), square = dot(way, way);
  const latitude = (Math.asin(Math.min(1, Math.abs(dot(way, GALACTIC_POLE)) / Math.sqrt(square))) * 180) / Math.PI;
  return knownShare(luminosity / square, known) * smooth(...DUST, latitude);
}

/**
 * Imagined galaxies between the known voids, in megaparsecs. Numbers per galaxy: place, brightness at one
 * megaparsec, radius, two angles of its axis (height -1..1 and turn 0..1), seed. The seed also picks its kind.
 *
 * real: the share that the catalogue has is left out, so that real and imagined together are as many as there should be.
 */
export function galaxyCells(seed: number, gaps: readonly Gap[], real?: Catalogued): CellSource {
  const sizes = GALAXY_SIZES;
  return {
    sizes, capacity: CAPACITY,
    fill({ level, x, y, z }: Cell, into) {
      const size = sizes[level], random = seededRandom(mixSeed(seed, 1000 + level, x, y, z));
      const tries = TRIES * MORE_TRIES ** level;
      let kept = 0, placed = 0; // placed counts those the catalogue has too, so that the rest stay as they are
      for (let i = 0; i < tries && placed < CAPACITY; i++) {
        const a = random(), b = random(), c = random(), chance = random();
        const crowd = webDensity(seed, (x + a) * size, (y + b) * size, (z + c) * size);
        if (chance > crowd) continue;
        // A few bright galaxies among many faint ones. The first of a group is its brightest.
        const first = (1 - random() * 0.875) ** (-1 / 1.5);
        const members = 1 + Math.floor(GROUP * random() ** 2);
        for (let n = 0; n < members && placed < CAPACITY; n++) {
          const stray = () => (n ? ((random() + random() + random() - 1.5) * GROUP_SIZE) / size : 0);
          const place = [a + stray(), b + stray(), c + stray()] as const;
          const share = n ? first * (0.08 + 0.7 * random() ** 3) : first; // the rest are much fainter, each by its own amount
          const own = pickKind(crowd, share, random(), random());
          const tilt = random() * 2 - 1, turn = random();
          // A member that strayed into the next cell would show and fade with the wrong one.
          if (place.some((p) => p < 0 || p >= 1) || inGap(gaps, (x + place[0]) * size, (y + place[1]) * size, (z + place[2]) * size)) continue;
          const small = own > 0.85 ? 0.6 : 1;
          const radius = 0.012 * (1 + level * 0.25) * share ** 0.4 * small;
          const luminosity = size * size * share * small * small;
          placed++;
          // Decided by a number made from the galaxy's own, which takes nothing from the sequence.
          const where: Vec3 = [(x + place[0]) * size, (y + place[1]) * size, (z + place[2]) * size];
          if (real && mixSeed(Math.floor(turn * 4294967296)) / 4294967296 < galaxiesKnown(luminosity, where, real)) continue;
          into.set([...place, luminosity, radius, tilt, turn, own], kept++ * STRIDE);
        }
      }
    },
  };
}
