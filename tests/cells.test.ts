import { describe, expect, it } from 'vitest';
import { displacement, type Position } from '../src/space/frames';
import { length, normalize, scale, type Vec3 } from '../src/space/vec3';
import { CellStream, CELL_STRIDE, fillCells, STRIDE, type Cell, type CellSource } from '../src/world/cells';
import { cook } from '../src/world/cells.worker';
import { celestial, galactic, GALACTIC_POLE, TO_CENTRE } from '../src/world/directions';
import { boötesVoid, sagittariusA, sunPosition, surveys, universe } from '../src/world/handcrafted';
import { galaxyRecipe, Space, starRecipe } from '../src/world/space';
import { gapsFor, surveyAt } from '../src/world/surveys';

const stars = cook(starRecipe), galaxies = cook(galaxyRecipe);
const here = (source: CellSource) => (cells: readonly Cell[]) => Promise.resolve(fillCells(source, cells));
const objects = (source: CellSource, cell: Cell) => {
  const data = fillCells(source, [cell]), size = source.sizes[cell.level], found: { at: Vec3; light: number }[] = [];
  for (let i = 0; i < data.length && data[i + 3]; i += STRIDE) {
    found.push({ at: [(cell.x + data[i]) * size, (cell.y + data[i + 1]) * size, (cell.z + data[i + 2]) * size], light: data[i + 3] });
  }
  return found;
};

describe('cells of imagined objects', () => {
  for (const [name, source] of Object.entries({ stars, galaxies })) it(`${name} depend only on the cell`, () => {
    const cell = { level: 5, x: name === 'stars' ? -20 : 1, y: 0, z: 2 };
    const again = fillCells(source, [{ level: 3, x: 9, y: 9, z: 9 }, cell]).slice(source.capacity * STRIDE);
    expect(again).toEqual(fillCells(source, [cell]));
    expect(objects(source, cell)).not.toEqual(objects(source, { ...cell, x: cell.x + 1 }));
  });

  it('leave surveyed regions empty', () => {
    // Every cell that touches the void, on every level.
    const [gap] = gapsFor(surveys, 'galaxies', { frame: universe, offset: [0, 0, 0] });
    let outside = 0;
    galaxies.sizes.forEach((size, level) => {
      if (size < 16) return; // smaller cells are all inside or cost too much to list
      const range = (c: number) => [Math.floor((c - gap.radius) / size), Math.floor((c + gap.radius) / size)];
      const [x0, x1] = range(gap.x), [y0, y1] = range(gap.y), [z0, z1] = range(gap.z);
      for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        for (const { at } of objects(galaxies, { level, x, y, z })) {
          expect(Math.hypot(at[0] - gap.x, at[1] - gap.y, at[2] - gap.z)).toBeGreaterThan(gap.radius * 0.999);
          outside++;
        }
      }
    });
    expect(outside).toBeGreaterThan(500); // the space around it is not empty
    expect(surveyAt(surveys, boötesVoid.position)?.name).toBe('The Boötes Void');
    expect(surveyAt(surveys, { frame: universe, offset: [30, 0, 0] })).toBeUndefined();
  });

  it('crowd towards the centre of the galaxy, and thin out above it', () => {
    // With no real stars to make way for: near the Sun all the bright ones do.
    if (starRecipe.kind !== 'stars') throw new Error('Not stars');
    const [seed, shape, axes, rules] = starRecipe.settings;
    const stars = cook({ kind: 'stars', key: 'all', settings: [seed, shape, axes, { ...rules, known: { all: -100, none: -99 } }] });
    const count = (at: Vec3) => objects(stars, { level: 7, x: Math.floor(at[0] / 1024), y: Math.floor(at[1] / 1024), z: Math.floor(at[2] / 1024) }).length;
    const sun = sunPosition.offset, inner = scale(sun, 0.3), above = [sun[0] + GALACTIC_POLE[0] * 5000, sun[1] + GALACTIC_POLE[1] * 5000, sun[2] + GALACTIC_POLE[2] * 5000] as const;
    expect(count(inner)).toBeGreaterThan(count(sun));
    expect(count(sun)).toBeGreaterThan(count(above));
  });
});

