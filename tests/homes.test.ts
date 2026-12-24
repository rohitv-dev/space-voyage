// @ts-expect-error the game has no Node types; only this test reads files
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import type { FlightInput } from '../src/flight/flight';
import { readSpot, writeSpot } from '../src/game/spot';
import { Voyage } from '../src/game/Voyage';
import { displacement, move, rebase, type Position } from '../src/space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../src/space/units';
import { length, normalize, scale, type Vec3 } from '../src/space/vec3';
import { readGalaxies } from '../src/world/catalogue/read';
import { CellStream, fillCells, sameObject, STRIDE, type Cell, type MakeCells } from '../src/world/cells';
import { cook } from '../src/world/cells.worker';
import { earth, milkyWay, milkyWayAxes, sunPosition, universe } from '../src/world/handcrafted';
import { axesOf, fixedHomes, homeOf, type Home } from '../src/world/home';
import { leftGalaxy, rbh1, runawayTrail, TRAIL_LENGTH, trailLine, trailShape } from '../src/world/runaway';
import { Space, starRecipe } from '../src/world/space';
import { cachedCells } from './cachedCells';

/** FNV-1a over the bits, so that any change at all shows. The count beside it shows that the cell is not empty. */
const hash = (data: Float32Array) => new Uint32Array(data.buffer).reduce((h, word) => Math.imul(h ^ word, 16777619) >>> 0, 2166136261);

describe('the stars of the Milky Way', () => {
  it('are the same as they always were', () => {
    const source = cook(starRecipe);
    const nearSun = scale(sunPosition.offset, 0.9), out = scale(milkyWayAxes.x, 0.7 * milkyWayAxes.radius);
    const places: [number, Vec3][] = [[1, nearSun], [4, nearSun], [7, nearSun], [2, [500, 0, 100]], [6, [500, 0, 100]], [8, out], [10, out]];
    const made = places.map(([level, at]) => {
      const [x, y, z] = at.map((v) => Math.floor(v / source.sizes[level]));
      const data = fillCells(source, [{ level, x, y, z }]);
      return [data.filter((_, i) => i % 8 === 3 && data[i] > 0).length, hash(data)];
    });
    expect(made).toEqual([
      [11, 1227100306], [84, 3057569404], [42, 2060774004], [192, 147332884], [192, 2491158574], [14, 2881806627], [10, 671506692],
    ]);
  });
});

const galaxy = (radius: number) => ({ ...milkyWay, name: 'Another', radius: radius * LIGHT_YEAR, axis: [0, 1, 0] as Vec3 });
const imagined = (index: number, radius = 30000) => homeOf(galaxy(radius), { from: 'cells', level: 0, x: 1, y: 2, z: 3, index });
const here = (home: Home): MakeCells => {
  const source = cook(home.recipe);
  return (cells: readonly Cell[]) => Promise.resolve(fillCells(source, cells));
};
const turn = () => new Promise((next) => setTimeout(next));

describe('the stars of other galaxies', () => {
  const { sizes, capacity } = cook(starRecipe);

  it('are the same when you come back, and no other galaxy has them', async () => {
    const one = imagined(0), other = imagined(1);
    const at = scale(axesOf(one.place).x, 6000), stream = new CellStream(sizes, capacity, here(one));
    const look = async (home: Home) => {
      stream.refill(home.key, here(home));
      await stream.settle(at);
      return stream.find(at, false, (_x, _y, _z, distance) => distance)!;
    };
    const first = await look(one), second = await look(other);
    expect(second.values).not.toEqual(first.values);
    expect(sameObject(first.id, second.id)).toBe(false);
    expect(stream.objectAt(first.id)).toBe(-1);
    expect(await look(imagined(0))).toEqual(first);
    expect(stream.objectAt(first.id)).toBeGreaterThanOrEqual(0);
  });

  it('are not mixed with a late answer for the galaxy left behind, which does not hold up the next', async () => {
    const waiting: (() => void)[] = [], asked: (readonly Cell[])[] = [];
    const stream = new CellStream(sizes, capacity, (cells) => new Promise((resolve) => {
      waiting.push(() => resolve(new Float32Array(cells.length * capacity * STRIDE).fill(7)));
    }));
    stream.update([0, 0, 0], 0, -1);
    stream.refill('c:next', (cells) => { asked.push(cells); return new Promise(() => {}); });
    stream.update([0, 0, 0], 0, -1);
    // The later one first: then the cells that the earlier one had are asked for again before that arrives.
    waiting[1]();
    await turn();
    waiting[0]();
    await turn();
    expect(asked).toHaveLength(2);
    expect(stream.data.every((value) => value === 0)).toBe(true);
  });

  it('are closer together in a smaller galaxy, so that it is as full of light as its glow', () => {
    // The same places of the same shape, in a galaxy and in one half its size.
    const count = (radius: number) => {
      const home = imagined(0, radius), { x } = axesOf(home.place), source = cook(home.recipe);
      let stars = 0;
      for (let i = 0; i < 40; i++) {
        const [cx, cy, cz] = scale(x, (0.4 + i * 0.005) * radius).map((v) => Math.floor(v / 512));
        const data = fillCells(source, [{ level: 6, x: cx, y: cy, z: cz }]);
        for (let n = 0; n < data.length; n += STRIDE) if (data[n + 3]) stars++;
      }
      return stars;
    };
    const large = count(208000), small = count(104000);
    expect(large).toBeGreaterThan(200);
    expect(small / large).toBeGreaterThan(1.6);
    expect(small / large).toBeLessThan(2.4);
  });
});

