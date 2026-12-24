/** The planets against an independent calculation: astronomy-engine, which follows VSOP87, not JPL's mean ovals. */
import { Body, HelioVector, MakeTime, RotateVector, Rotation_EQJ_ECL } from 'astronomy-engine';
import { describe, expect, it } from 'vitest';
import { planetAt } from '../src/world/solarSystem';

const ARCSECOND = Math.PI / 648000;
const AU_KM = 149597870.7;
/** What astronomy-engine itself may be off by, as it states: about an arcminute. */
const REFERENCE = 60;

/**
 * JPL's stated errors of the elements used, for 1800 to 2050: longitude and latitude in arcseconds, distance in
 * thousands of km. https://ssd.jpl.nasa.gov/planets/approx_pos.html. JPL's Earth is Earth and Moon together.
 */
const PLANETS = [
  ['Mercury', Body.Mercury, 15, 1, 1], ['Venus', Body.Venus, 20, 1, 4], ['Earth', Body.EMB, 20, 8, 6], ['Mars', Body.Mars, 40, 2, 25],
  ['Jupiter', Body.Jupiter, 400, 10, 600], ['Saturn', Body.Saturn, 600, 25, 1500], ['Uranus', Body.Uranus, 50, 2, 1000],
  ['Neptune', Body.Neptune, 10, 1, 200],
] as const;

const DATES = ['1900-01-01', '1925-07-02', '1950-03-15', '1975-09-30', '2000-01-01', '2012-06-06', '2026-12-23', '2038-04-10', '2050-01-01'];

const spherical = ([x, y, z]: readonly number[]) => {
  const distance = Math.hypot(x, y, z);
  return { longitude: Math.atan2(y, x), latitude: Math.asin(z / distance), distance };
};

describe('the planets', () => {
  it.each(PLANETS)('puts %s where astronomy-engine does, from 1900 to 2050', (name, body, longitude, latitude, distance) => {
    const toEcliptic = Rotation_EQJ_ECL(); // from the equator of 2000 to the orbit of 2000, as the game measures
    const off: string[] = [];
    for (const date of DATES) {
      const time = MakeTime(new Date(`${date}T12:00:00Z`));
      const { x, y, z } = RotateVector(toEcliptic, HelioVector(body, time));
      const real = spherical([x, y, z]), ours = spherical(planetAt(name, time.tt));
      const turn = ours.longitude - real.longitude;
      const found = {
        longitude: Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) / ARCSECOND,
        latitude: Math.abs(ours.latitude - real.latitude) / ARCSECOND,
        km: Math.abs(ours.distance - real.distance) * AU_KM,
      };
      const allowed = {
        longitude: longitude + REFERENCE,
        latitude: latitude + REFERENCE,
        km: distance * 1000 + real.distance * AU_KM * REFERENCE * ARCSECOND,
      };
      for (const key of ['longitude', 'latitude', 'km'] as const) {
        if (found[key] > allowed[key]) off.push(`${date} ${key}: ${found[key].toFixed(0)}, allowed ${allowed[key].toFixed(0)}`);
      }
    }
    expect(off).toEqual([]);
  });
});
