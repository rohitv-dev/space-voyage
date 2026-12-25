/** Planets on their ovals around the Sun, from orbital elements. Angles in degrees, distances in au. */
import { DEGREE } from '../space/units';
import type { Vec3 } from '../space/vec3';


/** Half the long axis, eccentricity, inclination, mean longitude, longitude of perihelion and of the ascending node. */
export type Elements = readonly [a: number, e: number, inclination: number, longitude: number, perihelion: number, node: number];

/** The elements at noon on 1 January 2000, and how much they change in a century. */
export interface Orbit { readonly at: Elements; readonly rate: Elements }

/** The eccentric anomaly E with E - e sin E = mean, in radians, for a mean anomaly in -pi..pi and 0 <= e < 1. */
export function solveKepler(mean: number, e: number): number {
  // Newton's method from Danby's start, which also converges for long thin ovals.
  let E = mean + 0.85 * e * Math.sign(Math.sin(mean));
  for (let i = 0; i < 50; i++) {
    const step = (E - e * Math.sin(E) - mean) / (1 - e * Math.cos(E));
    E -= step;
    if (Math.abs(step) < 1e-12) break;
  }
  return E;
}

/**
 * Where a planet is, from the Sun: x towards the spring equinox of 2000, z towards the pole of the ecliptic of 2000.
 * days: since noon on 1 January 2000.
 */
export function orbitPosition({ at, rate }: Orbit, days: number): Vec3 {
  const t = days / 36525;
  const [a, e, inclination, longitude, perihelion, node] = at.map((value, i) => value + rate[i] * t);
  const mean = ((((longitude - perihelion + 180) % 360) + 360) % 360) - 180;
  const E = solveKepler(mean * DEGREE, e);
  // In the plane of the orbit, x towards perihelion.
  const x = a * (Math.cos(E) - e), y = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const w = (perihelion - node) * DEGREE, i = inclination * DEGREE, n = node * DEGREE;
  // Turned within the plane to the node, tilted about that line, then turned about the pole.
  const along = x * Math.cos(w) - y * Math.sin(w), across = x * Math.sin(w) + y * Math.cos(w), level = across * Math.cos(i);
  return [along * Math.cos(n) - level * Math.sin(n), along * Math.sin(n) + level * Math.cos(n), across * Math.sin(i)];
}
