import { describe, expect, it } from 'vitest';
import { move } from '../src/space/frames';
import { AU, LIGHT_YEAR, SOLAR_RADIUS } from '../src/space/units';
import { displacement } from '../src/space/frames';
import { dot, length, scale } from '../src/space/vec3';
import { mapOf, planetType, poleOf, shortName, systemHere, systemsOf } from '../src/systemmap/model';
import { handcrafted, sun, sunPosition, trappist1 } from '../src/world/handcrafted';
import { imaginedPlanets } from '../src/world/planets';
import { starFrame } from '../src/world/solarSystem';
import type { Place } from '../src/world/types';

const systems = systemsOf(handcrafted.places());
const of = (star: string) => systems.find((one) => one.star.name === star)!;
const names = (star: string) => of(star).planets.map((planet) => planet.name);

describe('the system map', () => {
  it('finds the planets of each star, without moons', () => {
    expect(systems.map((one) => one.star.name).sort()).toEqual(['PDS 70 A', 'TRAPPIST-1', 'The Sun', 'WASP-12 A']);
    expect(names('The Sun')).toEqual(['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune']);
    expect(names('TRAPPIST-1')).toEqual([...'bcdefgh'].map((letter) => `TRAPPIST-1 ${letter}`));
    expect(names('WASP-12 A')).toEqual(['WASP-12b']);
    expect(names('PDS 70 A')).toEqual(['PDS 70 b', 'PDS 70 c']);
  });

  it('leaves out imagined moons', () => {
    const at = starFrame(move(sunPosition, [100 * LIGHT_YEAR, 0, 0]));
    const star: Place = {
      name: 'Star X', origin: 'imagined', position: at, radius: SOLAR_RADIUS, closest: 1.3, arrival: { distance: 6, elevation: 0.1 },
      body: { kind: 'star', colour: [1, 1, 1], seed: 1 },
    };
    let seed = 0, made: Place[] = [];
    while (!made.some((one) => one.name.endsWith(' I'))) made = imaginedPlanets(++seed, star.name, at, star.radius, 0.3);
    const [system] = systemsOf([star, ...made]);
    expect(system.planets.map((one) => one.name)).toEqual(made.map((one) => one.name).filter((name) => !/ I+$/.test(name)));
    expect(shortName(system, system.planets[0])).toBe('b');
  });

  it('is offered near a star, and kept a little longer than that', () => {
    const at = (lightYears: number) => move(sun.position, [lightYears * LIGHT_YEAR, 0, 0]);
    expect(systemHere(systems, at(0.001))?.star).toBe(sun);
    expect(systemHere(systems, at(0.025))).toBeUndefined();
    expect(systemHere(systems, at(0.025), 'The Sun')?.star).toBe(sun);
    expect(systemHere(systems, at(0.04), 'The Sun')).toBeUndefined();
    expect(systemHere(systems, trappist1.star.position, 'The Sun')?.star).toBe(trappist1.star);
  });

  it('looks down on the orbits, also where we see them edge-on', () => {
    for (const system of systems) {
      for (const planet of system.planets) {
        const to = displacement(system.star.position, planet.position);
        expect(Math.abs(dot(to, poleOf(system))) / length(to)).toBeLessThan(0.15);
      }
    }
  });

  it('squeezes the radii in order, and tells when the ship is beyond the edge', () => {
    const { planets, ship } = mapOf(of('The Sun'), sun.position);
    const radii = planets.map((one) => one.radius);
    expect(radii).toEqual([...radii].sort((a, b) => a - b));
    expect(radii[0]).toBeGreaterThan(0.15);
    expect(radii[radii.length - 1]).toBeCloseTo(1);
    for (const { x, y, radius } of planets) expect(Math.hypot(x, y)).toBeCloseTo(radius);
    expect(ship).toMatchObject({ x: 0, y: 0, outside: false });
    const far = mapOf(of('The Sun'), move(sun.position, scale([1, 0, 0], 500 * AU))).ship;
    expect(far.outside).toBe(true);
    expect(Math.hypot(far.x, far.y)).toBeCloseTo(1.12);
  });

  it('names the kinds in plain words', () => {
    const types = (star: string) => of(star).planets.map(planetType);
    expect(types('The Sun')).toEqual(['Rocky planet', 'Rocky planet under thick cloud', 'Ocean world', 'Rocky planet',
      'Gas giant', 'Gas giant', 'Ice giant', 'Ice giant']);
    expect(types('TRAPPIST-1').slice(2, 5)).toEqual(['Desert world', 'Rocky world with a sea', 'Ice world']);
  });
});
