/**
 * WASP-12b: a giant planet so close to its star that it is pulled into an egg shape, and gas streams from it. Measured
 * (NASA Exoplanet Archive): the period of 1.0914 days, 0.0234 au from the star, the planet 1.965 Jupiters across, the
 * star 1.69 Suns across at 6265 K, 427 parsecs from the Sun, the orbit seen at 81.8 degrees. The place in the sky is
 * from general knowledge and Wikipedia. FROM MODELS, AND DISPUTED: that the lost gas makes a ring round the star (Debrecht
 * et al., arXiv 1805.00596). No one has seen the stream or the ring. IMAGINED: their shape and glow, how far the planet is
 * drawn out (a fifth here), its face, and where it is on its orbit. The clock runs 600 times faster than really, a year
 * in under three minutes, and at true speed close by the planet.
 */
import { createFrame, move, type Position } from '../space/frames';
import { AU, KM, LIGHT_YEAR, PARSEC, SOLAR_RADIUS } from '../space/units';
import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { luminosityOf } from './brightness';
import { celestial } from './directions';
import { nebulaRadius, setNebula, type NebulaShape } from './nebula';
import { ORBITS, orbitTo, type Orbiting } from './orbiting';
import type { Place } from './types';

export const WASP = { parsecs: 427, au: 0.0234, days: 1.0914189, inclination: 81.8, jupiters: 1.965, suns: 1.69, faster: 600 } as const;
const JUPITER = 7.1492e7;
/** The planet's radius and the star's, in orbit radii. */
const PLANET = (WASP.jupiters * JUPITER) / (WASP.au * AU), STAR = (WASP.suns * SOLAR_RADIUS) / (WASP.au * AU);
const STRETCH = 0.2;

/**
 * form 'stream', lengths in orbit radii, the planet at x = 1. numbers: the planet's radius, where the stream starts, the
 * ring's radius and half-width; then how far round the stream comes in, its half-width at the start and the end, its
 * light; then the ring's light and half-thickness, the size of the air round the planet and its light.
 * tints: the stream, the ring's inner and outer side, the air, the halo.
 */
export const WASP_STREAM: NebulaShape = {
  form: 'stream', size: (WASP.au * AU) / LIGHT_YEAR, bound: 1.25, seed: 12,
  numbers: [
    [PLANET, 1 - PLANET * (1 + STRETCH), 0.63, 0.12],
    [1.9, 0.022, 0.05, 0.6],
    [0.32, 0.022, 0.07, 0.09],
    [STAR, 0, 0, 0],
  ],
  tints: [[1, 0.55, 0.18], [1, 0.6, 0.22], [0.85, 0.24, 0.07], [1, 0.42, 0.16], [1, 0.7, 0.4]],
  halo: { radius: 0.7, light: 0.004, core: 0.05, shine: 0 },
  // About magnitude 11.7 from home.
  far: { colour: [1, 0.93, 0.82], luminosity: luminosityOf(3.4), reach: 16 },
};

/** Placed from the Sun. The star stands, and the planet goes round it. */
export function wasp12(sunAt: Position) {
  // 06h 30m 32.80s, +29 40 20.3.
  const sight = celestial((6 + 30 / 60 + 32.8 / 3600) * 15, 29 + 40 / 60 + 20.3 / 3600);
  const pole = celestial(0, 90), north = normalize(sub(pole, scale(sight, dot(pole, sight))));
  const tilt = (WASP.inclination * Math.PI) / 180;
  const normal = add(scale(sight, -Math.cos(tilt)), scale(north, Math.sin(tilt)));
  const p = normalize(cross(normal, sight)), q = cross(normal, p);
  const system = createFrame('system', AU, 1e6, move(sunAt, scale(sight, WASP.parsecs * PARSEC)));
  const near = createFrame('local', KM, 1e12, { frame: system, offset: [0, 0, 0] });
  const position: Position = { frame: near, offset: [0, 0, 0] };

  const radius = WASP.jupiters * JUPITER, round = WASP.au * AU;
  const rate = (2 * Math.PI * WASP.faster) / (WASP.days * 86400);
  const path = (time: number): Vec3 => add(scale(p, WASP.au * Math.cos(rate * time + 0.6)), scale(q, WASP.au * Math.sin(rate * time + 0.6)));
  const orbit: Orbiting = {
    at: [0, 0, 0], path,
    // Only close by: the camera by the star must not be taken round with it.
    within: 8 * radius, goalWithin: ORBITS * round, leaveWithin: 4 * radius,
    clear: { of: position, within: 0.6 * round },
  };
  orbitTo(orbit, 0);
  const planetAt: Position = { frame: system, offset: orbit.at };

  const axis = normal;
  // A little above the plane, so that the ring shows.
  const above = normalize(add(scale(sight, -1), scale(normal, 0.45)));
  const cloud: Place = {
    name: 'WASP-12', origin: 'handcrafted', position, radius: nebulaRadius(WASP_STREAM), closest: 0, axis,
    nebula: { ...setNebula(WASP_STREAM, axis), turnsTo: planetAt },
    arrival: { distance: 3.6, elevation: Math.asin(dot(above, normal)), way: above },
    about: 'A star and a giant planet that circles it in 26 hours, losing gas. The orbit and sizes are measured; the stream and ring come'
      + ' from models and their look is imagined. Time runs 600 times fast here.',
  };
  const star: Place = {
    name: 'WASP-12 A', origin: 'handcrafted', position, radius: WASP.suns * SOLAR_RADIUS, closest: 1.3, axis,
    arrival: { distance: 6, elevation: 0.2 }, speaksWithin: 0.2 * AU, listedWithin: 0, picksWithin: 3 * AU,
    about: 'A star a little larger and hotter than the Sun. Its size and heat are measured, its surface imagined.',
    body: { kind: 'star', colour: [1, 0.9, 0.7], face: 0.3, seed: 1200, glow: { luminosity: luminosityOf(3.4), reach: 0.03 } },
  };
  const planet: Place = {
    name: 'WASP-12b', aliases: ['egg-shaped planet', 'WASP 12b'], origin: 'handcrafted', position: planetAt, orbit, faster: WASP.faster,
    radius, closest: 1.4, axis, arrival: { distance: 7, elevation: 0.35 }, picksWithin: 3 * AU,
    about: 'A giant planet pulled into an egg by its star, which it circles in 26 hours. Size and orbit are measured; its shape is'
      + ' worked out and its face imagined.',
    body: { kind: 'gas', colour: [0.26, 0.08, 0.055], seed: 1201, sun: position, dwarf: { shine: 0.006, heated: 0.13, stretch: STRETCH, hot: [1, 0.3, 0.06], bands: 0.2 } },
  };
  return { cloud, star, planet, places: [cloud, star, planet] };
}
