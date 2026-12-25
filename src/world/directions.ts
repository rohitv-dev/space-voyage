import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../space/vec3';

/** The axes of the Milky Way. Its pole matches the band of light already drawn around Sagittarius A*. */
export const GALACTIC_POLE: Vec3 = normalize([0.42, 0.86, -0.3]);
/** From the Sun towards the centre. Which way round is free to choose, since all frames share these axes. */
export const TO_CENTRE: Vec3 = normalize(cross(GALACTIC_POLE, [1, 0, 0]));
/** The way the Sun orbits. */
export const ORBITAL: Vec3 = cross(GALACTIC_POLE, TO_CENTRE);

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** A direction in the game from galactic longitude and latitude, in degrees. */
export function galactic(longitude: number, latitude: number): Vec3 {
  const l = radians(longitude), b = radians(latitude);
  const flat = add(scale(TO_CENTRE, Math.cos(l)), scale(ORBITAL, Math.sin(l)));
  return add(scale(flat, Math.cos(b)), scale(GALACTIC_POLE, Math.sin(b)));
}

// The galactic pole and centre on the star charts of the year 2000.
const chart = (rightAscension: number, declination: number): Vec3 => {
  const a = radians(rightAscension), d = radians(declination);
  return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
};
const CHART_POLE = chart(192.85948, 27.12825);
// Squared up to the pole, which the published figures miss by a hair, so that directions keep their length and angles.
const NEARLY_CENTRE = chart(266.40499, -28.93617);
const CHART_CENTRE = normalize(add(NEARLY_CENTRE, scale(CHART_POLE, -dot(NEARLY_CENTRE, CHART_POLE))));
const CHART_ORBITAL = cross(CHART_POLE, CHART_CENTRE);

/** A direction in the game from right ascension and declination, in degrees. */
export function celestial(rightAscension: number, declination: number): Vec3 {
  const d = chart(rightAscension, declination);
  return add(add(scale(TO_CENTRE, dot(d, CHART_CENTRE)), scale(ORBITAL, dot(d, CHART_ORBITAL))), scale(GALACTIC_POLE, dot(d, CHART_POLE)));
}

/** Two directions at right angles to an axis and to each other. */
export function sidesOf(axis: Vec3): [Vec3, Vec3] {
  const first = normalize(cross(axis, Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  return [first, cross(axis, first)];
}

/** North on the sky at a star, which is up in the pictures of it. sight: the way to it. */
export function skyNorth(sight: Vec3): Vec3 {
  const pole = celestial(0, 90);
  return normalize(sub(pole, scale(sight, dot(pole, sight))));
}

/** A body's own axes before it turns, from its pole, which is the second of them. */
export function axesAbout(pole: Vec3): [Vec3, Vec3, Vec3] {
  const [x] = sidesOf(pole);
  return [x, pole, cross(x, pole)];
}
