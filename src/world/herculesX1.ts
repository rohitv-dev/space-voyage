/**
 * Hercules X-1: the neutron star's companion HZ Herculis and the disc it feeds. The star goes round and the neutron star
 * stands still, as with the small black holes. Orbit: period arXiv 2603.20768; separation (6.6e11 cm), mass, inclination
 * and star arXiv 1406.6138, inclination 85.1 from MDPI Universe 11, 381, which also has the disc's tilt.
 */
import type { Position } from '../space/frames';
import { KM, SOLAR_RADIUS } from '../space/units';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { PACE } from './blackHoles';
import { luminosityOf } from './brightness';
import { FASTER } from './clock';
import { celestial } from './directions';
import { ORBITS, orbitTo, RADII, type Orbiting } from './orbiting';
import { SMALL_DISC_LOOK } from './smallHoles';
import type { Fed, Place } from './types';

/** Days, metres, degrees between the orbit and the sky, radii of the Sun. */
export const HER = { days: 1.700167499, separation: 6.6e9, inclination: 85.1, companion: 3.9, tip: 1.45 } as const;
/** The gas that falls from the star's tip: how far it swings, in radians, behind the star's way. Imagined. */
const BEND = 1;
/**
 * The disc's swing: 35 days really, and as shown so many real seconds (chosen), since close by the clock runs at true
 * speed, at which it would stand still to the eye. It leans 20 degrees to the orbit and goes round against it (taken).
 */
export const SWING = { days: 35, shown: 600, lean: 20 } as const;
/** Position angle of the orbit's pole on the sky, in degrees: chosen. */
export const LEANS = 30;

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** position: the neutron star's. sight: the unit vector from the Sun to it. */
export function herculesX1(position: Position, sight: Vec3): { readonly companion: Place; readonly fed: Fed; readonly way: Vec3 } {
  const pole = celestial(0, 90), north = normalize(sub(pole, scale(sight, dot(pole, sight)))), east = cross(north, sight);
  const lean = add(scale(north, Math.cos(radians(LEANS))), scale(east, Math.sin(radians(LEANS))));
  const tilt = radians(HER.inclination);
  const normal = add(scale(sight, -Math.cos(tilt)), scale(lean, Math.sin(tilt)));
  // At time 0 the two are side by side, seen from the Sun.
  const p = normalize(cross(normal, sight)), q = cross(normal, p);
  const size = HER.separation / KM, rate = (2 * Math.PI * FASTER) / (HER.days * 86400), radius = HER.companion * SOLAR_RADIUS;
  // Where a flight ends: a little above the orbit, with the star aside behind. Written anew as the star moves.
  const way: [number, number, number] = [0, 0, 0];
  const path = (time: number): Vec3 => {
    const angle = rate * time;
    const s = add(scale(p, Math.cos(angle)), scale(q, Math.sin(angle)));
    // On the side that the stream swings to, so that it is seen to cross over from the star.
    const behind = add(scale(s, Math.cos(0.72)), scale(cross(normal, s), -Math.sin(0.72)));
    [way[0], way[1], way[2]] = add(scale(behind, -Math.cos(0.35)), scale(normal, Math.sin(0.35)));
    return scale(s, size);
  };
  const orbit: Orbiting = {
    at: [0, 0, 0], path,
    // As beside a small hole (smallHoles.ts): the camera by the neutron star is not taken along.
    within: RADII * radius, goalWithin: ORBITS * HER.separation, leaveWithin: RADII * radius,
    clear: { of: position, within: HER.separation / 4 },
  };
  orbitTo(orbit, 0);
  const companion: Place = {
    name: 'HZ Herculis', aliases: ['HZ Her'], origin: 'handcrafted', position: { frame: position.frame, offset: orbit.at },
    radius, closest: 1.6, arrival: { distance: 6, elevation: 0.1 }, axis: normal, orbit, faster: FASTER,
    about: 'The star that feeds Hercules X-1: about 2.2 Suns, drawn out towards it and hotter on the side that faces it.'
      + ' Its orbit is measured. Its gas falls from its tip onto the disc; that stream and its surface are imagined.',
    body: {
      kind: 'star', colour: [0.78, 0.85, 1], seed: 1697, sun: position,
      dwarf: { shine: 0.06, heated: 0.11, tip: HER.tip },
      // Its brightness from afar is from general knowledge.
      glow: { luminosity: luminosityOf(0), reach: 256 },
    },
  };

  const side = normalize(cross(normal, sight)), on = cross(normal, side);
  const axes = (seconds: number): [Vec3, Vec3, Vec3] => {
    const round = -2 * Math.PI * ((seconds / SWING.shown) % 1), slant = radians(SWING.lean);
    const aside = add(scale(side, Math.cos(round)), scale(on, Math.sin(round)));
    const up = add(scale(normal, Math.cos(slant)), scale(aside, Math.sin(slant)));
    const x = normalize(cross(up, side));
    return [x, up, cross(x, up)];
  };
  // Far smaller than the real disc, and its inner edge far nearer: chosen, so that disc and ball are seen together.
  const fed: Fed = {
    disc: {
      solarMasses: 1.5, discInner: 8, discOuter: 26, discThickness: 0.03, temperature: 0.85, brightness: 0.6,
      dopplerStrength: 2, timeScale: (PACE.times * 1.5) / PACE.mass, galaxyLook: SMALL_DISC_LOOK,
    },
    axes,
  };
  return { companion, fed, way };
}

/**
 * The path of the falling gas, from the neutron star, in the unit of its arguments: from the star's tip to the disc at
 * radius end. It starts straight at the neutron star and swings behind the star's way round it, as the orbit's turning
 * would have it (the Coriolis force), and comes down into the disc's plane. Its points are evenly spread in the
 * logarithm of the distance. toStar: to the star's middle. normal: the orbit's pole. up: the disc's. tip: from the
 * star's middle.
 */
export function streamPath(toStar: Vec3, normal: Vec3, up: Vec3, tip: number, end: number, points: number): { at: Vec3; width: number }[] {
  const s = normalize(toStar), ahead = normalize(cross(normal, s)), start = length(toStar) - tip;
  return Array.from({ length: points }, (_, i) => {
    const u = i / (points - 1), r = start * (end / start) ** u;
    const angle = (BEND * (1 - Math.exp(-4 * u))) / (1 - Math.exp(-4));
    const flat = add(scale(s, Math.cos(angle)), scale(ahead, -Math.sin(angle)));
    const way = normalize(sub(flat, scale(up, dot(flat, up) * u ** 4)));
    return { at: scale(way, r), width: r * (0.022 + 0.05 * Math.exp(-12 * u)) + 0.08 * end };
  });
}
