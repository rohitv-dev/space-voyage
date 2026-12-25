/**
 * Where the Moon is, from Earth. The main terms of its motion, from J. Meeus, Astronomical Algorithms, 2nd ed., ch. 47
 * (tables 47.A and 47.B), good to about a third of a degree and 1,000 km.
 */

import { DEGREE } from '../space/units';

/** How many of D, M, M' and F make each angle, then its amplitudes: longitude and distance, or latitude. */
const ALONG_AND_OUT = [ // degrees, km
  [0, 0, 1, 0, 6.288774, -20905.355], [2, 0, -1, 0, 1.274027, -3699.111], [2, 0, 0, 0, 0.658314, -2955.968],
  [0, 0, 2, 0, 0.213618, -569.925], [0, 1, 0, 0, -0.185116, 48.888], [0, 0, 0, 2, -0.114332, -3.149],
  [2, 0, -2, 0, 0.058793, 246.158], [2, -1, -1, 0, 0.057066, -152.138], [2, 0, 1, 0, 0.053322, -170.733],
  [2, -1, 0, 0, 0.045758, -204.586], [0, 1, -1, 0, -0.040923, -129.62], [1, 0, 0, 0, -0.03472, 108.743],
  [0, 1, 1, 0, -0.030383, 104.755],
] as const;
const UP_AND_DOWN = [ // degrees
  [0, 0, 0, 1, 5.128122], [0, 0, 1, 1, 0.280602], [0, 0, 1, -1, 0.277693], [2, 0, 0, -1, 0.173237],
  [2, 0, -1, 1, 0.055413], [2, 0, -1, -1, 0.046271], [2, 0, 0, 1, 0.032573], [0, 0, 2, 1, 0.017198],
] as const;

/**
 * Ecliptic longitude and latitude, in degrees from the equinox of the date, and distance between the centres in km.
 * days: since noon on 1 January 2000.
 */
export function moonAt(days: number): { longitude: number; latitude: number; distance: number } {
  const t = days / 36525;
  const mean = 218.3164477 + 481267.88123421 * t;
  const angles = [
    297.8501921 + 445267.1114034 * t, // D, from the Sun
    357.5291092 + 35999.0502909 * t, // M, the Sun's anomaly
    134.9633964 + 477198.8675055 * t, // M', the Moon's anomaly
    93.272095 + 483202.0175233 * t, // F, from where its path crosses the ecliptic
  ];
  const angle = (term: readonly number[]) => DEGREE * angles.reduce((sum, value, i) => sum + term[i] * value, 0);
  let longitude = mean, latitude = 0, distance = 385000.56;
  for (const term of ALONG_AND_OUT) {
    longitude += term[4] * Math.sin(angle(term));
    distance += term[5] * Math.cos(angle(term));
  }
  for (const term of UP_AND_DOWN) latitude += term[4] * Math.sin(angle(term));
  return { longitude: ((longitude % 360) + 360) % 360, latitude, distance };
}
