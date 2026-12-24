// @ts-expect-error the game has no Node types; only this test reads files
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import type { FlightInput } from '../src/flight/flight';
import { readSpot, writeSpot } from '../src/game/spot';
import { Voyage } from '../src/game/Voyage';
import { displacement, move } from '../src/space/frames';
import { AU, KM, LIGHT_YEAR } from '../src/space/units';
import { length, normalize, sub, type Vec3 } from '../src/space/vec3';
import { readStars } from '../src/world/catalogue/read';
import { earth, sunPosition, trappist1 } from '../src/world/handcrafted';
import { CLEAR, EARTH_RADIUS, FROZEN, GASEOUS, imagineSystem, MOLTEN, SOLAR_RADIUS } from '../src/world/planets';
import { Space } from '../src/world/space';
import type { Place } from '../src/world/types';
import { cachedCells } from './cachedCells';

const step = 1 / 60;
const still: FlightInput = { move: [0, 0, 0], turn: [0, 0, 0], boost: false };
const cells = cachedCells();
const named = (name: string) => trappist1.places.find((place) => place.name === name)!;
const out = (place: Place, voyage: Voyage) => displacement(place.position, voyage.flight.position);

async function begin(): Promise<Voyage> {
  const voyage = new Voyage(new Space(cells), viewFromShot(shots.earth), earth);
  await voyage.space.settle(voyage.flight.position);
  return voyage;
}