describe('the stream of cells', () => {
  it('fills up around the camera and follows it', async () => {
    const stream = new CellStream(stars.sizes, stars.capacity, here(stars));
    await stream.settle(sunPosition.offset);
    const shown = () => { let n = 0; for (let i = 0; i < stream.count; i++) if (stream.cells[i * CELL_STRIDE + 4] > 0.99) n++; return n; };
    expect(shown()).toBe(stream.count);
    const again = (at: Vec3) => stream.find(at, false, (_x, _y, _z, distance) => distance);
    const first = again(sunPosition.offset);
    // Go away, come back, and find the same star.
    const far: Vec3 = [sunPosition.offset[0] + 900, sunPosition.offset[1], sunPosition.offset[2]];
    await stream.settle(far);
    expect(again(far)?.offset).not.toEqual(first?.offset);
    await stream.settle(sunPosition.offset);
    expect(again(sunPosition.offset)).toEqual(first);
    expect(first!.distance).toBeGreaterThan(4.2);
  });

  it('moves nothing but by the camera, even across the edges of cells', async () => {
    const stream = new CellStream([8], stars.capacity, here({ ...stars, sizes: [8] }));
    const sun = sunPosition.offset;
    let at: Vec3 = [Math.ceil(sun[0] / 8) * 8 - 0.01, sun[1], sun[2]]; // about to cross an edge
    await stream.settle(at);
    const nearestStar = () => stream.find(at, false, (_x, _y, _z, distance) => distance)!;
    const before = nearestStar();
    at = [at[0] + 0.02, at[1], at[2]];
    await stream.settle(at);
    const after = nearestStar();
    expect(after.id).toEqual(before.id);
    expect(before.offset[0] - after.offset[0]).toBeCloseTo(0.02, 9);
  });

  it('rests the small levels at high speed', async () => {
    const stream = new CellStream([8, 1024], stars.capacity, here({ ...stars, sizes: [8, 1024] }));
    await stream.settle(sunPosition.offset);
    for (let i = 0; i < 60; i++) stream.update(sunPosition.offset, 500, 1 / 60);
    expect(stream.cells[4]).toBe(0);
    expect(stream.cells[(stream.count - 1) * CELL_STRIDE + 4]).toBeGreaterThan(0.9);
  });

  it('reports how long a cell takes, on average', () => {
    const cells = Array.from({ length: 125 }, (_, i) => ({ level: 4, x: i % 5, y: Math.floor(i / 5) % 5, z: Math.floor(i / 25) }));
    for (const source of [stars, galaxies]) {
      const start = performance.now();
      fillCells(source, cells);
      console.log(`${((performance.now() - start) / cells.length).toFixed(2)} ms per cell`);
    }
  });

  it('serves both kinds from one camera position', async () => {
    const space = new Space((recipe) => here(cook(recipe)));
    const at: Position = { frame: universe, offset: [60, -20, 35] };
    await space.settle(at);
    expect(space.galaxiesAt[0]).toBeCloseTo(60, 9);
    expect(space.galaxies.find(space.galaxiesAt, false, (_x, _y, _z, d) => d)).toBeDefined();
    expect(space.stars.find(space.starsAt, false, (_x, _y, _z, d) => d)).toBeUndefined(); // no stars between galaxies
  });
});

