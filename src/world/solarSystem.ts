import { orbitPosition, type Orbit } from '../physics/kepler';
import { FASTER } from './clock';
import { ORBITS, RADII, type Orbiting } from './orbiting';
import { createFrame, displacement, type Frame, type Position } from '../space/frames';
import { AU, DEGREE, KM, LIGHT_YEAR } from '../space/units';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { SUN } from './brightness';
import { KEELER } from './saturnRings';
import { axesAbout, celestial } from './directions';
import { moonAt } from './moon';
import type { Body, Place, Storm } from './types';
import type { StarLook } from './starLook';

/** How far Earth's equator leans from its orbit, in degrees, in the year 2000. */
const OBLIQUITY = 23.4393;
/** The pole of Earth's orbit, seen from the Sun. The other orbits lean a few degrees from it. */
export const ECLIPTIC_POLE = celestial(270, 90 - OBLIQUITY);
/** Ecliptic longitudes start at the spring equinox of the year 2000, and grow anticlockwise seen from the north. */
const ALONG = celestial(0, 0), ACROSS = cross(ECLIPTIC_POLE, ALONG);

/** Days from noon on 1 January 2000 to the moment at time 0 of the clock. */
const DAYS = (Date.UTC(2026, 11, 23) - Date.UTC(2000, 0, 1, 12)) / 86400000;
/** Days at a time of the clock. */
const daysAt = (time: number): number => DAYS + (time * FASTER) / 86400;
/**
 * A planet takes along a camera within this many seconds of its way round the Sun, at full pace: far enough that, once
 * let go, it slides aside only slowly.
 */
const SECONDS = 300;

interface Planet {
  readonly name: string; readonly aliases?: readonly string[]; readonly km: number;
  readonly orbit: Orbit;
  /** Hours for one turn against the stars, negative when backwards seen from its north pole. */
  readonly day: number;
  /** Right ascension and declination of its north pole, in degrees: IAU, for the year 2000. */
  readonly pole: readonly [number, number]; readonly kind: Body['kind']; readonly colour: Vec3; readonly about: string; readonly rings?: readonly [number, number]; readonly ownRings?: true;
  readonly storm?: Storm;
  /** Radians above its equator where a flight to it ends, if not as for the others. */
  readonly elevation?: number;
}
/** Orbits from JPL, https://ssd.jpl.nasa.gov/planets/approx_pos.html, table 1, for 1800 to 2050. Earth's is that of Earth and Moon together. */
const PLANETS: readonly Planet[] = [
  { name: 'Mercury', km: 2440, pole: [281.01, 61.41], day: 1407.6, kind: 'rock', colour: [0.45, 0.41, 0.38], about: 'The smallest planet, and the closest to the Sun.',
    orbit: { at: [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593], rate: [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081] } },
  { name: 'Venus', km: 6052, pole: [272.76, 67.16], day: -5832.6, kind: 'gas', colour: [0.9, 0.78, 0.55], about: 'Hidden under thick clouds.',
    orbit: { at: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255], rate: [0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418] } },
  { name: 'Earth', aliases: ['home'], km: 6371, pole: [0, 90], day: 23.9345, kind: 'earth', colour: [0.05, 0.12, 0.3], about: 'Home. Its size and place are real. Its lands and clouds are imagined.',
    orbit: { at: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0], rate: [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0] } },
  { name: 'Mars', km: 3390, pole: [317.68, 52.89], day: 24.6229, kind: 'rock', colour: [0.62, 0.3, 0.16], about: 'A cold desert, red with rust.',
    orbit: { at: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891], rate: [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343] } },
  { name: 'Jupiter', km: 69911, pole: [268.06, 64.5], day: 9.925, kind: 'gas', colour: [0.78, 0.64, 0.5], about: 'The largest planet. Its Great Red Spot is a storm wider than Earth. The other clouds are imagined.',
    // Seen from nearly level with its equator, so that the south shows well. Simon et al. 2024, Planetary Science Journal
    // 5, 223: 13,600 by 9,900 km. Winds of about 100 m/s take about 4 days round it. Its longitude here is chosen so that
    // a flight from the start of the game finds it coming into view.
    elevation: 0.08, storm: { latitude: -22.6, longitude: 180, size: [6800 / 69911, 4950 / 69911], colour: [0.6, 0.16, 0.055], turn: 4 * 86400 },
    orbit: { at: [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909], rate: [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106] } },
  { name: 'Saturn', km: 58232, pole: [40.59, 83.54], day: 10.656, kind: 'gas', colour: [0.82, 0.72, 0.52], about: 'Its rings are mostly ice.', rings: [1.24, 2.27], ownRings: true,
    orbit: { at: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448], rate: [-0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794] } },
  { name: 'Uranus', km: 25362, pole: [257.31, -15.18], day: -17.24, kind: 'gas', colour: [0.55, 0.78, 0.82], about: 'It rolls around the Sun on its side.',
    orbit: { at: [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503], rate: [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589] } },
  { name: 'Neptune', km: 24622, pole: [299.4, 42.95], day: 16.11, kind: 'gas', colour: [0.25, 0.42, 0.85], about: 'The furthest planet, 30 times as far from the Sun as Earth.',
    orbit: { at: [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574], rate: [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664] } },
];

