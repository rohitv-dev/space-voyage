/**
 * The Orion Nebula: a hollow that the hot stars of the Trapezium have eaten into the face of a dark cloud, seen into from
 * its open side. A suggestion, there only with ?extras. 1,344 light-years (Menten et al. 2007, about). The places of the
 * four stars are from general knowledge, as are their sizes; all are put at that one distance, as the star catalogue has
 * two of them more than three times too far. IMAGINED: the shape of the hollow, its far side, the dark bay's depth.
 */
import { createFrame, move, type Position } from '../space/frames';
import { AU, KM, LIGHT_YEAR, SOLAR_RADIUS } from '../space/units';
import { cross, dot, normalize, scale, sub } from '../space/vec3';
import { luminosityOf } from './brightness';
import { celestial } from './directions';
import { nebulaRadius, setNebula, type NebulaShape } from './nebula';
import type { Place } from './types';

export const ORION = { lightYears: 1344 } as const;

/**
 * form 'blister', lengths in sizes of 8 light-years. numbers: the hollow's radius and its wall's half-thickness, the
 * light of the wall and how much the dark bay takes. tints: the gas round the stars, further out, at the rim, the dust's
 * faces, the soft halo.
 */
export const BLISTER: NebulaShape = {
  form: 'blister', size: 8, bound: 1.3, seed: 1976,
  numbers: [[0.45, 0.07, 1.1, 14], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
  tints: [[0.5, 0.72, 0.55], [0.75, 0.24, 0.3], [0.42, 0.07, 0.1], [0.16, 0.07, 0.04], [0.5, 0.2, 0.25]],
  halo: { radius: 0.6, light: 0.012, core: 0.05, shine: 0 },
  far: { colour: [1, 0.66, 0.68], luminosity: luminosityOf(-4), reach: 2048 },
};

/** Name, Hipparcos number if any, right ascension in seconds past 5h 35m, declination in arcseconds past -5 23', sizes and magnitude. */
const TRAPEZIUM = [
  ['C', 26221, 16.47, 22.9, 8.9, -5], ['A', 26220, 15.82, 14.3, 4.2, -3], ['B', undefined, 16.14, 6.9, 3, -0.8], ['D', undefined, 17.26, 16.6, 6, -3],
] as const;

/** Placed from the Sun. */
export function orion(sunAt: Position) {
  const sightOf = (seconds: number, arcseconds: number) => celestial(((5 + 35 / 60 + seconds / 3600) * 15), -(5 + 23 / 60 + arcseconds / 3600));
  // The middle is the brightest of the stars.
  const sight = sightOf(TRAPEZIUM[0][2], TRAPEZIUM[0][3]);
  const pole = celestial(0, 90), north = normalize(sub(pole, scale(sight, dot(pole, sight))));
  const distance = ORION.lightYears * LIGHT_YEAR;
  const system = createFrame('system', AU, 1e6, move(sunAt, scale(sight, distance)));
  const position: Position = { frame: createFrame('local', KM, 1e12, { frame: system, offset: [0, 0, 0] }), offset: [0, 0, 0] };
  const toSun = scale(sight, -1);
  // Right, up and towards home, as a picture of it is looked at.
  const nebula = { ...setNebula(BLISTER, north), axes: [cross(north, toSun), north, toSun] as const };
  const cloud: Place = {
    name: 'Orion Nebula', aliases: ['M42', 'Messier 42', 'Trapezium'], origin: 'handcrafted', position,
    radius: nebulaRadius(BLISTER), closest: 0, axis: north, nebula,
    arrival: { distance: 2.6, elevation: 0, way: toSun },
    about: 'A hollow of glowing gas lit by young stars. Its place and distance are real; its shape in depth is imagined.',
  };
  const stars = TRAPEZIUM.map(([letter, hip, seconds, arcseconds, radii, magnitude], i): Place => {
    const offset = scale(sub(sightOf(seconds, arcseconds), sight), distance / AU);
    return {
      name: `Theta-1 Orionis ${letter}`, origin: 'handcrafted', hip, axis: north, radius: radii * SOLAR_RADIUS, closest: 1.3,
      position: { frame: createFrame('local', KM, 1e12, { frame: system, offset }), offset: [0, 0, 0] },
      arrival: { distance: 6, elevation: 0.1 }, speaksWithin: 2000 * AU, listedWithin: 0, picksWithin: 0.5 * LIGHT_YEAR,
      about: 'One of the young stars of the Trapezium. Its surface is imagined.',
      body: { kind: 'star', colour: [0.66, 0.76, 1], seed: 1970 + i, glow: { luminosity: luminosityOf(magnitude), reach: 64 } },
    };
  });
  return { cloud, stars, places: [cloud, ...stars] };
}
