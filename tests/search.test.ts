import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import { Voyage } from '../src/game/Voyage';
import { displacement, move, type Position } from '../src/space/frames';
import { MEGAPARSEC } from '../src/space/units';
import { length, normalize, scale, type Vec3 } from '../src/space/vec3';
import { CellStream, CELL_STRIDE, fillCells, STRIDE, type Found } from '../src/world/cells';
import { cook } from '../src/world/cells.worker';
import { boötesVoid, earth, handcrafted, milkyWay } from '../src/world/handcrafted';
import { nearest, room } from '../src/world/nearest';
import { seededRandom } from '../src/world/random';
import { galaxyRecipe, Space } from '../src/world/space';

type Score = Parameters<CellStream['find']>[2];

/** The search as it was: every object of every cell that shows. */
function fullFind(stream: CellStream, at: Vec3, near: boolean, score: Score): Found | undefined {
  const { sizes, capacity, data, cells } = stream;
  const slots = (stream as unknown as { slots: { level: number; x: number; y: number; z: number; state: string }[] }).slots;
  let best = Infinity, found = -1, slotFound = -1;
  slots.forEach((slot, i) => {
    if (slot.state !== 'full' || !cells[i * CELL_STRIDE + 4]) return;
    const size = sizes[slot.level];
    if (near && Math.max(Math.abs(slot.x - Math.floor(at[0] / size)), Math.abs(slot.y - Math.floor(at[1] / size)), Math.abs(slot.z - Math.floor(at[2] / size))) > 1) return;
    const cx = slot.x * size - at[0], cy = slot.y * size - at[1], cz = slot.z * size - at[2];
    for (let n = 0; n < capacity; n++) {
      const start = (i * capacity + n) * STRIDE;
      if (!data[start + 3]) break;
      const x = cx + data[start] * size, y = cy + data[start + 1] * size, z = cz + data[start + 2] * size;
      const value = score(x, y, z, Math.sqrt(x * x + y * y + z * z), data, start);
      if (value < best) { best = value; found = start; slotFound = i; }
    }
  });
  if (found < 0) return undefined;
  const { level, x, y, z } = slots[slotFound], size = sizes[level];
  const offset: Vec3 = [(x + data[found]) * size - at[0], (y + data[found + 1]) * size - at[1], (z + data[found + 2]) * size - at[2]];
  const id = { from: 'cells' as const, level, x, y, z, index: (found / STRIDE) % capacity };
  const where: Vec3 = [(x + data[found]) * size, (y + data[found + 1]) * size, (z + data[found + 2]) * size];
  return { offset, distance: Math.hypot(...offset), values: data.slice(found, found + STRIDE), id, reach: size, at: where };
}

/** What Voyage keeps to itself. */
interface Inside {
  measureRoom(stopping?: boolean): number;
  slowed(pace: number): number;
  visit(found: Found, kind: 'galaxy'): unknown;
  visits: { progress: number; paced: number }[];
}

// Copied from Voyage.
const real = handcrafted.places();
const smooth = (from: number, to: number, x: number) => { const t = Math.min(1, Math.max(0, (x - from) / (to - from))); return t * t * (3 - 2 * t); };
function paceScore(voyage: Voyage): Score {
  const { velocity, drive, forward } = voyage.flight;
  const [a, b, c] = length(drive) > 0.05 ? normalize(velocity) : forward;
  return (x, y, z, distance, data, start) => {
    const along = x * a + y * b + z * c, radius = data[start + 4], miss = Math.sqrt(Math.max(0, distance * distance - along * along));
    const inTheWay = along > 0 ? 1 - smooth(radius + 0.002 * distance, 2 * radius + 0.006 * distance, miss) : 0;
    const ahead = Math.max(inTheWay, smooth(0.985, 0.9985, along / distance));
    return Math.max(distance, data[start + 4]) * Math.exp(Math.log(30) + Math.log(2.5 / 30) * ahead);
  };
}
function fullRoom(voyage: Voyage): number {
  const { position } = voyage.flight, { space } = voyage;
  const around = Math.min(room(nearest(real, position), position), 60 * MEGAPARSEC), score = paceScore(voyage);
  const galaxy = fullFind(space.galaxies, space.galaxiesAt, true, score);
  return (voyage as unknown as Inside).slowed(galaxy ? Math.min(around, score(...galaxy.offset, galaxy.distance, galaxy.values, 0) * MEGAPARSEC) : around);
}

const source = cook(galaxyRecipe);
const make = () => (cells: Parameters<typeof fillCells>[1]) => Promise.resolve(fillCells(source, cells));
/** Megaparsecs from the galaxy's centre, as Space measures. */
const galaxiesAt = (at: Position) => scale(displacement(milkyWay.position, at), 1 / MEGAPARSEC);

