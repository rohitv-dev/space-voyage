/**
 * PDS 70: a young star with a wide ring of dust and, in the gap within it, two planets still gathering gas, c with a
 * small disc of its own. Measured: the star and planets (NASA Exoplanet Archive; 4109 K, 1.26 Suns across; b at 20.8 au,
 * c at 34.3 au, both about twice Jupiter's size), the ring's peaks at 74 and about 60 au, the tilt of 51.7 degrees with
 * the long axis at position angle 157, and b at position angle 155 (Keppler et al., arXiv 1902.07639), c's disc about 1
 * au across (ESO, eso2111). DISPUTED: the planets' masses and the star's temperature. Also c at position angle
 * 283 (Haffert et al. 2019, arXiv 1906.01486), and the western side the near one (Keppler et al. 2018, arXiv 1806.11568). By eye: the dust's thickness, edges and colour (starlight on
 * dust, not ALMA's colours). The planets stand still (their years are over a century) and their looks are imagined.
 */
import { createFrame, move, type Position } from '../space/frames';
import { AU, KM, LIGHT_YEAR, PARSEC, SOLAR_RADIUS } from '../space/units';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { luminosityOf } from './brightness';
import { celestial } from './directions';
import { nebulaRadius, setNebula, type NebulaShape } from './nebula';
import type { Place } from './types';

export const PDS = { parsecs: 113.06, inclination: 51.7, angle: 157 } as const;
/** Distances from the star in au, position angles in degrees, radii in Jupiter's. */
export const PDS_PLANETS = [['b', 20.8, 155, 1.96], ['c', 34.3, 283, 1.98]] as const;
/** The unit of the cloud's lengths, in au. */
const UNIT = 80;
const JUPITER = 7.1492e7;

/**
 * form 'dustdisc', lengths in sizes of 80 au. numbers: the inner disc's and the ring's inner and outer edges; the
 * ring's two peaks, the half-thickness as a share of the distance, the brightness; how much dust takes of the light,
 * then where b is in the plane (filled in below); where c is, its disc's radius and brightness.
 * tints: starlight on the dust, what the outer ring's turns it by, c's disc, the planets' glow, the halo.
 */
export const PDS_DISC: NebulaShape = {
  form: 'dustdisc', size: (UNIT * AU) / LIGHT_YEAR, bound: 1.3, seed: 70,
  numbers: [[0.03, 0.11, 0.6, 1.15], [0.72, 0.925, 0.075, 2.2], [2, 0, 0, 0], [0, 0, 0.5 / UNIT, 0.5]],
  tints: [[1, 0.46, 0.13], [1, 0.86, 0.72], [1, 0.6, 0.3], [1, 0.45, 0.25], [1, 0.6, 0.3]],
  halo: { radius: 0.5, light: 0.008, core: 0.02, shine: 0 },
  far: { colour: [1, 0.78, 0.55], luminosity: luminosityOf(6.9), reach: 32 },
};

/** Placed from the Sun. */
export function pds70(sunAt: Position) {
  // 14h 08m 10s, -41 23 53.
  const sight = celestial(212.04214, -41.39804);
  const pole = celestial(0, 90), north = normalize(sub(pole, scale(sight, dot(pole, sight)))), east = cross(north, sight);
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  /** Across the line of sight, at this position angle. */
  const at = (angle: number): Vec3 => add(scale(north, Math.cos(radians(angle))), scale(east, Math.sin(radians(angle))));
  const tilt = radians(PDS.inclination);
  // The pole leans away from the near side, which is the western.
  const axis = add(scale(sight, -Math.cos(tilt)), scale(at(PDS.angle - 90), Math.sin(tilt)));
  const long = at(PDS.angle), short = cross(axis, long), flat = sub(short, scale(sight, dot(short, sight)));
  /** The way in the disc's plane that is seen at this position angle. */
  const inDisc = (angle: number): Vec3 => normalize(add(
    scale(long, dot(at(angle), long)), scale(short, dot(at(angle), flat) / dot(flat, flat)),
  ));

  const shape = setNebula(PDS_DISC, axis), [x, , z] = shape.axes;
  const [b, c] = PDS_PLANETS.map(([, au, angle]) => scale(inDisc(angle), au / UNIT));
  const [edges, ring, [dust], [, , radius, light]] = PDS_DISC.numbers;
  const nebula = setNebula({ ...PDS_DISC, numbers: [edges, ring, [dust, dot(b, x), dot(b, z), 0], [dot(c, x), dot(c, z), radius, light]] }, axis);

  const system = createFrame('system', AU, 1e6, move(sunAt, scale(sight, PDS.parsecs * PARSEC)));
  const near = createFrame('local', KM, 1e12, { frame: system, offset: [0, 0, 0] });
  const position: Position = { frame: near, offset: [0, 0, 0] };
  const cloud: Place = {
    name: 'PDS 70', aliases: ['V1032 Centauri', 'V1032 Cen', 'planet birth'], origin: 'handcrafted', position,
    radius: nebulaRadius(PDS_DISC), closest: 0, axis, nebula,
    // From the Sun's side, as in the pictures.
    arrival: { distance: 4, elevation: Math.PI / 2 - tilt, way: scale(sight, -1) },
    about: 'A young star with a ring of dust and two planets forming in the gap. Sizes, distances and tilt are measured; the dust’s'
      + ' look and the planets’ faces are imagined.',
  };
  const star: Place = {
    name: 'PDS 70 A', origin: 'handcrafted', position, radius: 1.26 * SOLAR_RADIUS, closest: 1.3, axis,
    arrival: { distance: 6, elevation: 0.1 }, speaksWithin: 8 * AU, listedWithin: 0, picksWithin: 100 * AU,
    about: 'A star a few million years old, a little less heavy than the Sun. Its size and heat are measured, its surface imagined.',
    // Its point from afar is the cloud's, so that it is not drawn twice.
    body: { kind: 'star', colour: [1, 0.76, 0.52], seed: 70, glow: { luminosity: luminosityOf(6.9), reach: 0.05 } },
  };
  const planets = PDS_PLANETS.map(([letter, au, , jupiters], i): Place => {
    const way = scale([b, c][i], UNIT);
    return {
      name: `PDS 70 ${letter}`, origin: 'handcrafted', axis, radius: jupiters * JUPITER, closest: 1.3,
      // A frame of its own, seen from the star.
      position: { frame: createFrame('local', KM, 1e12, { frame: system, offset: scale(way, au / length(way)) }), offset: [0, 0, 0] },
      arrival: { distance: 5, elevation: 0.15 }, speaksWithin: 3 * AU, picksWithin: 100 * AU,
      about: letter === 'b' ? 'A planet still gathering gas, about twice as wide as Jupiter. Its place and size are measured, its face imagined.'
        : 'A planet still forming, with a disc of its own where moons may grow. Its place and size are measured, its face imagined.',
      body: { kind: 'gas', colour: [0.62, 0.34, 0.24], seed: 700 + i, sun: position },
    };
  });
  return { cloud, star, planets, places: [cloud, star, ...planets] };
}