const file = (name: string) => readFileSync(new URL(`../public/catalogue/${name}`, import.meta.url));
const galaxies = readGalaxies(new Uint8Array(file('galaxies.bin')).buffer, JSON.parse(String(file('galaxy-names.json'))));
const still: FlightInput = { move: [0, 0, 0], turn: [0, 0, 0], boost: false };

describe('a saved spot beside a star of another galaxy', () => {
  const begin = async () => {
    const voyage = new Voyage(new Space(cachedCells(), { galaxies }), viewFromShot(shots.earth), earth);
    await voyage.settle();
    return voyage;
  };
  const goTo = async (voyage: Voyage, position: Position) => {
    voyage.flight = { ...voyage.flight, position: rebase(position), velocity: [0, 0, 0], drive: [0, 0, 0] };
    await voyage.settle();
  };
  /** From well inside the galaxy the camera is in: comes near a star, which is then visited by itself. */
  const visitStar = async (voyage: Voyage) => {
    const { space } = voyage;
    const found = space.stars.find(space.starsAt, false, (_x, _y, _z, distance) => distance)!;
    await goTo(voyage, move(voyage.flight.position, scale(found.offset, (1 - (0.01 * found.reach) / found.distance) * LIGHT_YEAR)));
    for (let i = 0; i < 90; i++) voyage.step(still, 1 / 60);
    const star = voyage.visited.find((one) => one.kind === 'star')!;
    expect(star.found.id).toMatchObject({ of: space.home.key });
    return star.place;
  };
  /** Restores after a refresh, with nothing visited. */
  const comesBack = async (voyage: Voyage) => {
    const spot = readSpot(writeSpot(voyage.spot))!, next = await begin();
    expect(spot.galaxy).toBeDefined();
    expect(next.restore(spot)).toBe(true);
    await next.settle();
    expect(next.near.name).toBe(voyage.near.name);
    expect(next.space.home.key).toBe(voyage.space.home.key);
    expect(length(displacement(voyage.flight.position, next.flight.position))).toBeLessThan(1e-6 * voyage.near.radius);
    expect(next.visited.map((one) => one.share)).toEqual([1, 1]);
  };
  const inside = (place: { position: Position; radius: number }) => move(place.position, scale(normalize([1, 0.1, 0.3]), 0.3 * place.radius));

  it('comes back in a real galaxy', async () => {
    const voyage = await begin();
    voyage.jumpTo(voyage.space.catalogue!.byName('Andromeda')!);
    await voyage.settle();
    await goTo(voyage, inside(voyage.near));
    expect(voyage.space.home.key).toBe('g:NGC0224');
    // Looking at its middle, where its own sprite would be picked: a star in front comes first.
    const forward = normalize(displacement(voyage.flight.position, voyage.near.position));
    voyage.flight = { ...voyage.flight, forward };
    expect(voyage.lookedAt()!.name).toMatch(/^Star /);
    expect(await visitStar(voyage)).toBe(voyage.near);
    await comesBack(voyage);
  }, 60000);

  it('comes back in a companion with its larger neighbour, and keeps both', async () => {
    const voyage = await begin();
    voyage.jumpTo(voyage.space.catalogue!.byName('NGC 5195')!);
    await voyage.settle();
    await goTo(voyage, inside(voyage.near));
    expect(voyage.space.home.key).toBe('g:NGC5195');
    await visitStar(voyage);
    const next = await begin();
    expect(next.restore(readSpot(writeSpot(voyage.spot))!)).toBe(true);
    await next.settle();
    const galaxies = () => next.visited.map((one) => one.place).filter((place) => place.galaxy && place.origin !== 'imagined');
    const both = galaxies();
    expect(both.map((place) => place.galaxy!.host)).toEqual([undefined, 'NGC5194']);
    for (let i = 0; i < 180; i++) next.step({ ...still, move: [0, 0, -1] }, 1 / 60);
    await next.settle();
    expect(galaxies()).toHaveLength(2);
    both.forEach((place, i) => expect(galaxies()[i]).toBe(place));
  }, 60000);

  it('comes back in an imagined galaxy', async () => {
    const voyage = await begin(), { space } = voyage;
    await goTo(voyage, { frame: universe, offset: [6, 2, 3] });
    const found = space.galaxies.find(space.galaxiesAt, false, (_x, _y, _z, distance) => distance)!;
    // Inside it, the galaxy is visited by itself.
    await goTo(voyage, { frame: universe, offset: [found.at[0] + 0.3 * found.values[4], found.at[1], found.at[2]] });
    for (let i = 0; i < 30; i++) voyage.step(still, 1 / 60);
    await voyage.settle();
    expect(space.home.key).toMatch(/^c:/);
    expect(await visitStar(voyage)).toBe(voyage.near);
    await comesBack(voyage);
  }, 60000);
});

