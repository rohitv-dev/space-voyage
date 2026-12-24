import type { View } from '../render/view';
import { displacement } from '../space/frames';
import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { ECLIPTIC_POLE } from '../world/solarSystem';
import { celestial } from '../world/directions';
import { boötesVoid, earth, milkyWay, moon, sagittariusA, solar, sun, sunInUniverse, universe } from '../world/handcrafted';
import { MEGAPARSEC } from '../space/units';
import type { Place } from '../world/types';

/** A fixed view of a place. Distance is in its radii, angles in degrees. */
export interface Shot {
  readonly distance: number;
  readonly elevation: number;
  /** Turn right and up from looking straight at the place. */
  readonly yaw: number;
  readonly pitch: number;
  readonly fov: number; // vertical
  /** Sagittarius A* if missing. */
  readonly place?: Place;
  /** Walks round the place. For planets, 0 is above noon. */
  readonly round?: number;
  /** Look at this place instead, level with it. yaw and pitch still turn away from there. */
  readonly look?: Place;
  /**
   * Or look this way, with celestial north up, from that side of the place: it is then behind, and so are its planets
   * if the distance is beyond them. Elevation and round do nothing then.
   */
  readonly toward?: Vec3;
}

/** A patch of the sky seen from beside the Sun. */
const sky = (rightAscension: number, declination: number, fov: number): Shot =>
  ({ place: sun, distance: 12000, elevation: 0, toward: celestial(rightAscension, declination), yaw: 0, pitch: 0, fov });

const planet = (wanted: string) => solar.places.find(({ name }) => name === wanted)!;

/** Around M87, at the middle of the Virgo cluster: 16.5 million parsecs from the Sun. Only to look at. */
const virgoCluster: Place = {
  name: 'The Virgo cluster', origin: 'catalogue', position: { frame: universe, offset: add(sunInUniverse, scale(celestial(187.706, 12.391), 16.5)) },
  radius: MEGAPARSEC, closest: 0, arrival: { distance: 15, elevation: 0 },
};

export const shots = {
  /** One light-year out. */
  speck: { distance: 7.449e5, elevation: 16, yaw: 0, pitch: 0, fov: 50 },
  'first-shape': { distance: 330, elevation: 16, yaw: 0, pitch: 0, fov: 50 },
  'edge-on': { distance: 34, elevation: 7, yaw: 0, pitch: 0, fov: 36 },
  tilted: { distance: 34, elevation: 32, yaw: 0, pitch: 0, fov: 36 },
  'lensed-stars': { distance: 18, elevation: 9, yaw: 0, pitch: 4, fov: 50 },
  skimming: { distance: 2.2, elevation: 50, yaw: 0, pitch: 68, fov: 68 },
  /** At right angles to the hole, where a tear once appeared. */
  'side-on': { distance: 5, elevation: 35, yaw: 0, pitch: -90, fov: 50 },
  'inside-disc': { distance: 7, elevation: 2.3, yaw: 32, pitch: 0, fov: 68 },

  /** Where the game starts: 20,000 km above Earth. */
  earth: { place: earth, distance: 4.14, elevation: 12, round: 62, yaw: -9, pitch: 3, fov: 50 },
  moon: { place: moon, distance: 4, elevation: 8, round: 60, yaw: 0, pitch: 0, fov: 50 },
  mercury: { place: planet('Mercury'), distance: 1.5, elevation: 8, round: 80, yaw: 0, pitch: 0, fov: 50 },
  /** Low over the ground, looking ahead across it: with the disc, the views that ask the most of the card. */
  'moon-low': { place: moon, distance: 1.12, elevation: 8, round: 75, yaw: 0, pitch: 38, fov: 50 },
  'mercury-low': { place: planet('Mercury'), distance: 1.12, elevation: 8, round: 75, yaw: 0, pitch: 38, fov: 50 },
  mars: { place: planet('Mars'), distance: 2, elevation: 8, round: 60, yaw: 0, pitch: 0, fov: 50 },
  saturn: { place: planet('Saturn'), distance: 6, elevation: 14, round: 50, yaw: 0, pitch: 0, fov: 50 },
  sun: { place: sun, distance: 700, elevation: 10, yaw: 12, pitch: 0, fov: 50 },
  /** The night sky towards the centre of the galaxy, from beyond Neptune. */
  'milky-way-inside': { place: sun, distance: 12000, elevation: 30, look: milkyWay, yaw: 0, pitch: 0, fov: 80 },
  /** The same sky in the other direction, where the galaxy is thin. */
  'milky-way-outwards': { place: sun, distance: 12000, elevation: 30, look: milkyWay, yaw: 130, pitch: 10, fov: 80 },
  orion: sky(84, 0, 50),
  'orion-wide': sky(80, 5, 80),
  'big-dipper': sky(185, 56, 50),
  'southern-cross': sky(190, -60, 50),
  'andromeda-from-earth': sky(10.68, 41.27, 20),
  /** The two Magellanic Clouds. */
  magellanic: sky(60, -70, 50),
  virgo: { place: virgoCluster, distance: 15, elevation: 0, yaw: 0, pitch: 0, fov: 50 },
  'milky-way': { place: milkyWay, distance: 2.4, elevation: 43, yaw: 0, pitch: 0, fov: 50 },
  'milky-way-side': { place: milkyWay, distance: 2.4, elevation: 4, round: 40, yaw: 0, pitch: 0, fov: 50 },
  void: { place: boötesVoid, distance: 0.12, elevation: 0, yaw: 0, pitch: 0, fov: 50 },
} satisfies Record<string, Shot>;