describe('searching only the cells that can win', () => {
  it('leaves the same room as searching them all, and finds the same galaxy', async () => {
    const space = new Space(make), voyage = new Voyage(space, viewFromShot(shots.earth), earth), inside = voyage as unknown as Inside;
    const { galaxies } = space, random = seededRandom(7);
    const unit = (): Vec3 => normalize([random() - 0.5, random() - 0.5, random() - 0.5]);
    const counts = { positions: 0, found: 0, full: 0, pruned: 0, fading: 0, unfilled: 0, visited: 0, bounded: 0 };
    let fullTime = 0, prunedTime = 0;

    const check = () => {
      const at = space.galaxiesAt, position = move(milkyWay.position, scale(at, MEGAPARSEC));
      // Fly any way, sometimes by the drive, at times very close to the nearest galaxy's side.
      const way = unit(), driven = random() < 0.3;
      voyage.flight = { ...voyage.flight, position, forward: way, velocity: driven ? unit() : [0, 0, 0], drive: driven ? [0, 0, 1] : [0, 0, 0] };

      let before = performance.now();
      const expected = fullRoom(voyage);
      fullTime += performance.now() - before;
      before = performance.now();
      const got = inside.measureRoom();
      prunedTime += performance.now() - before;
      // Measured in two parts, so the last digit may round differently.
      expect(Math.abs(got / expected - 1) < 1e-14, `${got} is not ${expected} at ${at}`).toBe(true);

      // The galaxy itself, and how many were scored for it, with the same start as the game has.
      const pace = paceScore(voyage);
      let scored = 0;
      const counted: Score = (...all) => { scored++; return pace(...all); };
      const whole = fullFind(galaxies, at, true, counted);
      counts.full += scored;
      scored = 0;
      const beat = (Math.min(room(nearest(real, position), position), 60 * MEGAPARSEC) / MEGAPARSEC) * (1 + 1e-6);
      const found = galaxies.find(at, true, counted, (distance) => distance * 2.5 * (1 - 1e-6), beat);
      counts.pruned += scored;
      const value = (one: Found) => pace(...one.offset, one.distance, one.values, 0);
      if (whole && value(whole) * MEGAPARSEC < (beat * MEGAPARSEC) / (1 + 2e-6)) {
        counts.found++;
        expect(found?.id).toEqual(whole.id);
      } else counts.bounded++;

      // And with no start to beat, over all the cells, as for the nearest galaxy on the label.
      if (counts.positions % 20 === 0) {
        const plain: Score = (_x, _y, _z, distance) => distance;
        const all = fullFind(galaxies, at, false, plain), few = galaxies.find(at, false, plain, (distance) => distance * (1 - 1e-6));
        expect([few?.id, few?.distance]).toEqual([all?.id, all?.distance]);
      }
      counts.positions++;
    };

    const place = (at: Vec3) => { space.galaxiesAt = at; };
    const bases: [string, Vec3][] = [
      ['near Earth', galaxiesAt(earth.position)], ['between galaxies', [61, -37, 23]], ['far out', [-412, 256, 130]],
      ['the middle of the Boötes Void', galaxiesAt(boötesVoid.position)],
      ['the edge of the Boötes Void', galaxiesAt(move(boötesVoid.position, scale(unit(), boötesVoid.radius)))],
    ];
    // A crowded knot: a galaxy of the fullest small cell near by.
    let knot: Vec3 = [0, 0, 0], most = 0;
    for (let x = -6; x <= 6; x++) for (let y = -6; y <= 6; y++) for (let z = -6; z <= 6; z++) {
      const made = fillCells(source, [{ level: 0, x, y, z }]);
      let held = 0;
      while (held < source.capacity && made[held * STRIDE + 3]) held++;
      if (held > most) { most = held; knot = [(x + made[0]) * 4, (y + made[1]) * 4, (z + made[2]) * 4]; }
    }
    bases.push(['a crowded knot', knot]);

    for (const [, base] of bases) {
      place(base);
      await galaxies.settle(base);
      // Scattered about, then exactly on the faces, edges and corners of cells of each size.
      for (let i = 0; i < 400; i++) { place(base.map((v) => v + (random() - 0.5) * 6) as unknown as Vec3); check(); }
      for (let i = 0; i < 100; i++) {
        const size = source.sizes[i % 4], faces = 1 + (i % 3);
        place(base.map((v, axis) => (axis < faces ? Math.round(v / size) * size : v)) as unknown as Vec3);
        check();
      }
      // Visiting some of what is around, which also slows the flight.
      place(base);
      const around = galaxies.find(base, true, (_x, _y, _z, distance) => distance);
      if (around) {
        inside.visit(around, 'galaxy');
        for (const visit of inside.visits) visit.progress = visit.paced = random();
        for (let i = 0; i < 50; i++) { place(base.map((v) => v + (random() - 0.5) * 2) as unknown as Vec3); counts.visited++; check(); }
        inside.visits.length = 0;
      }
    }

    // Flying fast: cells behind are dropped before those ahead are made, and whole levels fade.
    for (const speed of [8, 40, 150, 600]) {
      let at: Vec3 = [30, 10, -20];
      await galaxies.settle(at);
      const way = unit();
      for (let frame = 0; frame < 150; frame++) {
        at = at.map((v, i) => v + (way[i] * speed) / 60) as unknown as Vec3;
        galaxies.update(at, speed, 1 / 60);
        place(at);
        const shows = Array.from({ length: galaxies.count }, (_, i) => galaxies.cells[i * CELL_STRIDE + 4]);
        if (shows.some((share) => share > 0 && share < 1)) counts.fading++;
        if (shows.some((share) => share === 0)) counts.unfilled++;
        check();
        if (frame % 3 === 0) await Promise.resolve();
      }
      await galaxies.full();
    }

    console.log(counts, `\ngalaxies scored per frame: ${(counts.full / counts.positions).toFixed(0)} before, ${(counts.pruned / counts.positions).toFixed(0)} after`
      + `\nms per frame: ${(fullTime / counts.positions).toFixed(3)} before, ${(prunedTime / counts.positions).toFixed(3)} after`);
    expect(counts.positions).toBeGreaterThan(3000);
    expect(counts.found).toBeGreaterThan(500);
    for (const kind of ['fading', 'unfilled', 'visited'] as const) expect(counts[kind], kind).toBeGreaterThan(50);
  }, 300000);
});
