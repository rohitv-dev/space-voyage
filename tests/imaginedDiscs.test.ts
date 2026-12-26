import { describe, expect, it } from 'vitest';
import { findRare } from '../src/debug/rare';
import { shots, viewFromShot } from '../src/debug/shots';
import { readSpot, writeSpot } from '../src/game/spot';
import { Voyage } from '../src/game/Voyage';
import { visibleBodies } from '../src/render/bodies/visible';
import { displacement } from '../src/space/frames';
import { LIGHT_YEAR } from '../src/space/units';
import { length, scale } from '../src/space/vec3';
import { YOUNG_DISC } from '../src/world/blueprints';
import { earth, milkyWay, sun } from '../src/world/handcrafted';
import { fixedHomes, milkyWayHome } from '../src/world/home';
import { taken, YOUNG, youngRoll } from '../src/world/imaginedDiscs';
import { hasCompanion, starSeed } from '../src/world/imaginedHoles';
import { NEBULAE, nebulaIn } from '../src/world/imaginedNebulae';
import { Space } from '../src/world/space';
import type { Place } from '../src/world/types';
import { aimed, cells, lens, still } from './setup';

const start = () => new Voyage(new Space(cells, undefined, fixedHomes), viewFromShot(shots.earth), earth);
/** From where a flight to a place ends. */
const beside = (place: Place) => ({
  position: scale(place.arrival.way!, place.arrival.distance), forward: scale(place.arrival.way!, -1),
  right: [1, 0, 0] as const, up: [0, 1, 0] as const, fov: 50,
});

describe('the young stars with discs', () => {
  it.each(Object.keys(YOUNG_DISC.variants))('are stood beside by rare=%s, with no other contents, and saved', async (id) => {
    const found = findRare(id);
    if (!('star' in found)) throw new Error('not a star');
    const voyage = start(), star = voyage.standBesideImagined(found, beside);
    await voyage.settle();
    voyage.step(still, 1 / 60);
    const variant = YOUNG_DISC.variants[id as keyof typeof YOUNG_DISC.variants];
    expect(star.origin).toBe('imagined');
    expect(star.about).toBe(variant.about);
    const visit = voyage.visited.find((one) => one.place === star)!, [disc, ...planets] = visit.within!;
    expect(disc.nebula!.form).toBe('dustdisc');
    expect(disc.nebula!.numbers.flat().every(Number.isFinite)).toBe(true);
    expect(planets.map((one) => one.body!.kind)).toEqual(id === 'forming-planet' ? ['gas'] : []);
    for (const planet of planets) {
      // Inside the ring, in the disc's plane.
      const away = length(displacement(star.position, planet.position));
      expect(away).toBeLessThan(disc.nebula!.numbers[0][2] * disc.radius);
      expect(away).toBeGreaterThan(disc.nebula!.numbers[0][1] * disc.radius);
    }
    expect(hasCompanion(starSeed(found.star.id as never))).toBe(false);
    expect(length(displacement(sun.position, star.position))).toBeGreaterThanOrEqual(YOUNG.unknown * LIGHT_YEAR);
    // The disc adds no point of its own to the star's.
    expect(visibleBodies([disc], aimed(sun.position, disc.position), lens)).toHaveLength(0);

    const next = start(), spot = readSpot(writeSpot(voyage.spot))!;
    expect(spot.near).toBe(voyage.near.name);
    expect(next.restore(spot)).toBe(true);
    expect(next.places.map((one) => one.name)).toContain(disc.name);
  }, 120000);

  it('are never where an imagined nebula shows', () => {
    const [x, y, z] = scale(displacement(milkyWay.position, sun.position), 1 / (LIGHT_YEAR * NEBULAE.cell)).map(Math.floor);
    let clouds = 0;
    for (let i = x - 12; i <= x + 12; i++) for (let j = y - 2; j <= y + 2; j++) for (let k = z - 12; k <= z + 12; k++) {
      const cloud = nebulaIn([i, j, k]);
      if (!cloud) continue;
      clouds++;
      for (const off of [-NEBULAE.range, NEBULAE.range]) expect(taken([cloud.at[0] + off, cloud.at[1], cloud.at[2]])).toBe(true);
    }
    expect(clouds).toBeGreaterThan(0);
  });

  it('are never near the Sun or in the old middle', () => {
    const near = scale(displacement(milkyWay.position, sun.position), 1 / LIGHT_YEAR);
    for (const at of [near, [1, 1, 1] as const]) {
      for (let index = 0; index < 2000; index++) {
        expect(youngRoll(milkyWayHome, { id: { from: 'cells', level: 0, x: 0, y: 0, z: 0, index }, at, values: new Float32Array(8) })).toBeUndefined();
      }
    }
  });
});