describe('the planet maker', () => {
  const system = (seed: number) => imagineSystem(seed, 'Star', (0.6 + 3.6 * ((seed * 0.618) % 1)) * SOLAR_RADIUS, (seed * 0.755) % 1);

  it('makes the same system from the same seed', () => {
    for (let seed = 0; seed < 50; seed++) expect(system(seed)).toEqual(system(seed));
  });

  it('makes no impossible world', () => {
    const counts = new Set<number>(), kinds = new Set<string>();
    for (let seed = 0; seed < 4000; seed++) {
      const { star, planets } = system(seed);
      counts.add(planets.length);
      let before = (CLEAR * star.radius * SOLAR_RADIUS) / AU;
      for (const { facts, world, period } of planets) {
        const { radius, mass, light, au } = facts, gas = radius >= GASEOUS, what = `seed ${seed}: ${JSON.stringify([facts, world])}`;
        kinds.add(world.kind);
        expect(au, what).toBeGreaterThanOrEqual(before * 0.999999);
        before = au * 1.4;
        expect(period, what).toBeGreaterThan(0);
        expect(world.kind === 'gas giant' || world.kind === 'ice giant', what).toBe(gas);
        if (!gas) {
          // Between a fluffy rock and solid iron.
          expect(mass / radius ** 3, what).toBeGreaterThan(0.4);
          expect(mass / radius ** 3, what).toBeLessThan(2);
          expect(world.kind === 'molten', what).toBe(light > MOLTEN);
          if (world.kind === 'ice') expect(light, what).toBeLessThanOrEqual(FROZEN);
          if (light <= FROZEN) expect(world.kind, what).toBe('ice');
        }
        if (world.kind === 'ocean') expect(star.temperature >= 4500 && light > FROZEN && light <= 1.2, what).toBe(true);
        if (world.kind === 'molten' || world.kind === 'bare') expect(world.clouds + world.ice, what).toBe(0);
        if (world.rings) expect(gas && light < 0.2 && world.rings[0] > 1 && world.rings[1] > world.rings[0], what).toBe(true);
        if (world.locked) expect(world.moons, what).toEqual([]);
        for (const moon of world.moons) {
          expect(moon.radius, what).toBeLessThan(radius / 3);
          expect(moon.distance, what).toBeGreaterThan(world.rings?.[1] ?? 2);
        }
        for (const share of [...world.colour, world.clouds, world.ice, world.roughness]) expect(share >= 0 && share <= 1, what).toBe(true);
      }
    }
    expect([...counts].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(kinds.size).toBe(7);
  });
});

describe('TRAPPIST-1', () => {
  const planets = () => trappist1.places.slice(1);

  it('has the measured sizes, distances and years, and b and c bare', () => {
    expect(length(displacement(sunPosition, trappist1.star.position)) / LIGHT_YEAR).toBeCloseTo(40.7, 6);
    expect(trappist1.star.radius / SOLAR_RADIUS).toBeCloseTo(0.119, 6);
    expect(planets().map((p) => Number((p.radius / EARTH_RADIUS).toFixed(3)))).toEqual([1.116, 1.097, 0.788, 0.92, 1.045, 1.129, 0.755]);
    const away = planets().map((p) => length(displacement(trappist1.star.position, p.position)) / KM / 1e6);
    [1.73, 2.36, 3.33, 4.38, 5.76, 7.01, 9.26].forEach((far, i) => expect(away[i]).toBeCloseTo(far, 6));
    // The game's year over b's is as the real ones are.
    const years = planets().map((p) => planets()[0].orbit!.rate! / p.orbit!.rate!);
    [1.51, 2.42, 4.05, 6.1, 9.21, 12.35, 18.77].forEach((days, i) => expect(years[i]).toBeCloseTo(days / 1.51, 6));
    expect(planets().slice(0, 2).map((p) => p.body!.kind)).toEqual(['world', 'world']);
    // No thick air.
    expect(planets().slice(0, 2).map((p) => p.body!.surface!.haze)).toEqual([0, 0]);
    expect(planets().slice(0, 2).every((p) => p.about!.includes('bare rock'))).toBe(true);
  });

  it('is not in the catalogue of real stars as well', () => {
    const file = (name: string) => readFileSync(new URL(`../public/catalogue/${name}`, import.meta.url));
    const { count, at } = readStars(new Uint8Array(file('stars.bin')).buffer, JSON.parse(String(file('star-names.json'))) as unknown);
    const own = displacement(sunPosition, trappist1.star.position).map((v) => v / LIGHT_YEAR) as unknown as Vec3;
    let nearest = Infinity;
    for (let i = 0; i < count; i++) nearest = Math.min(nearest, length(sub([at[3 * i], at[3 * i + 1], at[3 * i + 2]], own)));
    expect(nearest).toBeGreaterThan(0.5);
  });
});

describe('moving planets', () => {
  it('are reached without a leap in speed, and stay', async () => {
    const voyage = await begin();
    voyage.jumpTo(named('TRAPPIST-1 b'));
    const goal = named('TRAPPIST-1 e');
    voyage.flyTo(goal);
    let before = out(goal, voyage), moved: Vec3 | undefined, sharpest = 0, fastest = 0;
    for (let i = 0; i < 90 * 60 && voyage.trip; i++) {
      voyage.step(still, step);
      const now = out(goal, voyage), movement = sub(now, before);
      // How much the way past the goal changes in one frame.
      if (moved) sharpest = Math.max(sharpest, length(sub(movement, moved)));
      fastest = Math.max(fastest, length(movement));
      [before, moved] = [now, movement];
    }
    expect(voyage.trip).toBeUndefined();
    expect(length(out(goal, voyage)) / goal.radius).toBeCloseTo(goal.arrival.distance, 0);
    expect(sharpest).toBeLessThan(0.1 * fastest);
    const there = out(goal, voyage);
    for (let i = 0; i < 600; i++) voyage.step(still, step);
    expect(length(sub(out(goal, voyage), there)) / goal.radius).toBeLessThan(0.05); // the last of the flight's own coasting
    expect(voyage.near).toBe(goal);
  }, 20000);

  it('are left without rushing at the camera', async () => {
    const voyage = await begin();
    const left = named('TRAPPIST-1 b'), goal = named('TRAPPIST-1 e');
    voyage.jumpTo(left);
    voyage.flyTo(goal);
    let nearest = Infinity;
    for (let i = 0; i < 90 * 60 && voyage.trip; i++) {
      voyage.step(still, step);
      nearest = Math.min(nearest, length(out(left, voyage)) / left.radius);
    }
    expect(nearest).toBeGreaterThan(3.4);
    expect(voyage.trip).toBeUndefined();
    expect(length(out(goal, voyage)) / goal.radius).toBeCloseTo(goal.arrival.distance, 0);
  }, 20000);

  it('come back with a saved spot beside an imagined one', async () => {
    const voyage = await begin();
    voyage.jumpTo(trappist1.star);
    voyage.flight = { ...voyage.flight, position: move(voyage.flight.position, [40 * LIGHT_YEAR, 0, 0]) };
    await voyage.settle();
    // Look about until a star with planets is visited.
    let planet: Place | undefined;
    for (let i = 0; i < 400 && !planet; i++) {
      const found = voyage.space.stars.find(voyage.space.starsAt, true, (x, y, z, distance) => distance * (1 + ((x * 7 + y * 3 + z + i) % 5)))!;
      voyage.flight = { ...voyage.flight, forward: normalize(found.offset) };
      const star = voyage.lookedAt();
      planet = star && voyage.places.find((place) => place.orbit && place.origin === 'imagined');
      if (!planet) voyage.flight = { ...voyage.flight, position: move(voyage.flight.position, [3 * LIGHT_YEAR, 0, 0]) };
      voyage.space.update(voyage.flight.position, -1);
      await voyage.space.settle(voyage.flight.position);
    }
    expect(planet).toBeDefined();
    voyage.jumpTo(planet!);
    for (let i = 0; i < 120; i++) voyage.step(still, step);
    const spot = readSpot(writeSpot(voyage.spot))!, offset = out(planet!, voyage);
    expect(spot.near).toBe(planet!.name);
    const next = await begin();
    expect(next.restore(spot)).toBe(true);
    const back = next.places.find((place) => place.name === planet!.name)!;
    expect(back.about).toBe(planet!.about);
    expect(back.radius).toBe(planet!.radius);
    expect(length(sub(out(back, next), offset)) / back.radius).toBeLessThan(1e-6);
  }, 20000);
});
