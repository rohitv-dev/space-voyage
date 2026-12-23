import { describe, expect, it } from 'vitest';
import { fillCells, STRIDE, type Cell } from '../src/world/cells';
import { galaxyCells } from '../src/world/galaxyCells';
import { galaxyKind } from '../src/world/imagined';
import { seededRandom } from '../src/world/random';
import type { Gap } from '../src/world/surveys';
import { webDensity } from '../src/world/web';

const SEED = 20261223;
const source = galaxyCells(SEED, []);
const block = (level: number, first = 0): Cell[] =>
  Array.from({ length: 125 }, (_, i) => ({ level, x: first + (i % 5), y: Math.floor(i / 5) % 5, z: Math.floor(i / 25) }));

/** Every galaxy of some cells, with its place in megaparsecs. */
function galaxies(cells: readonly Cell[], from = source) {
  const data = fillCells(from, cells), found: { x: number; y: number; z: number; own: number }[] = [];
  cells.forEach((cell, c) => {
    const size = from.sizes[cell.level];
    for (let n = 0; n < from.capacity; n++) {
      const o = (c * from.capacity + n) * STRIDE;
      if (!data[o + 3]) break;
      found.push({ x: (cell.x + data[o]) * size, y: (cell.y + data[o + 1]) * size, z: (cell.z + data[o + 2]) * size, own: data[o + 7] });
    }
  });
  return found;
}

const random = seededRandom(1);
const densities = Array.from({ length: 20000 }, () => webDensity(SEED, random() * 2000 - 1000, random() * 2000 - 1000, random() * 2000 - 1000)).sort((a, b) => b - a);
const total = densities.reduce((sum, d) => sum + d, 0);

describe('the cosmic web', () => {
  it('repeats for the same seed, and changes with it', () => {
    const line = (seed: number) => Array.from({ length: 50 }, (_, i) => webDensity(seed, i * 7 - 170, 31, -12));
    expect(line(5)).toEqual(line(5));
    expect(line(5)).not.toEqual(line(6));
    const cell = { level: 4, x: -2, y: 1, z: 3 };
    expect(fillCells(source, [{ ...cell, x: 7 }, cell]).slice(source.capacity * STRIDE)).toEqual(fillCells(galaxyCells(SEED, []), [cell]));
  });

  it('is mostly void, with much of everything in a small share of space', () => {
    expect(densities.at(-1)).toBeGreaterThanOrEqual(0);
    expect(densities[0]).toBeLessThanOrEqual(1);
    expect(densities[densities.length / 2]).toBeLessThan((0.4 * total) / densities.length);
    const densest = densities.slice(0, densities.length / 10).reduce((sum, d) => sum + d, 0);
    expect(densest / total).toBeGreaterThan(0.5);
  });

  it('leaves voids 30 to 80 megaparsecs across', () => {
    // How far each of many lines runs before it meets a thread. A line through a void is usually a little shorter than the void.
    const runs: number[] = [];
    for (let line = 0; line < 150; line++) {
      const y = random() * 2000, z = random() * 2000;
      let run = 0;
      for (let x = 0; x < 1000; x++) {
        if (webDensity(SEED, x, y, z) < 0.1) run++;
        else { if (run > 10) runs.push(run); run = 0; }
      }
    }
    runs.sort((a, b) => a - b);
    const middle = runs[Math.floor(runs.length / 2)];
    expect(middle).toBeGreaterThan(25);
    expect(middle).toBeLessThan(80);
  });

  it('gathers galaxies far more than chance would', () => {
    // Counts in cubes 16 megaparsecs wide. For a random spread, the variance equals the mean. Small groups alone,
    // scattered at random, would make it about 3 times the mean, so the web must do clearly better.
    const found = galaxies(block(3)), width = 16, across = (5 * source.sizes[3]) / width;
    const counts = new Float64Array(across ** 3);
    for (const { x, y, z } of found) counts[(Math.floor(z / width) * across + Math.floor(y / width)) * across + Math.floor(x / width)]++;
    const mean = found.length / counts.length;
    const variance = counts.reduce((sum, n) => sum + (n - mean) ** 2, 0) / counts.length;
    expect(mean).toBeGreaterThan(3);
    expect(variance / mean).toBeGreaterThan(6);
    expect(counts.filter((n) => n === 0).length / counts.length).toBeGreaterThan(5 * Math.exp(-mean));
  });
});

describe('imagined galaxies', () => {
  it('stay out of surveyed regions, groups included', () => {
    const gap: Gap = { x: 70, y: 75, z: 80, radius: 40 };
    const found = [3, 4, 5].flatMap((level) => galaxies(block(level), galaxyCells(SEED, [gap])));
    expect(found.length).toBeGreaterThan(1000);
    for (const { x, y, z } of found) expect(Math.hypot(x - gap.x, y - gap.y, z - gap.z)).toBeGreaterThan(gap.radius * 0.99999);
  });

  it('are round more often in knots, and discs elsewhere', () => {
    const found = [3, 4, 5].flatMap((level) => galaxies(block(level)));
    const share = (kind: string, test: (density: number) => boolean) => {
      const some = found.filter(({ x, y, z }) => test(webDensity(SEED, x, y, z)));
      expect(some.length).toBeGreaterThan(300);
      return some.filter(({ own }) => galaxyKind(own) === kind).length / some.length;
    };
    expect(share('round', (d) => d > 0.5)).toBeGreaterThan(2 * share('round', (d) => d < 0.15));
    expect(share('spiral', (d) => d < 0.15)).toBeGreaterThan(0.5);
  });

  it('report how long a cell takes on every level', () => {
    source.sizes.forEach((_, level) => {
      const cells = block(level, 40), start = performance.now();
      fillCells(source, cells);
      console.log(`level ${level}: ${((performance.now() - start) / cells.length).toFixed(2)} ms per galaxy cell`);
    });
  });
});