describe('objects coming into sight in flight', () => {
  const SIZE = 16, EACH = 4, STEP = 1 / 120, DELAY = 0.05;

  /** A stream of one level whose cells come DELAY seconds after they are asked for, and a clock to fly it by. */
  function flying() {
    let now = 0, x = 0;
    const waiting: { due: number; give(): void }[] = [];
    const stream = new CellStream([SIZE], EACH, (cells) => new Promise((resolve) => {
      const made = new Float32Array(cells.length * EACH * STRIDE);
      // Spread through each cell, the same in all of them.
      for (let i = 0; i < cells.length * EACH; i++) made.set([((i % EACH) + 0.5) / EACH, ((i * 3) % EACH + 0.5) / EACH, ((i * 5) % EACH + 0.5) / EACH, 1], i * STRIDE);
      waiting.push({ due: now + DELAY, give: () => resolve(made) });
    }));
    const answer = async () => {
      while (waiting.length && waiting[0].due <= now) waiting.shift()!.give();
      for (let i = 0; i < 8; i++) await null; // the answer is taken in and the next cells asked for
    };
    /** One frame at a speed in reaches a second. */
    const frame = async (pace: number) => {
      now += STEP;
      x += pace * SIZE * STEP;
      stream.update([x, 0, 0], pace * SIZE, STEP);
      await answer();
    };
    const start = async () => {
      const settled = stream.settle([0, 0, 0]);
      while (!stream.filled) { now += STEP; await answer(); }
      await settled;
    };
    return { stream, start, frame, time: () => now };
  }

  /** How strongly each object shows by its distance and its cell, as the shaders have it. */
  function shown(stream: CellStream) {
    const all = new Map<string, number>(), { cells, data } = stream;
    for (let slot = 0; slot < stream.count; slot++) {
      const o = slot * CELL_STRIDE;
      if (!cells[o + 4]) continue;
      for (let n = 0; n < EACH; n++) {
        const start = (slot * EACH + n) * STRIDE;
        const d = Math.hypot(...[0, 1, 2].map((k) => cells[o + k] + data[start + k] * cells[o + 3]));
        const t = Math.min(1, Math.max(0, (d / cells[o + 5] - cells[o + 6]) / (2 - cells[o + 6])));
        all.set(`${slot}:${n}`, (1 - t * t * (3 - 2 * t)) * cells[o + 4]);
      }
    }
    return all;
  }

  it('take their time, however fast the flight', async () => {
    for (const pace of [1.5, 2.5]) {
      const { stream, start, frame, time } = flying();
      await start();
      for (let i = 0; i < 1 / STEP; i++) await frame(pace * i * STEP); // picking up speed
      /** When each was last not to be seen. */
      const unseen = new Map<string, number>();
      let quickest = Infinity, arrived = 0;
      for (let i = 0; i < 3 / STEP; i++) {
        await frame(pace);
        for (const [who, light] of shown(stream)) {
          if (light <= 0.01) unseen.set(who, time());
          else if (light >= 0.99 && unseen.has(who)) {
            quickest = Math.min(quickest, time() - unseen.get(who)!);
            unseen.delete(who);
            arrived++;
          }
        }
      }
      expect(arrived).toBeGreaterThan(40);
      expect(quickest).toBeGreaterThan(0.33);
    }
  });

  it('come back gently after braking, their cells there in time', async () => {
    for (const braking of [1.15, Infinity]) { // as an automatic flight arrives, and all at once
      const { stream, start, frame, time } = flying();
      await start();
      for (let i = 0; i < 1 / STEP; i++) await frame(20);
      let first = 0, there = 0, pace = 20;
      for (let i = 0; i < 8 / STEP; i++) {
        pace = braking === Infinity ? 0 : pace * Math.exp(-braking * STEP);
        await frame(pace);
        let most = 0;
        for (let slot = 0; slot < stream.count; slot++) most = Math.max(most, stream.cells[slot * CELL_STRIDE + 4]);
        if (most > 0.01 && !first) { first = time(); for (let slot = 0; slot < stream.count; slot++) there += stream.cells[slot * CELL_STRIDE + 4] > 0 ? 1 / stream.count : 0; }
        if (most > 0.99) break;
      }
      expect(time() - first).toBeGreaterThan(braking === Infinity ? 1.3 : 0.35);
      if (braking !== Infinity) expect(there).toBeGreaterThan(0.7); // the rest are just coming into the cube
    }
  });

  it('leave the view at rest and in slow flight as it was', async () => {
    const { stream, start, frame } = flying();
    const from = () => stream.cells[(stream.count - 1) * CELL_STRIDE + 6];
    await start();
    expect(from()).toBe(1.5);
    for (let i = 0; i < 1 / STEP; i++) await frame(0.5);
    expect(from()).toBe(1.5);
    for (let i = 0; i < 1 / STEP; i++) await frame(2.5);
    expect(from()).toBe(1);
    await frame(0); // braking brightens nothing at once
    expect(from()).toBeLessThan(1.01);
    for (let i = 0; i < 2 / STEP; i++) await frame(0);
    expect(from()).toBe(1.5);
    for (let i = 0; i < 1 / STEP; i++) await frame(2.5);
    await start(); // a jump
    expect(from()).toBe(1.5);
  });
});

describe('directions on the sky', () => {
  it('agree with the real sky', () => {
    // Sagittarius A* lies towards the centre, and the void 60 degrees above the plane.
    expect(length([0, 1, 2].map((i) => celestial(266.417, -29.008)[i] - TO_CENTRE[i]) as unknown as Vec3)).toBeLessThan(0.01);
    const up = normalize(displacement(sagittariusA.position, boötesVoid.position)).reduce((sum, x, i) => sum + x * GALACTIC_POLE[i], 0);
    expect((Math.asin(up) * 180) / Math.PI).toBeCloseTo(59, -0.5);
    expect(length(galactic(123, 45))).toBeCloseTo(1, 9);
  });
});
