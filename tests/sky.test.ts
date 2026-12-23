import { describe, expect, it } from 'vitest';
import { displacement } from '../src/space/frames';
import { KM } from '../src/space/units';
import { dot, length, normalize, scale, type Vec3 } from '../src/space/vec3';
import { celestial } from '../src/world/directions';
import { earth, moon, solar, sun } from '../src/world/handcrafted';
import { moonAt } from '../src/world/moon';
import { ECLIPTIC_POLE } from '../src/world/solarSystem';

const degrees = (radians: number) => (radians * 180) / Math.PI;
const apart = (a: Vec3, b: Vec3) => degrees(Math.acos(Math.min(1, dot(a, b))));
/** Days from noon on 1 January 2000. */
const days = (...date: [number, number, number, number?, number?]) => (Date.UTC(...date) - Date.UTC(2000, 0, 1, 12)) / 86400000;

// The spring equinox, the summer solstice and the pole of the sky, on the charts of the year 2000.
const EQUINOX = celestial(0, 0), SOLSTICE = celestial(90, 23.4393), NORTH = celestial(0, 90);
const longitudeOf = (way: Vec3) => (degrees(Math.atan2(dot(way, SOLSTICE), dot(way, EQUINOX))) + 360) % 360;
const seen = (to: typeof sun) => normalize(displacement(earth.position, to.position));

describe('the solar system on the real sky', () => {
  it('measures longitudes from the spring equinox, northwards round the ecliptic pole', () => {
    expect(dot(ECLIPTIC_POLE, EQUINOX)).toBeCloseTo(0, 6);
    expect(apart(ECLIPTIC_POLE, NORTH)).toBeCloseTo(23.4393, 4);
    expect(apart(earth.axis!, NORTH)).toBeCloseTo(0, 4);
  });

  it('has the north leaning away from the Sun in late December', () => {
    // J. Meeus, Astronomical Algorithms, ch. 25, for 23 December 2026 0h: longitude 271.2 of date, 270.8 from the
    // equinox of 2000. The game leaves Earth on a circle, which adds 0.4.
    expect(Math.abs(longitudeOf(seen(sun)) - 270.8)).toBeLessThan(0.6);
    expect(degrees(Math.asin(dot(seen(sun), NORTH)))).toBeCloseTo(-23.4, 1);
  });

  it('puts the Moon where Meeus does in his example 47.a, 12 April 1992', () => {
    const { longitude, latitude, distance } = moonAt(days(1992, 3, 12));
    expect(Math.abs(longitude - 133.167)).toBeLessThan(0.3);
    expect(Math.abs(latitude - -3.229)).toBeLessThan(0.1);
    expect(Math.abs(distance - 368410)).toBeLessThan(1000);
  });

  it('has the Moon opposite the Sun at the full moon of 24 December 2026, 01:28 UT', () => {
    // The time is from published tables of the Moon's phases. The Sun is where Earth's circle puts it, as above.
    const then = days(2026, 11, 24, 1, 28);
    const sunLongitude = 100.46 + (360 * then) / 365.256 + 180 + (1.396971 * then) / 36525;
    const off = ((((moonAt(then).longitude - sunLongitude) % 360) + 360) % 360) - 180;
    expect(Math.abs(off)).toBeLessThan(1);
  });

  it('shows the Moon nearly full on 23 December 2026', () => {
    const { longitude, latitude, distance } = moonAt(days(2026, 11, 23));
    const offset = displacement(earth.position, moon.position);
    expect(length(offset) / KM).toBeCloseTo(distance, 0);
    expect(longitudeOf(normalize(offset))).toBeCloseTo(longitude - 0.377, 0);
    expect(degrees(Math.asin(dot(normalize(offset), ECLIPTIC_POLE)))).toBeCloseTo(latitude, 1);
    // A day before full, so about 15 degrees short of the point opposite the Sun.
    expect(apart(seen(moon), scale(seen(sun), -1))).toBeLessThan(20);
  });

  it('leans Saturn and its rings 28 degrees from the ecliptic pole', () => {
    const saturn = solar.places.find((place) => place.name === 'Saturn')!;
    expect(apart(saturn.axis!, ECLIPTIC_POLE)).toBeCloseTo(28.05, 1);
  });
});
