import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import type { FlightInput } from '../src/flight/flight';
import { HeartOffer } from '../src/game/heart';
import { readSpot, writeSpot } from '../src/game/spot';
import { Voyage } from '../src/game/Voyage';
import { sitesOf } from '../src/render/bare/site';
import { discsOf } from '../src/render/blackhole/BlackHoleLayer';
import { displacement, move, rebase, type Position } from '../src/space/frames';
import { AU, LIGHT_YEAR } from '../src/space/units';
import { add, dot, length, normalize, scale, type Vec3 } from '../src/space/vec3';
import { listed, searchAll } from '../src/ui/search';
import type { Found } from '../src/world/cells';
import { cygnusX1, earth, milkyWay, milkyWayAxes, sun, surveys } from '../src/world/handcrafted';
import { fixedHomes, milkyWayHome } from '../src/world/home';
import { companionOf, loneIn, SMALL_HOLES, starSeed } from '../src/world/imaginedHoles';
import { starPlace } from '../src/world/imagined';
import { orbitTo } from '../src/world/orbiting';
import { Space } from '../src/world/space';
import { gapsFor, inGap } from '../src/world/surveys';
import { whereabouts } from '../src/world/whereabouts';
import { cachedCells } from './cachedCells';

const still: FlightInput = { move: [0, 0, 0], turn: [0, 0, 0], boost: false };
const { cell, hint } = SMALL_HOLES.lone;
const starAt = (index: number) => {
  const id = { from: 'cells' as const, level: 0, x: 40, y: 2, z: 3, index };
  const found: Found = { id, at: [320, 16, 24], reach: 8, values: Float32Array.from([0, 0, 0, 1, 0.3, 0.4, 0, 0]), offset: [0, 0, 0], distance: 0 };
  return { seed: starSeed(id), star: starPlace({ frame: milkyWay.position.frame, offset: found.at }, found) };
};
/** The pairs among the first so many stars of a cell. */
const pairs = (count: number) => Array.from({ length: count }, (_, i) => {
  const { seed, star } = starAt(i);
  const pair = companionOf(seed, star);
  return pair && { ...pair, index: i };
}).filter((one) => !!one);
/** The cells of the Sun's height on a ring as far out as the Sun. */
const ring = () => {
  const from = scale(displacement(milkyWay.position, sun.position), 1 / LIGHT_YEAR), { x, y, z } = milkyWayAxes;
  const r = Math.hypot(dot(from, x), dot(from, z)), h = dot(from, y);
  const cells = new Map<string, [number, number, number]>();
  for (let i = 0; i < 4000; i++) {
    const a = (i / 4000) * 2 * Math.PI;
    for (const out of [-600, -300, 0, 300, 600]) {
      const p = add(scale(y, h), add(scale(x, (r + out) * Math.cos(a)), scale(z, (r + out) * Math.sin(a))));
      const one = p.map((n) => Math.floor(n / cell)) as [number, number, number];
      cells.set(one.join(), one);
    }
  }
  return [...cells.values()];
};

