/**
 * OJ 287: a quasar that flares about every 12 years. Measured: its place in the sky, its redshift (0.306) and a jet that
 * points nearly at us. The pair of black holes is a MODEL, AND DISPUTED: the numbers are those of Dey et al. 2018
 * (arXiv 1905.02689): 18.35 billion and 150 million Suns, eccentricity 0.657, 12.06 years seen from home, turning by 38.6
 * degrees each orbit, at its nearest about 9 horizon radii. Komossa et al. 2023 (arXiv 2302.11646) put the main hole near
 * 100 million Suns. Imagined: all that is seen close by. Which way the orbit lies and where it starts are chosen.
 */
import { solveKepler } from '../physics/kepler';
import { horizonRadiusMetres, INNERMOST_STABLE_ORBIT } from '../physics/orbits';
import { createFrame } from '../space/frames';
import { smooth } from '../space/smooth';
import { AU, KM, LIGHT_YEAR } from '../space/units';
import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { PACE } from './blackHoles';
import { celestial, sidesOf } from './directions';
import { ORBITS_MOVE } from './orbiting';
import type { Jet } from './quasar';
import type { Place } from './types';
import { sunInUniverse, universe } from './universe';

/** Megaparsecs now (comoving), from the redshift. */
const DISTANCE = 1230;
// 08h 54m 48.9s, +20 06 31.
const sight = celestial((8 + 54 / 60 + 48.9 / 3600) * 15, 20 + 6 / 60 + 31 / 3600);
/** The way of the jet and the pole of the disc: a few degrees from straight at us. The number is chosen. */
const FROM_SIGHT = (5 * Math.PI) / 180;
const pole = celestial(0, 90);
const north = normalize(sub(pole, scale(sight, dot(pole, sight))));
const axis = add(scale(sight, -Math.cos(FROM_SIGHT)), scale(north, Math.sin(FROM_SIGHT)));
const side = sidesOf(axis)[0];
/** The hole's own directions: y the pole of its disc. */
export const ojAxes: readonly [Vec3, Vec3, Vec3] = [side, axis, cross(side, axis)];

const frame = createFrame('quasar', LIGHT_YEAR, 4e5, { frame: universe, offset: add(sunInUniverse, scale(sight, DISTANCE)) });
const system = createFrame('system', AU, 1e6, { frame, offset: [0, 0, 0] });
const nearHole = createFrame('local', KM, 1e12, { frame: system, offset: [0, 0, 0] });

const SOLAR_MASSES = 1.8348e10;
/** How many times faster than really the second hole goes round: an orbit then takes a little over 6 minutes. */
const FASTER = 1e6;

/** The second hole's orbit. Lengths are in horizon radii of the first, angles in radians, years as seen from home. */
export const OJ = {
  solarMasses: 1.5e8, years: 12.06, round: 0.657, nearest: 9, advance: (38.6 * Math.PI) / 180,
  /** Between the orbit and the disc: nearly upright. */
  tilt: (80 * Math.PI) / 180,
  /** Where the nearest point stands from the line in the disc's plane, and how far round the orbit it is, at time 0. */
  periapsis: 1, start: 2.2,
} as const;

export const oj287 = {
  name: 'OJ 287', aliases: ['OJ287', 'PKS 0851+202', 'blazar', 'two black holes'], origin: 'handcrafted',
  position: { frame: nearHole, offset: [0, 0, 0] }, radius: horizonRadiusMetres(SOLAR_MASSES), closest: 1.6, axis,
  faster: FASTER,
  arrival: { distance: 75, elevation: 0.3 },
  about: 'A quasar 3.5 billion years of light away. One explanation of what we see, and a disputed one: a hole of 18 billion'
    + ' Suns, and a second of 150 million that punches through its disc. The close view is imagined, the small hole drawn large.',
  blackHole: {
    solarMasses: SOLAR_MASSES,
    // Both chosen for the look, as in NASA's picture of it (PIA23687): the colours go by the inner radius, so one a third
    // past the innermost orbit spreads the bright gas further out, and the wide rim fills the view as a flight ends.
    discInner: (4 / 3) * INNERMOST_STABLE_ORBIT, discOuter: 75, discThickness: 0.03,
    temperature: 0.5, brightness: 1, dopplerStrength: 2, timeScale: (PACE.times * SOLAR_MASSES) / PACE.mass,
    galaxyLook: { tint: [1, 1, 1], wash: 0, glare: 1, glareTint: [1, 1, 1] },
  },
} as const satisfies Place;

