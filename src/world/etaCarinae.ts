/**
 * Eta Carinae and its Homunculus: two hollow lobes of gas and dust thrown off in the eruption of the 1840s, a ragged
 * skirt between them and two hot stars within. Measured (Smith 2006, arXiv astro-ph/0602464): the distance (2350 parsecs),
 * the lobes' shape and size (its Table 1), the thickness of their walls, the axis (41 degrees from the line of sight, the
 * nearer pole at position angle 130) and their speed, up to 650 km/s. The lobes stand still here: in years they would
 * not be seen to move. The place in the sky is SIMBAD's. By eye from Hubble's pictures: the mottling, the colours, the
 * skirt and the red debris outside. What threw the lobes off is DISPUTED. The stars' sizes are rough, and where they
 * are in their 5.5-year orbit is imagined.
 */
import { createFrame, move, type Position } from '../space/frames';
import { AU, KM, LIGHT_YEAR, PARSEC, SOLAR_RADIUS } from '../space/units';
import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { luminosityOf } from './brightness';
import { celestial } from './directions';
import { nebulaRadius, setNebula, type NebulaShape } from './nebula';
import type { Body, Place } from './types';

export const ETA = { parsecs: 2350, inclination: 41, angle: 130, polarAu: 22000 } as const;

/**
 * form 'lobes'. numbers: the lobes' radius at 8 latitudes from the equator to the pole, evenly, in sizes (Smith's Table 1
 * read off at them); then the wall's half-thickness, how much it takes of the light across it, how lumpy it is, its
 * brightness; then the skirt's radius, the light in the middle, the skirt's opacity, the debris' light.
 * tints: the near lobe, the far lobe, the dark lanes, the debris, the halo. The blue streaks round the waist are in the shader.
 */
export const HOMUNCULUS: NebulaShape = {
  form: 'lobes', size: (ETA.polarAu * AU) / LIGHT_YEAR, bound: 1.65, seed: 93308,
  numbers: [
    [0.095, 0.19, 0.285, 0.42], [0.68, 0.965, 0.997, 0.986],
    [0.03, 1.7, 0.095, 0.52],
    [0.72, 0.6, 1.6, 0.034],
  ],
  tints: [[0.98, 0.84, 0.88], [0.9, 0.42, 0.46], [0.17, 0.035, 0.035], [1, 0.16, 0.12], [0.2, 0.3, 1]],
  halo: { radius: 0.8, light: 0.035, core: 0.13, shine: 1.4 },
  // About magnitude 4.5 from home.
  far: { colour: [1, 0.72, 0.56], luminosity: luminosityOf(-7.4), reach: 16384 },
};

/** Placed from the Sun. */
export function etaCarinae(sunAt: Position) {
  // 10h 45m 03.59s, -59 41 04.3.
  const sight = celestial((10 + 45 / 60 + 3.59 / 3600) * 15, -(59 + 41 / 60 + 4.3 / 3600));
  const pole = celestial(0, 90), north = normalize(sub(pole, scale(sight, dot(pole, sight)))), east = cross(north, sight);
  const tilt = (ETA.inclination * Math.PI) / 180, round = (ETA.angle * Math.PI) / 180;
  const aside: Vec3 = add(scale(north, Math.cos(round)), scale(east, Math.sin(round)));
  // Towards the nearer pole.
  const axis = add(scale(sight, -Math.cos(tilt)), scale(aside, Math.sin(tilt)));
  const system = createFrame('system', AU, 1e6, move(sunAt, scale(sight, ETA.parsecs * PARSEC)));
  const near = createFrame('local', KM, 1e12, { frame: system, offset: [0, 0, 0] });
  const position: Position = { frame: near, offset: [0, 0, 0] };
  const nebula = setNebula(HOMUNCULUS, axis), radius = nebulaRadius(HOMUNCULUS);

  const cloud: Place = {
    name: 'Eta Carinae', aliases: ['Homunculus', 'Homunculus Nebula', 'Eta Car', 'HD 93308'], origin: 'handcrafted', position, radius,
    closest: 0, axis, nebula, hd: 93308,
    // From the Sun's side, as in the pictures.
    arrival: { distance: 5, elevation: Math.PI / 2 - tilt, way: scale(sight, -1) },
    about: 'Two lobes of gas and dust thrown off by a giant pair of stars in the 1840s, still flying apart. Shape, size and tilt are'
      + ' measured; the mottling and colours are drawn by us, and what caused the eruption is disputed.',
  };
  // Side by side across the line from the Sun, 20 times as far apart as the Earth is from the Sun.
  const apart = normalize(cross(axis, sight));
  const star = (name: string, about: string, solarRadii: number, off: number, body: Body): Place => ({
    name, origin: 'handcrafted', position: { frame: near, offset: scale(apart, (off * AU) / KM) }, radius: solarRadii * SOLAR_RADIUS,
    closest: 1.3, arrival: { distance: 6, elevation: 0.1 }, axis, body, about,
    speaksWithin: 100 * AU, listedWithin: 0, picksWithin: 2000 * AU,
  });
  // Their points are seen only close by: from further off the glow in the middle of the cloud stands for them.
  const primary = star('Eta Carinae A', 'The larger star, about 100 times the Sun\'s mass. Its size is rough and its surface imagined.',
    120, -6, { kind: 'star', colour: [0.66, 0.77, 1], seed: 9330, glow: { luminosity: luminosityOf(-6), reach: 0.03 } });
  const second = star('Eta Carinae B', 'The hotter, smaller companion. It has not been seen directly: its size is a guess.',
    20, 14, { kind: 'star', colour: [0.52, 0.68, 1], seed: 9331, glow: { luminosity: luminosityOf(-4), reach: 0.03 } });
  return { cloud, primary, second, places: [cloud, primary, second] };
}