describe('the imagined holes beside stars', () => {
  it('are as rare as documented, half of them with a disc, and always the same', () => {
    const all = pairs(30000);
    expect(all.length / 30000).toBeCloseTo(SMALL_HOLES.pair.share, 2.7);
    expect(all.filter((one) => !one.hole.blackHole!.bare).length / all.length).toBeCloseTo(SMALL_HOLES.pair.disc, 0.8);
    for (const { hole } of all) {
      expect(hole.blackHole!.solarMasses).toBeGreaterThanOrEqual(5);
      expect(hole.blackHole!.solarMasses).toBeLessThanOrEqual(20);
      expect(hole.origin).toBe('imagined');
    }
    const { seed, star } = starAt(all[0].index);
    expect(companionOf(seed, star)!.hole.blackHole).toEqual(all[0].hole.blackHole);
  });

  it('circle their stars well clear of them, and come round again', () => {
    for (const { star, hole } of pairs(3000)) {
      const at = (time: number) => {
        orbitTo(hole.orbit!, time);
        return displacement(star.position, hole.position);
      };
      const far = Array.from({ length: 200 }, (_, i) => length(at((i / 200) * 1e6)));
      expect(Math.min(...far)).toBeGreaterThan(7 * star.radius);
      expect(Math.max(...far)).toBeLessThan(hole.listedWithin!);
      expect(length(at(0)) / AU).toBeLessThan(3);
    }
  });

  it('are found on visiting the star, offered, listed only there, drawn and restored', async () => {
    const begin = async () => {
      const voyage = new Voyage(new Space(cachedCells(), undefined, fixedHomes), viewFromShot(shots.earth), earth);
      await voyage.settle();
      return voyage;
    };
    const voyage = await begin(), { space } = voyage;
    const kinds = new Set<boolean>();
    const stream = space.stars;
    // The imagined stars round the Sun that have a hole beside them.
    const found: Found[] = [];
    stream.find(space.starsAt, false, (dx, dy, dz, distance, data, start) => {
      const n = start / 8, what = stream['identify'](Math.floor(n / stream.capacity), n % stream.capacity);
      if (what.id.from === 'cells' && companionOf(starSeed(what.id), starAt(0).star)) {
        found.push({ ...what, offset: [dx, dy, dz], distance, values: data.slice(start, start + 8) });
      }
      return Infinity;
    });
    for (const one of found) {
      const star = voyage['visits'].visit(one, 'star');
      voyage.jumpTo(star);
      await voyage.settle();
      const hole = voyage.visited.find((visit) => visit.place === star)!.hole!;
      if (kinds.has(!!hole.blackHole!.bare)) continue;
      kinds.add(!!hole.blackHole!.bare);
      expect(whereabouts(voyage.places, voyage.flight.position)).toBe(star);
      expect(star.about).toContain('black hole');
      expect(voyage.listedPlaces).toContain(hole);
      expect(new HeartOffer().offer(voyage)).toEqual({ galaxy: star, hole });
      expect(sitesOf(voyage.visited).find((site) => site.hole === hole)!.companion).toBe(star);
      expect(discsOf([], voyage.visited).some((disc) => disc.place === hole)).toBe(!hole.blackHole!.bare);

      voyage.flyTo(hole);
      for (let i = 0; i < 60 * 200 && voyage.trip; i++) voyage.step(still, 1 / 60);
      for (let i = 0; i < 60; i++) voyage.step(still, 1 / 60);
      expect(voyage.trip).toBeUndefined();
      expect(voyage.distance(hole) / hole.arrival.distance).toBeCloseTo(1, 1);
      const next = await begin(), spot = readSpot(writeSpot(voyage.spot))!;
      expect(spot.near).toBe(hole.name);
      expect(next.restore(spot)).toBe(true);
      expect(next.near.name).toBe(hole.name);
      expect(next.distance(next.near)).toBeCloseTo(voyage.distance(hole), 2);

      // From afar, nothing tells of it.
      voyage.flight = { ...voyage.flight, position: rebase(move(star.position, [0.1 * LIGHT_YEAR, 0, 0])) };
      expect(voyage.listedPlaces).not.toContain(hole);
      expect(new HeartOffer().offer(voyage)?.hole).not.toBe(hole);
      if (kinds.size === 2) break;
    }
    expect(kinds.size).toBe(2);
    expect(discsOf([], voyage.visited).every((disc) => disc.place !== cygnusX1)).toBe(true);
  }, 120000);
});

