import { createFrame, type Frame, type Position } from '../space/frames';
import { AU, KM, LIGHT_YEAR } from '../space/units';
import { add, cross, normalize, scale, type Vec3 } from '../space/vec3';
import { galactic, sidesOf } from './directions';
import type { Body, Place } from './types';

const DEGREE = Math.PI / 180;
/** The pole of Earth's orbit, seen from the Sun. All planets are put in this plane, which is true to a few degrees. */
export const ECLIPTIC_POLE = galactic(96.38, 29.81);
const [ALONG, ACROSS] = sidesOf(ECLIPTIC_POLE);

/** Mean longitudes for this moment, from their values in the year 2000. The planets then stand still. */
const DAYS = (Date.UTC(2026, 11, 23) - Date.UTC(2000, 0, 1, 12)) / 86400000;

interface Planet {
  readonly name: string; readonly aliases?: readonly string[]; readonly km: number; readonly au: number;
  readonly longitude: number; readonly days: number; // in the year 2000, and per orbit
  readonly tilt: number; readonly kind: Body['kind']; readonly colour: Vec3; readonly about: string; readonly rings?: readonly [number, number];
}
const PLANETS: readonly Planet[] = [
  { name: 'Mercury', km: 2440, au: 0.387, longitude: 252.25, days: 87.969, tilt: 0, kind: 'rock', colour: [0.45, 0.41, 0.38], about: 'The smallest planet, and the closest to the Sun.' },
  { name: 'Venus', km: 6052, au: 0.723, longitude: 181.98, days: 224.7, tilt: 177, kind: 'gas', colour: [0.9, 0.78, 0.55], about: 'Hidden under thick clouds.' },
  { name: 'Earth', aliases: ['home'], km: 6371, au: 1, longitude: 100.46, days: 365.256, tilt: 23.4, kind: 'earth', colour: [0.05, 0.12, 0.3], about: 'Home. Its size and place are real. Its lands and clouds are imagined.' },
  { name: 'Mars', km: 3390, au: 1.524, longitude: 355.43, days: 686.98, tilt: 25.2, kind: 'rock', colour: [0.62, 0.3, 0.16], about: 'A cold desert, red with rust.' },
  { name: 'Jupiter', km: 69911, au: 5.203, longitude: 34.4, days: 4332.6, tilt: 3.1, kind: 'gas', colour: [0.78, 0.64, 0.5], about: 'The largest planet.' },
  { name: 'Saturn', km: 58232, au: 9.537, longitude: 49.94, days: 10759, tilt: 26.7, kind: 'gas', colour: [0.82, 0.72, 0.52], about: 'Its rings are mostly ice.', rings: [1.24, 2.27] },
  { name: 'Uranus', km: 25362, au: 19.19, longitude: 313.23, days: 30689, tilt: 97.8, kind: 'gas', colour: [0.55, 0.78, 0.82], about: 'It rolls around the Sun on its side.' },
  { name: 'Neptune', km: 24622, au: 30.07, longitude: 304.88, days: 60182, tilt: 28.3, kind: 'gas', colour: [0.25, 0.42, 0.85], about: 'The furthest planet, 30 times as far from the Sun as Earth.' },
];

const onOrbit = (degrees: number, distance: number): Vec3 =>
  add(scale(ALONG, distance * Math.cos(degrees * DEGREE)), scale(ACROSS, distance * Math.sin(degrees * DEGREE)));

/** Builds the Sun, its planets and the Moon around a position in the galaxy. */
export function solarSystem(at: Position): { frame: Frame; sun: Place; earth: Place; moon: Place; places: Place[] } {
  const frame = createFrame('system', AU, 1e5, at);
  const sunFrame = createFrame('local', KM, 2e7, { frame, offset: [0, 0, 0] });
  const sunAt: Position = { frame: sunFrame, offset: [0, 0, 0] };
  const sun: Place = {
    name: 'The Sun', aliases: ['Sol'], origin: 'handcrafted', position: sunAt, radius: 695700 * KM, closest: 1.3, axis: ECLIPTIC_POLE,
    arrival: { distance: 6, elevation: 0.1 }, body: { kind: 'star', colour: [1, 0.86, 0.7], seed: 1 }, about: 'Our star.',
  };
  const planets = PLANETS.map((p, i): Place => {
    const local = createFrame('local', KM, Math.max(1.5e6, p.km * 60), { frame, offset: onOrbit(p.longitude + (360 * DAYS) / p.days, p.au) });
    const lean = p.tilt * DEGREE;
    return {
      name: p.name, aliases: p.aliases, origin: 'handcrafted', position: { frame: local, offset: [0, 0, 0] }, radius: p.km * KM, closest: 1.03,
      axis: normalize(add(scale(ECLIPTIC_POLE, Math.cos(lean)), scale(ALONG, Math.sin(lean)))),
      arrival: { distance: p.rings ? 5.5 : 3.6, elevation: 0.25 }, about: p.about,
      body: { kind: p.kind, colour: p.colour, seed: 10 + i, rings: p.rings, sun: sunAt },
    };
  });
  const earth = planets[2];
  const moon: Place = {
    name: 'The Moon', aliases: ['Luna'], origin: 'handcrafted', position: { frame: earth.position.frame, offset: onOrbit(205, 384400) }, radius: 1737.4 * KM,
    closest: 1.03, axis: ECLIPTIC_POLE, arrival: { distance: 3.6, elevation: 0.2 }, about: 'Its craters here are imagined.',
    body: { kind: 'rock', colour: [0.36, 0.35, 0.34], seed: 30, sun: sunAt },
  };
  return { frame, sun, earth, moon, places: [earth, moon, sun, ...planets.filter((p) => p !== earth)] };
}

/** A frame for an imagined star, made when it becomes a destination. */
export function starFrame(at: Position): Position {
  const system = createFrame('system', AU, LIGHT_YEAR / AU / 4, at);
  return { frame: createFrame('local', KM, 2e7, { frame: system, offset: [0, 0, 0] }), offset: [0, 0, 0] };
}

/** Which way is sunward and which way is sideways at a planet, for placing cameras. */
export function daylight(offset: Vec3): { sunward: Vec3; side: Vec3 } {
  const sunward = scale(normalize(offset), -1);
  return { sunward, side: normalize(cross(ECLIPTIC_POLE, sunward)) };
}
