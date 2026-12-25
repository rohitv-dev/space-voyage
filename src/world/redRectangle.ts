/**
 * The Red Rectangle (HD 44179): a dying star and its companion inside a thick dark ring of dust, which lets their light
 * and gas out along its axis in two cones. Seen from the side, as we do, the cones make an X, and shells in them its
 * rungs. Measured: its place in the sky and distance (710 parsecs, older work had 330), the ring seen nearly edge-on (85
 * degrees) and the cones' opening, wider further out (Thomas et al., arXiv 1212.5735), and the stars' period of about
 * 320 days (arXiv astro-ph/0206189). The axis at position angle 13 is read off Hubble's picture heic0408a. By eye from
 * that picture: the rungs, the colours and how far it shows. Why it has rungs is DISPUTED. The dust ring is drawn far
 * larger than its dense part, so that it can be seen; which end leans to us, and the stars' surfaces, are imagined.
 */
import { createFrame, move, type Position } from '../space/frames';
import { AU, KM, PARSEC, SOLAR_RADIUS } from '../space/units';
import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { luminosityOf } from './brightness';
import { celestial } from './directions';
import { nebulaRadius, setNebula, type NebulaShape } from './nebula';
import type { Body, Place } from './types';

export const RECTANGLE = { parsecs: 710, inclination: 85, angle: 13 } as const;

/**
 * form 'bicone', lengths in sizes. numbers: the tangent of the cones' half angle near the ring and further out, how far
 * out that change takes, the rungs' strength; then the wall's half-thickness, how it grows with the distance, how close
 * the rungs stand, the wall's brightness; then the dust ring's inner and outer radius, half-thickness and how much it
 * takes of the light across it; then the light above and below the ring, how far from it, and its size.
 * tints: the middle, the walls near it, far out, the dust, the halo.
 */
export const RED_RECTANGLE: NebulaShape = {
  form: 'bicone', size: 0.2, bound: 1.6, seed: 44179,
  numbers: [
    [0.54, 0.75, 0.35, 3.3],
    [0.012, 0.016, 10, 1.7],
    [0.012, 0.13, 0.018, 4],
    [0.6, 0.042, 0.055, 0],
  ],
  tints: [[1, 0.8, 0.82], [1, 0.4, 0.17], [0.6, 0.11, 0.045], [0.12, 0.04, 0.025], [0.75, 0.45, 0.6]],
  halo: { radius: 0.16, light: 0.16, core: 0.1, shine: 0 },
  // About magnitude 9 from home.
  far: { colour: [1, 0.82, 0.68], luminosity: luminosityOf(-0.3), reach: 2048 },
};

/** Placed from the Sun. */
export function redRectangle(sunAt: Position) {
  // 06h 19m 58.22s, -10 38 14.7.
  const sight = celestial((6 + 19 / 60 + 58.22 / 3600) * 15, -(10 + 38 / 60 + 14.7 / 3600));
  const pole = celestial(0, 90), north = normalize(sub(pole, scale(sight, dot(pole, sight)))), east = cross(north, sight);
  const tilt = (RECTANGLE.inclination * Math.PI) / 180, round = (RECTANGLE.angle * Math.PI) / 180;
  const aside: Vec3 = add(scale(north, Math.cos(round)), scale(east, Math.sin(round)));
  const axis = add(scale(sight, -Math.cos(tilt)), scale(aside, Math.sin(tilt)));
  const system = createFrame('system', AU, 1e6, move(sunAt, scale(sight, RECTANGLE.parsecs * PARSEC)));
  const near = createFrame('local', KM, 1e12, { frame: system, offset: [0, 0, 0] });
  const position: Position = { frame: near, offset: [0, 0, 0] };
  const nebula = setNebula(RED_RECTANGLE, axis), radius = nebulaRadius(RED_RECTANGLE);

  const cloud: Place = {
    name: 'Red Rectangle', aliases: ['HD 44179', 'Red Rectangle Nebula'], origin: 'handcrafted', position, radius, closest: 0, axis, nebula,
    hip: 30089,
    // From the Sun's side, where it is an X.
    arrival: { distance: 5, elevation: Math.PI / 2 - tilt, way: scale(sight, -1) },
    about: 'Gas and dust from a dying star, squeezed by a dark ring into two cones. Place, tilt and opening are measured; why it has'
      + ' rungs is disputed. The colours are drawn by us, and the dust ring larger than it is.',
  };
  const apart = normalize(cross(axis, sight));
  const star = (name: string, about: string, solarRadii: number, off: number, body: Body): Place => ({
    name, origin: 'handcrafted', position: { frame: near, offset: scale(apart, (off * AU) / KM) }, radius: solarRadii * SOLAR_RADIUS,
    closest: 1.3, arrival: { distance: 6, elevation: 0.1 }, axis, body, about, speaksWithin: 20 * AU, listedWithin: 0, picksWithin: 200 * AU,
  });
  // Seen only from within the dust ring, which hides them from outside.
  const primary = star('HD 44179', 'The dying star at the middle of the Red Rectangle. Its size is rough and its surface imagined.',
    40, -0.25, { kind: 'star', colour: [0.86, 0.9, 1], seed: 44179, glow: { luminosity: luminosityOf(-4), reach: 0.0006 } });
  const second = star('HD 44179 companion', 'The unseen companion, which circles the dying star in about 320 days. Its look is imagined.',
    1.5, 0.75, { kind: 'star', colour: [1, 0.86, 0.66], seed: 4417, glow: { luminosity: luminosityOf(4), reach: 0.0006 } });
  return { cloud, primary, second, places: [cloud, primary, second] };
}
