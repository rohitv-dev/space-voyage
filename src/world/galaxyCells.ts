import type { Cell, CellSource } from './cells';
import { mixSeed, seededRandom } from './random';
import { inGap, type Gap } from './surveys';
import { webDensity } from './web';

const CAPACITY = 128;

/**
 * Imagined galaxies between the known voids, in megaparsecs. Numbers per galaxy: place, brightness at one
 * megaparsec, radius, two angles of its axis (height -1..1 and turn 0..1), seed. The seed also picks its kind.
 */
export function galaxyCells(seed: number, gaps: readonly Gap[]): CellSource {
  const sizes = Array.from({ length: 7 }, (_, i) => 4 * 2 ** i);
  return {
    sizes, capacity: CAPACITY,
    fill({ level, x, y, z }: Cell, into) {
      const size = sizes[level], random = seededRandom(mixSeed(seed, 1000 + level, x, y, z));
      let kept = 0;
      for (let i = 0; i < 700 && kept < CAPACITY; i++) {
        const a = random(), b = random(), c = random(), chance = random(), bright = random(), tilt = random(), turn = random(), own = random();
        const px = (x + a) * size, py = (y + b) * size, pz = (z + c) * size;
        if (chance > webDensity(seed, px, py, pz) || inGap(gaps, px, py, pz)) continue;
        const share = (1 - bright * 0.875) ** (-1 / 1.5);
        const radius = 0.006 * (1 + level * 0.55) * share ** 0.4;
        into.set([a, b, c, size * size * share, radius, tilt * 2 - 1, turn, own], kept++ * 8);
      }
    },
  };
}
