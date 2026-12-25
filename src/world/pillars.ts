/**
 * The Pillars of Creation: towers of cold gas and dust in the Eagle Nebula, worn away by the light of hot young stars.
 * Measured: the Eagle's distance, 5,700 light-years (others give 6,500 to 7,000, which is DISPUTED), the longest pillar's
 * length of about 4 light-years, and that they stand apart in depth, the longest behind with its tip towards us (ESO,
 * eso1518). Their shapes are read by eye off Hubble's picture heic1501a, and the colours follow it, which are of chosen
 * wavelengths. The place in the sky is the centre of that picture (esahubble.org/images/heic1501a). North is 35 degrees anticlockwise from up in that
 * picture (https://www.astropix.org/image/esahubble/heic1501a). IMAGINED: how deep
 * each stands, their far sides, the glow behind and the young stars.
 */
import { createFrame, move, type Position } from '../space/frames';
import { AU, KM, LIGHT_YEAR } from '../space/units';
import { add, cross, dot, normalize, scale, sub } from '../space/vec3';
import { luminosityOf } from './brightness';
import { celestial } from './directions';
import { nebulaRadius, setNebula, type NebulaShape } from './nebula';
import type { Place } from './types';

export const PILLARS = { lightYears: 5700, longest: 4 } as const;

/**
 * form 'towers', lengths in sizes of the longest pillar. numbers: how much the wisps take of the light, the light of the
 * rims, of the haze above them and of the glow behind.
 * tints: rust, the lit dust, the rims, the haze and the glow behind, the soft halo.
 */
export const TOWERS: NebulaShape = {
  form: 'towers', size: PILLARS.longest, bound: 1.75, seed: 6611,
  numbers: [[7, 16, 10, 4], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
  tints: [[0.13, 0.04, 0.018], [0.34, 0.16, 0.06], [1.1, 0.82, 0.32], [0.045, 0.17, 0.2], [0.1, 0.3, 0.4]],
  halo: { radius: 1, light: 0.008, core: 0.1, shine: 0 },
  // Too faint to see by eye from home: a chosen point.
  far: { colour: [0.9, 0.62, 0.45], luminosity: luminosityOf(-5), reach: 2048 },
};

/** Placed from the Sun. */
export function pillars(sunAt: Position) {
  // 18h 18m 52.7s, -13 50 22.
  const sight = celestial((18 + 18 / 60 + 52.72 / 3600) * 15, -(13 + 50 / 60 + 22 / 3600));
  const pole = celestial(0, 90), north = normalize(sub(pole, scale(sight, dot(pole, sight))));
  const system = createFrame('system', AU, 1e6, move(sunAt, scale(sight, PILLARS.lightYears * LIGHT_YEAR)));
  const near = createFrame('local', KM, 1e12, { frame: system, offset: [0, 0, 0] });
  const position: Position = { frame: near, offset: [0, 0, 0] };
  const toSun = scale(sight, -1);
  // Right, up and towards home, as the picture has them: north is turned from its top.
  const west = cross(north, toSun), turned = (35 * Math.PI) / 180;
  const right = sub(scale(west, Math.cos(turned)), scale(north, Math.sin(turned)));
  const up = add(scale(north, Math.cos(turned)), scale(west, Math.sin(turned)));
  const nebula = { ...setNebula(TOWERS, up), axes: [right, up, toSun] as const };
  const cloud: Place = {
    name: 'Pillars of Creation', aliases: ['Eagle Nebula', 'M16', 'Messier 16'], origin: 'handcrafted', position,
    radius: nebulaRadius(TOWERS), closest: 0, axis: up, nebula,
    arrival: { distance: 2.3, elevation: 0, way: toSun },
    about: 'Towers of gas and dust where stars are being born. Their shapes follow photos and their distance is disputed; how deep'
      + ' each stands, and their far sides, are imagined.',
  };
  return { cloud, places: [cloud] };
}
