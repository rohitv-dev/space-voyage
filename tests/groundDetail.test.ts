import { describe, expect, it } from 'vitest';
import { detail, ease, tierNames, tiers } from '../src/render/quality';
import { dot, normalize, scale, add, type Vec3 } from '../src/space/vec3';
import {
  cratersIn, FADE_FROM, FADE_FULL, FULL, lateFor, lookDown, namedWorld, ranges, shade, shiftOf, smoothstep, tally, type Crater, type Ground,
} from './craterModel';

const MOON = namedWorld('The Moon'), MERCURY = namedWorld('Mercury');
const DISTANCES = [1.35, 1.12, 1.04];
const atLevel = (level: number) => detail(tiers.high, level);

/** Noise reads, crater places tried and craters worked out, per pixel of a view. */
function cost(world: typeof MOON, distance: number, ground: Ground) {
  tally.reads = tally.places = tally.craters = 0;
  const seen = lookDown(distance, 24);
  for (const { p, grain, facing, sun } of seen) shade(world, p, grain, facing, sun, ground);
  return { reads: tally.reads / seen.length, places: tally.places / seen.length, craters: tally.craters / seen.length };
}

describe('the detail of rocky ground', () => {
  it('is all there on the high tier at full level, and loses something at every step down', () => {
    expect(atLevel(1)).toMatchObject(FULL);
    expect(atLevel(0.875)).toMatchObject({ bumps: 0, pairs: 0.875 });
    expect(atLevel(0)).toMatchObject({ bumps: 0, pairs: 0 });
    expect(detail(tiers.medium, 1).bumps).toBe(1);
    expect(detail(tiers.medium, 1).pairs).toBeLessThan(1);
    expect(detail(tiers.low, 1).bumps).toBe(0);
    for (const name of tierNames) expect(detail(tiers[name], 0.875).bumps).toBe(0);
  });

  // Sums of the light over each view, to hold full detail where it is. A wanted change of the look records them again.
  it.each([
    [MOON, 1.35, 70.5098799174], [MOON, 1.12, 70.7433035507], [MOON, 1.04, 64.1125572053],
    [MERCURY, 1.35, 106.7329944810], [MERCURY, 1.12, 93.4676304274], [MERCURY, 1.04, 79.4174896259],
  ])('at full detail is what it was, to the last digit (%#)', (world, distance, before) => {
    let sum = 0;
    for (const { p, grain, facing, sun } of lookDown(distance, 40)) sum += shade(world, p, grain, facing, sun)[0];
    expect(sum).toBeCloseTo(before, 9);
  });

  it('costs less at every step down', () => {
    const settings: [string, Ground][] = [
      ['full', atLevel(1)], ['0.875', atLevel(0.875)], ['0.75', atLevel(0.75)], ['0.5', atLevel(0.5)], ['0.25', atLevel(0.25)], ['0', atLevel(0)],
      ['medium', detail(tiers.medium, 1)], ['low', detail(tiers.low, 1)],
    ];
    const rows: string[] = ['reads / places tried / craters worked out, per pixel: ' + settings.map(([name]) => name).join(', ')];
    for (const world of [MOON, MERCURY]) {
      for (const distance of DISTANCES) {
        const costs = settings.map(([, ground]) => cost(world, distance, ground));
        rows.push(`${world === MOON ? 'Moon' : 'Mercury'} ${distance}: ` + costs.map((c) => `${c.reads.toFixed(2)}/${c.places.toFixed(1)}/${c.craters.toFixed(2)}`).join(', '));
        for (let i = 1; i < 6; i++) {
          expect(costs[i].reads).toBeLessThanOrEqual(costs[i - 1].reads);
          expect(costs[i].places).toBeLessThanOrEqual(costs[i - 1].places);
          expect(costs[i].craters).toBeLessThanOrEqual(costs[i - 1].craters);
          expect(costs[i].reads + costs[i].places + costs[i].craters).toBeLessThan(costs[i - 1].reads + costs[i - 1].places + costs[i - 1].craters);
        }
      }
    }
    console.log(rows.join('\n'));
  });

  it('never changes a crater by more than a few percent in one frame while easing', () => {
    // As BodiesLayer eases: from all to none in 1.5 s, at 60 frames a second.
    const shows = (pixels: number, pairs: number) => smoothstep(FADE_FROM, FADE_FULL, pixels / lateFor(pairs));
    let worst = 0;
    for (let pairs = 1; pairs > 0; ) {
      const next = ease(pairs, 0, 1 / 60 / 1.5);
      for (let pixels = 2; pixels < 30; pixels += 0.05) worst = Math.max(worst, Math.abs(shows(pixels, next) - shows(pixels, pairs)));
      pairs = next;
    }
    console.log(`most one crater changes in a frame: ${(100 * worst).toFixed(1)} %`);
    expect(worst).toBeLessThan(0.05);
  });

  it('keeps the craters seen growing smoothly in number on the medium tier', () => {
    // Every crater of a patch of Mercury, seen with pixels of one size.
    const middle = normalize([0.3, 0.5, 0.8]), wide = 0.2, grain = 0.0003;
    const found: Crater[] = [];
    for (const range of ranges(MERCURY).slice(1, 6)) {
      const centre = add(scale(middle, range.frequency), shiftOf(range)), reach = wide * range.frequency + 1;
      for (let x = Math.floor(centre[0] - reach); x <= centre[0] + reach; x++) {
        for (let y = Math.floor(centre[1] - reach); y <= centre[1] + reach; y++) {
          for (let z = Math.floor(centre[2] - reach); z <= centre[2] + reach; z++) {
            const cell: Vec3 = [x, y, z];
            if (Math.hypot(x + 0.5 - centre[0], y + 0.5 - centre[1], z + 0.5 - centre[2]) > reach) continue;
            found.push(...cratersIn(MERCURY, range, cell).filter((one) => dot(one.n, middle) > Math.cos(wide)));
          }
        }
      }
    }
    // How much of the craters of each size shows, against full detail, in steps of a quarter octave up from the smallest seen.
    const late = lateFor(detail(tiers.medium, 1).pairs);
    const shown = (one: Crater, share: number) => smoothstep(FADE_FROM, FADE_FULL, one.size / grain / (one.second ? share : 1));
    const kept: number[] = [];
    for (let size = 1.1 * FADE_FROM * grain; size < 0.006; size *= 2 ** 0.25) {
      const these = found.filter((one) => one.size >= size && one.size < size * 2 ** 0.25);
      kept.push(these.reduce((sum, one) => sum + shown(one, late), 0) / these.reduce((sum, one) => sum + shown(one, 1), 0));
    }
    console.log('share kept on medium, by size:', kept.map((value) => value.toFixed(2)).join(' '));
    for (let i = 1; i < kept.length; i++) expect(Math.abs(kept[i] - kept[i - 1])).toBeLessThan(0.2);
    expect(kept[kept.length - 1]).toBeGreaterThan(0.95);
  });
});
