/**
 * Apep: two Wolf-Rayet stars whose winds meet and make dust each time they pass close, about every 190 years, wrapped in
 * four shells of it, with a third star, a supergiant, that has cut a great hole through them. Measured: its place in the
 * sky, four shells from the last 700 years, the period, and the third star's cut (NASA's account of Webb's picture; Han et
 * al., arXiv 2507.14498: the shock's half angle 63 degrees, the orbit's tilt 24 degrees, the stars' orbit of 67 au).
 * DISPUTED: the distance, 2400 parsecs as taken here or 4600, at which every size is 1.9 times larger. By eye from that
 * picture and its diagram: the shells' radii, the way the hole faces, the middle's pinwheel, the wisps around, and the colours, which are of infrared light. The
 * orbit's way on the sky, the shells' ripples and the stars' places and surfaces are imagined.
 */
import { createFrame, move, type Position } from '../space/frames';
import { AU, KM, PARSEC, SOLAR_RADIUS } from '../space/units';
import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { luminosityOf } from './brightness';
import { celestial } from './directions';
import { nebulaRadius, setNebula, type NebulaShape } from './nebula';
import type { Body, Place } from './types';

export const APEP = { parsecs: 2400, inclination: 24, angle: 100, hole: { angle: 348, fromSight: 55 } } as const;

/**
 * form 'shells', lengths in light-years. numbers: the radii of the four shells; how much each grows once round the axis,
 * as a share of its radius; the way of the hole in the nebula's axes (filled in below) and the cosine of its half angle;
 * then the sine of the latitude where the shells end, the core's glow, and where the spiral starts.
 * tints: the shells from the first out; the halo is the second's.
 */
export const APEP_SHELLS: NebulaShape = {
  form: 'shells', size: 1, bound: 2.3, seed: 7016,
  numbers: [
    [0.25, 0.9, 1.33, 1.75],
    [0.8, 0.24, 0.2, 0.18],
    [0, 0, 1, Math.cos((46 * Math.PI) / 180)],
    [0.86, 0.25, 0, 0],
  ],
  tints: [[1, 0.9, 0.7], [1, 0.47, 0.12], [0.65, 0.15, 0.05], [0.42, 0.08, 0.045], [1, 0.6, 0.3]],
  halo: { radius: 0.9, light: 0.055, core: 0.05, shine: 0.8 },
  // Unseen by eye from home, behind its dust: a chosen faint point.
  far: { colour: [1, 0.7, 0.45], luminosity: luminosityOf(-5), reach: 4096 },
};

/** Placed from the Sun. */
export function apep(sunAt: Position) {
  // 16h 00m 50.5s, -51 42 45.
  const sight = celestial((16 + 50.5 / 3600) * 15, -(51 + 42 / 60 + 45 / 3600));
  const pole = celestial(0, 90), north = normalize(sub(pole, scale(sight, dot(pole, sight)))), east = cross(north, sight);
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  /** A direction so far from the way to us, leaning to this position angle. */
  const from = (angle: number, position: number): Vec3 => add(
    scale(sight, -Math.cos(radians(angle))),
    scale(add(scale(north, Math.cos(radians(position))), scale(east, Math.sin(radians(position)))), Math.sin(radians(angle))),
  );
  const axis = from(APEP.inclination, APEP.angle), cut = from(APEP.hole.fromSight, APEP.hole.angle);
  const [x, y, z] = setNebula(APEP_SHELLS, axis).axes;
  const [radii, grow, way, rest] = APEP_SHELLS.numbers;
  const nebula = setNebula({ ...APEP_SHELLS, numbers: [radii, grow, [dot(cut, x), dot(cut, y), dot(cut, z), way[3]], rest] }, axis);

  const system = createFrame('system', AU, 1e6, move(sunAt, scale(sight, APEP.parsecs * PARSEC)));
  const near = createFrame('local', KM, 1e12, { frame: system, offset: [0, 0, 0] });
  const position: Position = { frame: near, offset: [0, 0, 0] };
  const cloud: Place = {
    name: 'Apep', aliases: ['WR 70-16', '2XMM J160050.7-514245', 'pinwheel'], origin: 'handcrafted', position,
    radius: nebulaRadius(APEP_SHELLS), closest: 0, axis, nebula,
    // From the Sun's side, as in Webb's picture.
    arrival: { distance: 5.5, elevation: Math.PI / 2 - radians(APEP.inclination), way: scale(sight, -1) },
    about: 'Four shells of dust thrown off by two dying giant stars, cut open by a third. The shells are measured; the distance is'
      + ' disputed (8,000 or 15,000 light-years), and the colours and ripples are drawn by us.',
  };
  const apart = normalize(cross(axis, sight));
  const star = (name: string, about: string, solarRadii: number, at: Vec3, body: Body): Place => ({
    name, origin: 'handcrafted', position: { frame: near, offset: scale(at, AU / KM) }, radius: solarRadii * SOLAR_RADIUS,
    closest: 1.3, arrival: { distance: 6, elevation: 0.1 }, axis, body, about, speaksWithin: 100 * AU, listedWithin: 0, picksWithin: 2000 * AU,
  });
  const glow = (magnitude: number) => ({ luminosity: luminosityOf(magnitude), reach: 0.05 });
  const first = star('Apep A', 'One of two Wolf-Rayet stars of 10 to 20 Suns. Its size is rough and its surface imagined.',
    6, scale(apart, -20), { kind: 'star', colour: [0.6, 0.72, 1], seed: 7017, glow: glow(-6) });
  const second = star('Apep B', 'The other Wolf-Rayet star. Where the two winds meet, the dust forms. Its size is rough and its surface imagined.',
    5, scale(apart, 20), { kind: 'star', colour: [0.66, 0.76, 1], seed: 7018, glow: glow(-5.5) });
  // 0.7 seconds of arc north of the pair, which is 1700 au across the sky.
  const third = star('Apep companion', 'A supergiant of 40 to 50 Suns, whose wind cuts the hole in the shells. Its size is rough and its surface imagined.',
    25, scale(north, 1700), { kind: 'star', colour: [0.72, 0.82, 1], seed: 7019, glow: glow(-6.5) });
  return { cloud, first, second, third, places: [cloud, first, second, third] };
}