export type ShotName = keyof typeof shots;

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const mix = (a: Vec3, s: number, b: Vec3, t: number): Vec3 => add(scale(a, s), scale(b, t));

/** Directions to measure a place from: its pole, the way to walk out from it, and the way round. */
function basis(place?: Place): [Vec3, Vec3, Vec3] {
  if (!place?.axis) return [[0, 1, 0], [0, 0, 1], [1, 0, 0]];
  const pole = place.body ? ECLIPTIC_POLE : place.axis;
  const { frame } = place.position;
  // Planets are measured from the side facing the Sun. Their frames sit in the Sun's. Galaxies from their own axis.
  const out = place.body?.sun ? normalize(sub(scale(pole, dot(frame.origin, pole)), frame.origin)) : normalize(cross(pole, [1, 0, 0]));
  return [pole, out, cross(pole, out)];
}

/** For the black hole, the disc lies in the xz plane. */
export function viewFromShot(shot: Shot): View {
  const e = radians(shot.elevation), y = radians(shot.yaw), p = radians(shot.pitch), r = radians(shot.round ?? 0);
  const [pole, out, side] = basis(shot.place);
  const around = shot.round ? mix(out, Math.cos(r), side, Math.sin(r)) : out;
  const position = shot.toward ? scale(shot.toward, shot.distance) : mix(pole, Math.sin(e) * shot.distance, around, Math.cos(e) * shot.distance);
  let inward = mix(pole, -Math.sin(e), around, -Math.cos(e));
  let right0 = shot.round ? mix(side, Math.cos(r), out, -Math.sin(r)) : side;
  if (shot.look) {
    const eye = add(displacement(shot.look.position, placeOf(shot).position), scale(position, placeOf(shot).radius));
    inward = scale(normalize(eye), -1);
    right0 = normalize(cross(inward, shot.look.axis ?? pole));
  }
  if (shot.toward) {
    inward = shot.toward;
    right0 = normalize(cross(inward, celestial(0, 90)));
  }
  const up0 = cross(right0, inward);
  const level = mix(inward, Math.cos(y), right0, Math.sin(y));
  const right = mix(right0, Math.cos(y), inward, -Math.sin(y));
  const forward = mix(level, Math.cos(p), up0, Math.sin(p));
  return { position, right, forward, up: cross(right, forward), fov: shot.fov };
}

export const placeOf = (shot: Shot): Place => shot.place ?? sagittariusA;
