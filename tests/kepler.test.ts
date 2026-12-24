import { describe, expect, it } from 'vitest';
import { orbitPosition, solveKepler, type Orbit } from '../src/physics/kepler';
import { dot, length, normalize, scale, sub, type Vec3 } from '../src/space/vec3';
import { planetAt } from '../src/world/solarSystem';

const degrees = (radians: number) => (radians * 180) / Math.PI;
const apart = (a: Vec3, b: Vec3) => degrees(Math.acos(Math.min(1, dot(normalize(a), normalize(b)))));
/** Days from noon on 1 January 2000. */
const days = (...date: [number, number, number, number?, number?]) => (Date.UTC(...date) - Date.UTC(2000, 0, 1, 12)) / 86400000;
/** The way to a planet and to the Sun, from Earth. */
const seen = (name: string, when: number) => sub(planetAt(name, when), planetAt('Earth', when));
const sunSeen = (when: number) => scale(planetAt('Earth', when), -1);

describe("Kepler's equation", () => {
  it('is solved for round and for very thin ovals', () => {
    for (const e of [0, 0.0167, 0.2056, 0.9, 0.99, 0.999]) {
      for (let mean = -Math.PI; mean <= Math.PI; mean += Math.PI / 180) {
        const E = solveKepler(mean, e);
        expect(E - e * Math.sin(E), `${e} ${mean}`).toBeCloseTo(mean, 9);
      }
      expect(solveKepler(1e-4, e) - e * Math.sin(solveKepler(1e-4, e))).toBeCloseTo(1e-4, 12);
    }
  });

  it('gives an orbit that closes, between its perihelion and aphelion', () => {
    // No change with time, except that the mean longitude goes once round in 1000 days.
    const orbit: Orbit = { at: [2, 0.6, 20, 40, 75, 30], rate: [0, 0, 0, 360 * 36.525, 0, 0] };
    const distances = Array.from({ length: 2000 }, (_, i) => length(orbitPosition(orbit, i / 2)));
    expect(Math.min(...distances)).toBeCloseTo(2 * 0.4, 4);
    expect(Math.max(...distances)).toBeCloseTo(2 * 1.6, 4);
    for (const when of [0, 123, 777]) {
      expect(length(sub(orbitPosition(orbit, when + 1000), orbitPosition(orbit, when)))).toBeLessThan(1e-9);
    }
    // Perihelion, when the mean longitude is that of perihelion, lies 45 degrees past the node in the tilted plane.
    const near = orbitPosition(orbit, (35 / 360) * 1000);
    expect(length(near)).toBeCloseTo(0.8, 9);
    expect(degrees(Math.asin(near[2] / 0.8))).toBeCloseTo(degrees(Math.asin(Math.SQRT1_2 * Math.sin((20 * Math.PI) / 180))), 9);
  });
});

// Each of these is known from almanacs, not worked out by this code.
describe('the planets on known dates', () => {
  it('has Earth nearest the Sun in early January and furthest in early July', () => {
    expect(length(planetAt('Earth', days(2026, 0, 3)))).toBeCloseTo(0.983, 3);
    expect(length(planetAt('Earth', days(2026, 6, 5)))).toBeCloseTo(1.017, 3);
  });

  it('has Jupiter and Saturn 0.1 degrees apart on 21 December 2020', () => {
    const when = days(2020, 11, 21, 18);
    expect(apart(seen('Jupiter', when), seen('Saturn', when))).toBeLessThan(0.3);
  });

  it('has Venus cross the Sun on 6 June 2012', () => {
    const when = days(2012, 5, 6, 1, 30);
    expect(apart(seen('Venus', when), sunSeen(when))).toBeLessThan(0.4);
  });

  it('has Mars opposite the Sun on 16 January 2025', () => {
    const when = days(2025, 0, 16, 3);
    // Opposition is in longitude along the ecliptic. That winter Mars stood about 4 degrees north of it.
    const mars = seen('Mars', when), sun = sunSeen(when);
    expect(apart([mars[0], mars[1], 0], [sun[0], sun[1], 0])).toBeGreaterThan(178);
    expect(degrees(Math.asin(mars[2] / length(mars)))).toBeCloseTo(4, 0);
  });
});
