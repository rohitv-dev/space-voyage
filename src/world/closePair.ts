/**
 * ZTF J1539+5027: two white dwarfs that eclipse each other every 415 s (Burdge et al. 2019, Nature 571, 528,
 * arXiv 1907.11291, Table 1). Both go round their common middle. The period shrinks by 2.4e-11 s each second, which is
 * left out. Which way the orbit is turned on the sky, where the stars start and their surfaces are imagined.
 */
import { move, type Position } from '../space/frames';
import { KM, PARSEC, SOLAR_RADIUS } from '../space/units';
import { add, cross, dot, normalize, scale, type Vec3 } from '../space/vec3';
import { luminosityOf } from './brightness';
import { celestial, skyNorth } from './directions';
import { ORBITS, orbitTo, type Orbiting } from './orbiting';
import type { Body, Place } from './types';
import { systemFrames } from './universe';

/** Seconds, degrees between the orbit and the sky, parsecs from the Sun. */
export const ZTF = { period: 414.7915, inclination: 84.15, parsecs: 2340, separation: 0.11218 * SOLAR_RADIUS } as const;
/** Degrees above the orbit that a flight to the pair ends. */
const ARRIVES = 27;
/** In Suns. */
const HOT = { mass: 0.61, radius: 0.01562 }, COOL = { mass: 0.21, radius: 0.0314 };

/** Placed from the Sun. The pair stands at the middle that both stars go round, and only they move. */
export function closePair(sunAt: Position) {
  // 15h 39m 32.16s, +50 27 38.8, from the name.
  const sight = celestial(234.884, 50.4608);
  const north = skyNorth(sight);
  const tilt = (ZTF.inclination * Math.PI) / 180;
  const normal = add(scale(sight, -Math.cos(tilt)), scale(north, Math.sin(tilt)));
  // At time 0 the two are side by side, seen from the Sun.
  const p = normalize(cross(normal, sight)), q = cross(normal, p);
  const { near } = systemFrames(move(sunAt, scale(sight, ZTF.parsecs * PARSEC)));
  const position: Position = { frame: near, offset: [0, 0, 0] };
  // By real seconds: by a pair of stars the clock runs at full pace, where one of its seconds is shown as one.
  const rate = (2 * Math.PI) / ZTF.period;

  const star = (name: string, about: string, solarRadii: number, share: number, arrival: number, within: number, body: Body): Place => {
    const off = (share * ZTF.separation) / KM, radius = solarRadii * SOLAR_RADIUS;
    const path = (time: number): Vec3 => add(scale(p, off * Math.cos(rate * time)), scale(q, off * Math.sin(rate * time)));
    const orbit: Orbiting = {
      at: [0, 0, 0], path,
      // Only close by: they are a few radii apart, and the camera by the pair must not be taken along.
      within: within * radius, goalWithin: ORBITS * ZTF.separation, leaveWithin: 1.8 * radius,
      // Nor the camera that stands at the middle.
      clear: { of: position, within: 0.15 * ZTF.separation },
    };
    orbitTo(orbit, 0);
    return {
      name, origin: 'handcrafted', position: { frame: near, offset: orbit.at }, radius, closest: 1.3, axis: normal, orbit, body, about,
      arrival: { distance: arrival, elevation: 1 },
      // Further off, the pair is what is meant.
      speaksWithin: 2 * ZTF.separation, listedWithin: 0,
      // Picked from further, where a flight to the pair ends.
      picksWithin: 6 * ZTF.separation,
    };
  };
  const total = HOT.mass + COOL.mass;
  // Visual magnitudes worked out from size and heat: about 9 and 12.
  const hot = star('ZTF J1539+5027, hot star', 'The smaller, hotter white dwarf: 48,900 degrees. Its surface is imagined.',
    HOT.radius, -COOL.mass / total, 3.5, 4, {
      kind: 'star', colour: [0.36, 0.55, 1], seed: 1539, dwarf: { shine: 0.24 }, glow: { luminosity: luminosityOf(9.2), reach: 8 },
    });
  const cool = star('ZTF J1539+5027, cool star', 'The larger white dwarf, heated on the side that faces its partner. Its surface is imagined.',
    COOL.radius, HOT.mass / total, 3, 3.4, {
      kind: 'star', colour: [0.72, 0.6, 1], seed: 5027, sun: hot.position, glow: { luminosity: luminosityOf(12), reach: 8 },
      dwarf: { shine: 0.06, heated: 0.14, stretch: 0.06 },
    });

  // Where a flight ends: round as the Sun is seen, but higher above the orbit, so that its waves are seen as spirals.
  const toSun = scale(sight, -1), above = (ARRIVES * Math.PI) / 180;
  const level = normalize(add(toSun, scale(normal, -dot(toSun, normal))));
  const way = add(scale(level, Math.cos(above)), scale(normal, Math.sin(above)));
  const pair: Place = {
    name: 'ZTF J1539+5027', aliases: ['ZTF J1539', 'white dwarfs', 'double white dwarf'], origin: 'handcrafted', position,
    radius: ZTF.separation, closest: 0, axis: normal, faster: 1, pair: [hot, cool],
    arrival: { distance: 4, elevation: above, way },
    about: 'Two white dwarfs, about 78,000 km apart, that circle each other every 415 seconds.'
      + ' Sizes, heat, orbit and distance are measured; the surfaces are imagined.',
  };
  return { pair, hot, cool, places: [pair, hot, cool] };
}