/** From ecliptic x, y and z to the axes of the game. */
const fromEcliptic = ([x, y, z]: Vec3): Vec3 => add(add(scale(ALONG, x), scale(ACROSS, y)), scale(ECLIPTIC_POLE, z));

/** Where a planet is from the Sun, in au along ecliptic x, y and z of 2000. days: since noon on 1 January 2000. */
export function planetAt(name: string, days: number): Vec3 {
  return orbitPosition(PLANETS.find((planet) => planet.name === name)!.orbit, days);
}

/** A point at an ecliptic longitude and latitude, in degrees, and a distance. */
function onOrbit(longitude: number, distance: number, latitude = 0): Vec3 {
  const flat = distance * Math.cos(latitude * DEGREE);
  return fromEcliptic([flat * Math.cos(longitude * DEGREE), flat * Math.sin(longitude * DEGREE), distance * Math.sin(latitude * DEGREE)]);
}

/** From Earth to the Moon, in km. */
function moonOffset(days: number): Vec3 {
  const { longitude, latitude, distance } = moonAt(days);
  // Its longitude is from the equinox of the date, which has moved since 2000 by about 1.4 degrees a century.
  return onOrbit(longitude - (1.396971 * days) / 36525, distance, latitude);
}

/** The Sun as cameras that look at it see it: granules of 1000 km, a few spot groups, turning in 25 to 34 days. */
const SUN_LOOK: StarLook = {
  seed: 7, temperature: 5772, granule: 1000 / 695700, spots: 0.75, prominences: 5, height: 0.2, activity: 1, turn: [25, 34],
  // Gold with an orange-red rim, as it is known from pictures, rather than the near white of its temperature.
  colours: {
    pale: [1, 0.81, 0.62], deep: [1, 0.14, 0.018], rim: [0.11, 0.045, 0.02], gas: [1, 0.08, 0.075], corona: [1, 0.92, 0.8],
    loop: [1, 0.85, 0.5], flare: [1, 0.75, 0.35], under: [0.85, 0.56, 0.33],
  },
};

