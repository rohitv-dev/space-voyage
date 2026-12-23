import { describe, expect, it } from 'vitest';
import { add, cross, dot, normalize, scale, type Vec3 } from '../src/space/vec3';
import { sidesOf } from '../src/world/directions';
import { seededRandom } from '../src/world/random';
import { cratersIn, craterGround, namedWorld, ranges, shiftOf, smoothstep, windowAt, worldOf, type Crater, type Range, type World } from './craterModel';

const WORLDS: [string, World][] = [
  ['the Moon', namedWorld('The Moon')],
  ['Mercury', namedWorld('Mercury')],
  ['a worn world', worldOf(33, [0.5, 0.45, 0.4])],
];

/** Craters of one range around scattered points of the ball. */
function scattered(world: World, range: Range, count: number): Crater[] {
  const random = seededRandom(5), found: Crater[] = [];
  while (found.length < count) {
    const at = normalize([random() - 0.5, random() - 0.5, random() - 0.5]);
    const cell = add(scale(at, range.frequency), shiftOf(range)).map(Math.floor) as unknown as Vec3;
    found.push(...cratersIn(world, range, cell));
  }
  return found;
}

/** Points of the ball within a crater's outline, however far noise bends it. */
function within({ n, size }: Crater): Vec3[] {
  const [a] = sidesOf(n), b = cross(n, a), points: Vec3[] = [n];
  for (const out of [0.6, 1.22]) {
    for (let i = 0; i < 12; i++) {
      const way = add(scale(a, Math.cos((i * Math.PI) / 6)), scale(b, Math.sin((i * Math.PI) / 6)));
      points.push(normalize(add(n, scale(way, out * size))));
    }
  }
  return points;
}

/** The share of craters whose strength differs by more than a few percent from one part of them to another. */
function uneven(world: World, strength: (crater: Crater, p: Vec3, range: Range) => number): number {
  let craters = 0, cut = 0;
  for (const range of ranges(world).slice(1, 7)) {
    for (const one of scattered(world, range, 150)) {
      const seen = within(one).map((p) => strength(one, p, range));
      craters++;
      if (Math.max(...seen) - Math.min(...seen) > 0.05) cut++;
    }
  }
  return cut / craters;
}

describe('craters', () => {
  it.each(WORLDS)('are whole on %s', (_, world) => {
    expect(uneven(world, windowAt)).toBe(0);
  });

  it('would be caught if the ground at the pixel decided, as it once did for small ones', () => {
    const world = WORLDS[0][1];
    expect(uneven(world, (one, p, { share }) => {
      const [land, clumps] = craterGround(p, world.seed);
      return windowAt(one, p) * smoothstep(0, 0.12, share * clumps * (0.15 + 0.85 * land) - one.chance);
    })).toBeGreaterThan(0.05);
  });

  it('grow in number as their size shrinks, without a step between ranges of sizes', () => {
    // Every crater of a patch of Mercury, where the ground is alike everywhere.
    const world = WORLDS[1][1], middle = normalize([0.3, 0.5, 0.8]), wide = 0.2;
    const found: number[] = [];
    for (const range of ranges(world).slice(1, 6)) {
      const centre = add(scale(middle, range.frequency), shiftOf(range)), reach = wide * range.frequency + 1;
      for (let x = Math.floor(centre[0] - reach); x <= centre[0] + reach; x++) {
        for (let y = Math.floor(centre[1] - reach); y <= centre[1] + reach; y++) {
          for (let z = Math.floor(centre[2] - reach); z <= centre[2] + reach; z++) {
            const off = Math.hypot(x + 0.5 - centre[0], y + 0.5 - centre[1], z + 0.5 - centre[2]);
            if (off > reach) continue;
            for (const one of cratersIn(world, range, [x, y, z])) if (dot(one.n, middle) > Math.cos(wide)) found.push(one.size);
          }
        }
      }
    }
    // Half an octave apart, from the fifth range up to the third.
    const sizes = Array.from({ length: 6 }, (_, i) => 0.001 * Math.SQRT2 ** i);
    const counts = sizes.map((size) => found.filter((one) => one > size).length);
    for (let i = 1; i < sizes.length; i++) {
      const slope = Math.log(counts[i] / counts[i - 1]) / Math.log(sizes[i] / sizes[i - 1]);
      expect(slope).toBeGreaterThan(-2.5);
      expect(slope).toBeLessThan(-1.6);
    }
  });
});