describe('choosing the home', () => {
  /** A galaxy out in the open, light-years along x from a spot far from the Milky Way. */
  const out = (years: number): Position => ({ frame: universe, offset: [5 + (years * LIGHT_YEAR) / MEGAPARSEC, 0, 0] });
  const at = (index: number, years: number) => homeOf({ ...galaxy(30000), position: out(years) }, { from: 'cells', level: 0, x: 1, y: 2, z: 3, index });

  it('does not take turns between two that are close together', () => {
    const space = new Space(() => () => new Promise(() => {}), undefined, []);
    const one = at(0, 0), other = at(1, 40000);
    space.visited.push(one, other);
    const homes: string[] = [];
    const go = (years: number) => {
      // Slowly, so that the old stars have time to fade.
      for (let i = 0; i < 60; i++) space.update(out(years), 1 / 60);
      if (homes.at(-1) !== space.home.key) homes.push(space.home.key);
    };
    go(5000);
    for (let i = 0; i < 6; i++) go(i % 2 ? 19000 : 21000); // either side of halfway
    expect(homes).toEqual([one.key]);
    go(35000);
    for (let i = 0; i < 6; i++) go(i % 2 ? 19000 : 21000);
    expect(homes).toEqual([one.key, other.key]);
  });

  it('takes the stars of the galaxy the black hole left inside it, and the trail\'s outside', () => {
    const space = new Space(() => () => new Promise(() => {}), undefined, fixedHomes);
    const homeAt = (at: Position) => { space.update(at, -1); return space.home.place.name; };
    const inGalaxy = (radii: number, way: Vec3) => move(leftGalaxy.position, scale(normalize(way), radii * leftGalaxy.radius));
    /** years: along the trail from the hole. */
    const onTrail = (years: number) => {
      const [y, z] = trailLine(trailShape.table, years), off = [years - TRAIL_LENGTH / 2, y, z];
      const to = (i: number) => trailShape.axes.reduce((sum, axis, k) => sum + axis[i] * off[k] * LIGHT_YEAR, 0);
      return move(runawayTrail.position, [to(0), to(1), to(2)]);
    };
    const trail = () => {
      for (const at of [rbh1.position, onTrail(1000), onTrail(100000), onTrail(TRAIL_LENGTH - 10000)]) {
        expect(homeAt(at)).toBe(runawayTrail.name);
      }
    };
    trail();
    const ways: Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, -1], [...trailShape.axes[0]]];
    for (const radii of [0, 0.5, 0.95]) for (const way of ways) expect(homeAt(inGalaxy(radii, way))).toBe(leftGalaxy.name);
    // Just past its edge it holds on, so that the two cannot take turns, and then gives way.
    expect(homeAt(inGalaxy(1.1, [0, 1, 0]))).toBe(leftGalaxy.name);
    expect(homeAt(inGalaxy(1.5, [0, 1, 0]))).toBe(runawayTrail.name);
    expect(homeAt(inGalaxy(1.1, [0, 1, 0]))).toBe(runawayTrail.name);
    trail();
  });

  it('asks for no stars of a galaxy passed at speed', () => {
    const asked: string[] = [];
    const space = new Space((recipe) => (cells) => { asked.push(...cells.map(() => recipe.key)); return new Promise(() => {}); }, undefined, []);
    const home = at(0, 0);
    space.visited.push(home);
    // Four million light-years a second, right through it.
    for (let years = -600000; years < 600000; years += 4e6 / 60) space.update(out(years), 1 / 60);
    expect(space.stars.of).toBe(home.key);
    expect(asked.filter((key) => key === home.key)).toEqual([]);
  });
});