/** Builds the Sun, its planets and the Moon around a position in the galaxy. */
export function solarSystem(at: Position): { frame: Frame; sun: Place; earth: Place; moon: Place; saturn: Place; daphnis: Place; places: Place[] } {
  const frame = createFrame('system', AU, 1e5, at);
  const sunFrame = createFrame('local', KM, 2e7, { frame, offset: [0, 0, 0] });
  const sunAt: Position = { frame: sunFrame, offset: [0, 0, 0] };
  const sun: Place = {
    name: 'The Sun', aliases: ['Sol'], origin: 'handcrafted', position: sunAt, radius: 695700 * KM, closest: 1.3, axis: ECLIPTIC_POLE,
    arrival: { distance: 6, elevation: 0.1 }, about: 'Our star.', faster: FASTER,
    body: { kind: 'star', colour: [1, 0.86, 0.7], seed: 1, glow: { luminosity: SUN, reach: 64 }, look: SUN_LOOK },
  };
  const planets = PLANETS.map((p, i): Place => {
    // The frame's origin is what moves.
    const at = [...fromEcliptic(orbitPosition(p.orbit, DAYS))] as [number, number, number];
    const local = createFrame('local', KM, Math.max(1.5e6, p.km * 60), { frame, offset: at });
    // Round the Sun: its size in metres, and radians a second of the game, from the mean longitude's change in a century.
    const size = p.orbit.at[0] * AU, rate = (p.orbit.rate[3] * DEGREE * FASTER) / (36525 * 86400);
    const within = Math.max(RADII * p.km * KM, SECONDS * rate * size);
    const orbit: Orbiting = {
      at, frame: local, path: (time) => fromEcliptic(orbitPosition(p.orbit, daysAt(time))),
      within, leaveWithin: within, goalWithin: ORBITS * size,
    };
    return {
      name: p.name, aliases: p.aliases, origin: 'handcrafted', position: { frame: local, offset: [0, 0, 0] }, radius: p.km * KM, closest: 1.03,
      axis: celestial(...p.pole), orbit, faster: FASTER,
      arrival: { distance: p.rings ? 5.5 : 3.6, elevation: p.elevation ?? 0.25 }, about: p.about,
      body: { kind: p.kind, colour: p.colour, seed: 10 + i, rings: p.rings, ownRings: p.ownRings, storm: p.storm, sun: sunAt, day: p.day * 3600 },
    };
  });
  const earth = planets[2];
  const moonRadius = 1737.4 * KM;
  const moonOrbit: Orbiting = {
    at: [...moonOffset(DAYS)] as [number, number, number], path: (time) => moonOffset(daysAt(time)),
    within: RADII * moonRadius, leaveWithin: RADII * moonRadius, goalWithin: earth.orbit!.goalWithin,
  };
  const moon: Place = {
    name: 'The Moon', aliases: ['Luna'], origin: 'handcrafted', position: { frame: earth.position.frame, offset: moonOrbit.at }, radius: moonRadius,
    orbit: moonOrbit, faster: FASTER, closest: 1.03, axis: ECLIPTIC_POLE, arrival: { distance: 3.6, elevation: 0.2 }, about: 'Its craters here are imagined.',
    // Once a month, so that it keeps one face to Earth.
    body: { kind: 'rock', colour: [0.36, 0.35, 0.34], seed: 30, sun: sunAt, day: 655.72 * 3600 },
  };
  const saturn = planets.find((p) => p.name === 'Saturn')!;
  const others = planets.filter((p) => p !== earth), after = others.indexOf(saturn) + 1;
  const inGap = daphnis(saturn, sunAt);
  others.splice(after, 0, inGap);
  const jupiter = planets.find((p) => p.name === 'Jupiter')!;
  others.splice(others.indexOf(jupiter) + 1, 0, io(jupiter, sunAt));
  return { frame, sun, earth, moon, saturn, daphnis: inGap, places: [earth, moon, sun, ...others] };
}

/**
 * Io's way round Jupiter: a circle in the plane of Jupiter's equator (its true one leans 0.04 degrees from it). km and
 * days for one turn: https://en.wikipedia.org/wiki/Io_(moon). degrees: along the orbit at time 0, from where Jupiter's
 * equator crosses Earth's northwards, by astronomy-engine's JupiterMoons.
 */
export const IO = { km: 421800, days: 1.769137786, degrees: 55.55, radius: 1821.6 } as const;

