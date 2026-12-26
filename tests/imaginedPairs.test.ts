import { describe, expect, it } from 'vitest';
import { findRare } from '../src/debug/rare';
import { shots, viewFromShot } from '../src/debug/shots';
import { readSpot, writeSpot } from '../src/game/spot';
import { Voyage } from '../src/game/Voyage';
import { displacement } from '../src/space/frames';
import { dot, length, scale } from '../src/space/vec3';
import { PAIRED_STARS } from '../src/world/blueprints';
import { earth } from '../src/world/handcrafted';
import { fixedHomes, milkyWayHome } from '../src/world/home';
import { youngRoll } from '../src/world/imaginedDiscs';
import { hasCompanion, starSeed } from '../src/world/imaginedHoles';
import { PAIRED, pairRoll } from '../src/world/imaginedPairs';
import { nebulaAxes } from '../src/world/nebula';
import { orbitTo } from '../src/world/orbiting';
import { Space } from '../src/world/space';
import type { Place } from '../src/world/types';
import { cells, still } from './setup';

const start = () => new Voyage(new Space(cells, undefined, fixedHomes), viewFromShot(shots.earth), earth);
/** From where a flight to a place ends. */
const beside = (place: Place) => ({
  position: scale(place.arrival.way!, place.arrival.distance), forward: scale(place.arrival.way!, -1),
  right: [1, 0, 0] as const, up: [0, 1, 0] as const, fov: 50,
});

describe('the close pairs of stars', () => {
  it.each(Object.keys(PAIRED_STARS.variants))('are stood beside by rare=%s, with no other contents, and saved', async (id) => {
    const found = findRare(id);
    if (!('star' in found)) throw new Error('not a star');
    expect(pairRoll(milkyWayHome, found.star)?.id).toBe(id);
    expect(hasCompanion(starSeed(found.star.id as never))).toBe(false);
    expect(youngRoll(milkyWayHome, found.star)).toBeUndefined();

    const voyage = start(), star = voyage.standBesideImagined(found, beside);
    await voyage.settle();
    voyage.step(still, 1 / 60);
    expect(star.origin).toBe('imagined');
    expect(star.about).toBe(PAIRED_STARS.variants[id as keyof typeof PAIRED_STARS.variants].about);
    const [partner, gas, ...rest] = voyage.visited.find((one) => one.place === star)!.within!;
    expect(rest).toHaveLength(0);
    expect(partner.body!.kind).toBe('star');
    expect(star.body!.dwarf!.tip).toBeGreaterThan(1);

    const apart = () => length(displacement(star.position, partner.position));
    // A flight to the partner ends where it is taken along, clear of the star wherever round it the partner is.
    const { within, clear } = partner.orbit!, { distance, elevation } = partner.arrival;
    expect(distance * partner.radius).toBeLessThan(within);
    expect(within).toBeLessThan((id === 'contact-pair' ? 2 : 1) * apart());
    // A large partner is watched from further off than the two stand apart, so the star keeps more room clear instead.
    if (id === 'contact-pair') expect(clear!.within).toBeGreaterThan(apart());
    // The nearest it can come to the star: with the partner's orbit turned away from the camera.
    const out = distance * partner.radius;
    expect(Math.hypot(apart() - out * Math.cos(elevation), out * Math.sin(elevation))).toBeGreaterThan(clear!.within);
    expect(distance).toBeGreaterThan(partner.closest);
    const at = apart(), reach = star.radius * star.body!.dwarf!.tip!;
    expect(star.arrival.distance * star.radius).toBeCloseTo(PAIRED.distance * at, -3);
    if (id === 'contact-pair') {
      expect(gas).toBeUndefined();
      // Their tips overlap, and neither middle is inside the other.
      expect(reach + partner.radius * partner.body!.dwarf!.tip!).toBeGreaterThan(at);
      expect(at).toBeGreaterThan(Math.max(star.radius, partner.radius));
    } else {
      expect(reach + partner.radius).toBeLessThan(at);
      const { numbers: [[, from, to]] } = gas.nebula!;
      // The stream leaves the tip and ends between it and the partner.
      expect(from * gas.radius).toBeCloseTo(at - reach, -8);
      expect(to).toBeLessThan(from);
      expect(to * gas.radius).toBeGreaterThan(partner.radius);
      expect(gas.nebula!.numbers.flat().every(Number.isFinite)).toBe(true);
      // Gas and partner go round together, the gas's x axis always towards the star.
      orbitTo(partner.orbit!, 40);
      const [x] = nebulaAxes(gas.nebula!, gas.position);
      expect(length(displacement(gas.position, partner.position))).toBe(0);
      expect(dot(x, displacement(gas.position, star.position)) / apart()).toBeCloseTo(1, 6);
    }
    expect(apart()).toBeCloseTo(at, -3);

    const next = start(), spot = readSpot(writeSpot(voyage.spot))!;
    expect(next.restore(spot)).toBe(true);
    expect(next.places.map((one) => one.name)).toContain(partner.name);
  }, 120000);
});
