import { describe, expect, it } from 'vitest';
import { LIGHT_YEAR } from '../src/space/units';
import { dot, length, type Vec3 } from '../src/space/vec3';
import { PORTRAITS } from '../src/world/catalogue/portraits';
import { sunPosition, universe } from '../src/world/handcrafted';
import { homeOf } from '../src/world/home';
import { discPlane, NUCLEUS, nucleusStrength } from '../src/world/nucleus';
import { STAR_SIZES, starCells } from '../src/world/starCells';
import type { Place } from '../src/world/types';

const place = {
  name: 'x', origin: 'catalogue', position: { frame: universe, offset: [0.77, 0.1, 0.2] }, radius: 76000 * LIGHT_YEAR, closest: 1,
  galaxy: PORTRAITS.find((p) => p.key === 'NGC0224')!.shape, arrival: { distance: 3, elevation: 0.3 },
} satisfies Place;

const settingsOf = (key: string, cusp?: true) => {
  const { recipe } = homeOf(place, { from: 'catalogue', key }, cusp);
  if (recipe.kind !== 'stars') throw new Error('not stars');
  return recipe.settings;
};

/** The stars of a cell, from the galaxy's middle in light-years. */
function stars(settings: ReturnType<typeof settingsOf>, level: number, x: number, y: number, z: number) {
  const source = starCells(...settings), into = new Float32Array(source.capacity * 8), size = STAR_SIZES[level];
  source.fill({ level, x, y, z }, into);
  const found: { at: Vec3; blue: number; values: number[] }[] = [];
  for (let i = 0; i < source.capacity && into[8 * i + 3] > 0; i++) {
    const values = [...into.subarray(8 * i, 8 * i + 6)], [a, b, c] = values;
    found.push({ at: [(x + a) * size, (y + b) * size, (z + c) * size], blue: values[4], values });
  }
  return found;
}
const OCTANTS = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [(i & 1) - 1, ((i >> 1) & 1) - 1, (i >> 2) - 1] as const);

describe('the nucleus', () => {
  it('has its disc of blue stars in Andromeda only, in the plane, after the stars there were', () => {
    const [seed, shape, axes, rules] = settingsOf('NGC0224', true);
    expect(rules.disc).toEqual(discPlane(place, sunPosition));
    expect(settingsOf('NGC0221', true)[3].disc).toBeUndefined();
    expect(settingsOf('NGC0224')[3].disc).toBeUndefined();
    let added = 0;
    for (let level = 0; level < NUCLEUS.stars.levels; level++) {
      for (const [x, y, z] of OCTANTS) {
        const without = stars([seed, shape, axes, { ...rules, disc: undefined }], level, x, y, z);
        const all = stars([seed, shape, axes, rules], level, x, y, z);
        expect(all.slice(0, without.length).map((s) => s.values)).toEqual(without.map((s) => s.values));
        for (const { at, blue } of all.slice(without.length)) {
          const r = length(at);
          expect(r).toBeLessThan(1.02 * NUCLEUS.stars.end);
          expect(Math.abs(dot(at, rules.disc!.normal))).toBeLessThan(NUCLEUS.disc.inner.flare * r + 1e-5);
          expect(blue).toBeGreaterThanOrEqual(NUCLEUS.stars.heat - 1e-6);
          added++;
        }
      }
    }
    // A few find no room.
    expect(added).toBeGreaterThan(0.9 * NUCLEUS.stars.count);
    expect(added).toBeLessThanOrEqual(NUCLEUS.stars.count);
    // Larger cells have none of it.
    expect(stars([seed, shape, axes, rules], 2, 0, 0, 0)).toEqual(stars([seed, shape, axes, { ...rules, disc: undefined }], 2, 0, 0, 0));
  });

  it('is tilted as measured, and does not show far off', () => {
    const { normal, aside } = discPlane(place, sunPosition), sight = [0.77, 0.1, 0.2].map((v) => v / Math.hypot(0.77, 0.1, 0.2)) as unknown as Vec3;
    expect(Math.abs(dot(normal, sight))).toBeCloseTo(Math.cos(NUCLEUS.disc.tilt), 2);
    expect(dot(normal, aside)).toBeCloseTo(0, 9);
    expect(nucleusStrength(NUCLEUS.fade[1])).toEqual({ haze: 0, inner: 0, ring: 0 });
  });
});