/** The volcanic moon. It keeps one face to Jupiter. */
function io(jupiter: Place, sunAt: Position): Place {
  const pole = jupiter.axis!, node = normalize(cross(celestial(0, 90), pole)), ahead = cross(pole, node);
  const offset = (days: number): Vec3 => {
    const angle = IO.degrees * DEGREE + (2 * Math.PI * days) / IO.days;
    return add(scale(node, IO.km * Math.cos(angle)), scale(ahead, IO.km * Math.sin(angle)));
  };
  const radius = IO.radius * KM;
  const orbit: Orbiting = {
    at: [...offset(0)] as [number, number, number], path: (time) => offset((time * FASTER) / 86400),
    within: RADII * radius, leaveWithin: RADII * radius, goalWithin: jupiter.orbit!.goalWithin,
  };
  // The longitude in its own axes that faces Jupiter at the start; it turns once an orbit, so that it stays so.
  const [x, , z] = axesAbout(pole), toward = scale(offset(0), -1);
  return {
    name: 'Io', origin: 'handcrafted', position: { frame: jupiter.position.frame, offset: orbit.at }, orbit, faster: FASTER,
    radius, closest: 1.03, axis: pole, arrival: { distance: 3.6, elevation: 0.15 },
    about: 'The most volcanic world we know. Its named volcanoes are about where they are; the rest of its face is imagined.',
    body: {
      kind: 'io', colour: [0.6, 0.47, 0.17], seed: 501, sun: sunAt, day: IO.days * 86400,
      meridian: Math.atan2(-dot(toward, z), dot(toward, x)),
    },
  };
}

/** Where the Sun stands from Daphnis on its way round: this far from straight out past it, towards where it is going. */
const SUN_ASIDE = 40;
/** Where a flight to Daphnis ends, in km: a little behind it, out past its gap, high enough to see the shadows lie on the far side. */
const BESIDE = { behind: 8, out: 70, up: 26 };
/** And what it looks at from there, in km from the moon: inwards past it, so that all of Saturn stands behind. */
const SEEN = { out: 12.9, onward: 10.5, up: 21.8 };

/**
 * The moon in Saturn's Keeler gap. It stays where it is from Saturn, where the low Sun throws the shadows of its waves
 * across the rings: near them time runs at its real speed, so one would not see it go round. It is still a moving place,
 * with a path that does not change, since Saturn takes it along.
 */
function daphnis(saturn: Place, sunAt: Position): Place {
  const pole = saturn.axis!, sunward = normalize(displacement(saturn.position, sunAt));
  const level = normalize(sub(sunward, scale(pole, dot(sunward, pole))));
  const turn = -SUN_ASIDE * DEGREE;
  const out = add(scale(level, Math.cos(turn)), scale(cross(pole, level), Math.sin(turn))), ahead = cross(pole, out);
  // Its north is the sunlit side, so that it is reached from there.
  const up = scale(pole, Math.sign(dot(sunward, pole)));
  const way = add(add(scale(ahead, -BESIDE.behind), scale(out, BESIDE.out)), scale(up, BESIDE.up));
  const radius = 4.1 * KM, distance = (length(way) * KM) / radius;
  const stays = scale(out, KEELER.middle);
  const orbit: Orbiting = {
    at: [...stays] as [number, number, number], path: () => stays,
    // Leaving it, Saturn's reach holds, as the two move alike.
    within: RADII * radius, leaveWithin: saturn.orbit!.leaveWithin, goalWithin: saturn.orbit!.goalWithin,
  };
  return {
    name: 'Daphnis', aliases: ['Keeler gap'], origin: 'handcrafted',
    position: { frame: saturn.position.frame, offset: orbit.at }, orbit, faster: FASTER,
    radius, closest: 1.3, axis: up, moonlet: { sun: sunAt, within: 20000 * KM },
    arrival: { distance, elevation: Math.asin(BESIDE.up / length(way)), way: normalize(way), aim: scale(add(add(scale(out, SEEN.out), scale(ahead, SEEN.onward)), scale(up, SEEN.up)), KM) },
    about: 'A moon 8 km across, in Saturn\u2019s rings. Lit as at the equinox of August 2009.',
  };
}

/** A frame for an imagined star, made when it becomes a destination. */
export function starFrame(at: Position): Position {
  const system = createFrame('system', AU, LIGHT_YEAR / AU / 4, at);
  return { frame: createFrame('local', KM, 2e7, { frame: system, offset: [0, 0, 0] }), offset: [0, 0, 0] };
}