describe('the lone imagined holes', () => {
  it('are about one within 100 light-years at the Sun\'s ring, fewer off the disc, and none in surveyed space', () => {
    const cells = ring(), holes = cells.map((one) => loneIn(milkyWayHome, one)).filter((one) => !!one);
    const within100 = (holes.length / cells.length) * (((4 / 3) * Math.PI * 100 ** 3) / cell ** 3);
    expect(within100).toBeGreaterThan(0.4);
    expect(within100).toBeLessThan(2);
    const up = scale(milkyWayAxes.y, 5000 / cell);
    const high = cells.map((one) => loneIn(milkyWayHome, one.map((n, i) => Math.round(n + up[i])) as [number, number, number])).filter((one) => !!one);
    expect(high.length).toBeLessThan(holes.length / 20);
    expect(loneIn(milkyWayHome, cells[0])).toEqual(loneIn(milkyWayHome, cells[0]));
    const gaps = gapsFor(surveys, 'stars', milkyWay.position);
    for (let x = -3; x < 3; x++) for (let y = -3; y < 3; y++) for (let z = -3; z < 3; z++) {
      const one = loneIn(milkyWayHome, [x, y, z]);
      if (one) expect(inGap(gaps, ...one.at)).toBe(false);
    }
  });

  it('are hinted at near and slow only, never searched, and lead there', async () => {
    const voyage = new Voyage(new Space(cachedCells(), undefined, fixedHomes), viewFromShot(shots.earth), earth);
    const cells = ring(), index = cells.findIndex((one) => loneIn(milkyWayHome, one));
    const { at } = loneIn(milkyWayHome, cells[index])!;
    const off = async (lightYears: number) => {
      const position: Position = move(milkyWay.position, scale([at[0] + lightYears, at[1], at[2]] as Vec3, LIGHT_YEAR));
      const forward: Vec3 = [-1, 0, 0];
      voyage.flight = { ...voyage.flight, position: rebase(position), velocity: [0, 0, 0], drive: [0, 0, 0], forward, right: [0, 0, -1], up: [0, 1, 0] };
      await voyage.settle();
      voyage.step(still, 1 / 60);
      return voyage.unseen;
    };
    expect(await off(3 * hint)).toBeUndefined();
    const hole = (await off(0.6 * hint))!;
    expect(hole.origin).toBe('imagined');
    expect(length(displacement(hole.position, voyage.flight.position)) / LIGHT_YEAR).toBeCloseTo(0.6 * hint, 1);
    expect(voyage.listedPlaces).not.toContain(hole);
    expect(searchAll(hole.name, voyage.listedPlaces)).not.toContain(hole);
    expect(listed(voyage.listedPlaces)).not.toContain(hole);
    expect(whereabouts(voyage.places, voyage.flight.position)).not.toBe(hole);
    expect(voyage.lookedAt()).toBe(hole);
    // Not in fast flight.
    voyage['lone'].look(voyage.flight.position, 3 * SMALL_HOLES.lone.slow * LIGHT_YEAR);
    expect(voyage.unseen).toBeUndefined();

    voyage.flyTo(hole);
    for (let i = 0; i < 60 * 200 && voyage.trip; i++) voyage.step(still, 1 / 60);
    voyage.step(still, 1 / 60);
    expect(voyage.trip).toBeUndefined();
    expect(voyage.unseen).toBeUndefined();
    expect(voyage.distance(hole) / hole.arrival.distance).toBeCloseTo(1, 1);
    expect(voyage.near).toBe(hole);
    expect(whereabouts(voyage.places, voyage.flight.position)).toBe(hole);
    expect(sitesOf([], voyage.places).some((site) => site.hole === hole && site.lone)).toBe(true);
    // A short press of a key does not leap away.
    voyage.step({ ...still, move: [0, 0, -1] }, 1 / 60);
    expect(length(voyage.flight.velocity)).toBeLessThan(100 * hole.radius);

    const next = new Voyage(new Space(cachedCells(), undefined, fixedHomes), viewFromShot(shots.earth), earth);
    expect(next.restore(readSpot(writeSpot(voyage.spot))!)).toBe(true);
    expect(next.near.name).toBe(hole.name);
    expect(next.distance(next.near)).toBeCloseTo(voyage.distance(hole), 2);
    expect(normalize(displacement(next.near.position, next.flight.position))[0]).toBeGreaterThan(0.9);
  }, 120000);
});