export const ojJet: Jet = { axes: ojAxes, length: 100000, opening: 0.006, speed: 0.9, strength: 0.1, seed: 287, back: 0.3 };

/** Radians of the orbit's mean motion in each second of the clock. */
const RATE = (2 * Math.PI * FASTER) / (OJ.years * 365.25 * 86400);
const LONG = OJ.nearest / (1 - OJ.round);
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** At a mean anomaly: how far from the first hole, and the angle in the orbit from the line in the disc's plane. */
function orbitAt(mean: number): { r: number; u: number } {
  const { round: e } = OJ, E = solveKepler(wrap(mean), e);
  const nu = Math.atan2(Math.sqrt(1 - e * e) * Math.sin(E), Math.cos(E) - e);
  // Counted on without ever turning back to 0. The nearest point moves evenly, where really it moves most when near.
  const u = OJ.periapsis + (mean * OJ.advance) / (2 * Math.PI) + mean + wrap(nu - mean);
  return { r: LONG * (1 - e * Math.cos(E)), u };
}

/** Along the hole's axes, in its horizon radii. The disc is where y is 0, at u a whole number of half turns. */
function point(r: number, u: number): Vec3 {
  const out = r * Math.sin(u);
  return [r * Math.cos(u), out * Math.sin(OJ.tilt), out * Math.cos(OJ.tilt)];
}

const meanAt = (clock: number) => OJ.start + RATE * (ORBITS_MOVE ? clock : 0);

/** Where the second hole is at a time of the clock. */
export function secondAt(clock: number): Vec3 {
  const { r, u } = orbitAt(meanAt(clock));
  return point(r, u);
}

/** The last time it went through the disc, or so many times before that: seconds of the clock since, and where. */
export function lastCrossing(clock: number, earlier = 0): { age: number; at: Vec3 } {
  const mean = meanAt(clock), target = (Math.floor(orbitAt(mean).u / Math.PI) - earlier) * Math.PI;
  // The angle only grows, and by more than half a turn in one orbit.
  let low = mean - 2 * Math.PI * (earlier + 1), high = mean;
  for (let i = 0; i < 40; i++) {
    const middle = 0.5 * (low + high);
    if (orbitAt(middle).u < target) low = middle; else high = middle;
  }
  const { r, u } = orbitAt(high);
  const [x, , z] = point(r, u);
  // In the disc exactly: punch.wgsl.ts goes by which side of it a thing is, and rounding would pick one.
  return { age: (mean - high) / RATE, at: [x, 0, z] };
}

/** Seconds for a splash to brighten, and by which it is gone. */
export const SPLASH = { rise: 2.5, over: 25 } as const;

/** 0..1, how bright a splash is so many seconds after the crossing: it brightens and fades gently, once. */
export const splashLight = (age: number): number => (age <= 0 || age >= SPLASH.over ? 0
  : smooth(0, SPLASH.rise, age) * Math.exp(-Math.max(0, age - SPLASH.rise) / 7) * (1 - smooth(0.7 * SPLASH.over, SPLASH.over, age)));

/**
 * The white fire left where it last went through, imagined after the same picture: it burns until the next crossing.
 * How bright, 0..1, so many seconds after its own crossing: it comes up with the splash and settles to a little over half.
 */
export const flareLight = (age: number): number => smooth(0, SPLASH.rise, age) * (0.55 + 0.45 * Math.exp(-Math.max(0, age) / 20));

/** Seconds in which the fire before fades once there is a new one. */
const HANDOVER = 8;

/** The newest fire and the one before it: where each is, and how bright. */
export function flares(clock: number): { at: Vec3; light: number }[] {
  const last = lastCrossing(clock), before = lastCrossing(clock, 1);
  return [
    { at: last.at, light: flareLight(last.age) },
    { at: before.at, light: flareLight(before.age - last.age) * (1 - smooth(0, HANDOVER, last.age)) },
  ];
}
