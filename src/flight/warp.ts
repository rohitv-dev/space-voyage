import { LIGHT_YEAR } from '../space/units';

/**
 * The speed of automatic flight. Leaving, the distance behind grows by a steady share per second; arriving, the
 * distance ahead shrinks by one. So a trip between planets and one between galaxies both take a watchable time.
 */

/** Growth per second at each distance from the start, in metres: the empty gaps between planets, stars and galaxies pass fastest,
 * and the places where things move past the camera slowest. */
const PACE: readonly (readonly [distance: number, rate: number])[] = [
  [3e7, 0.9], [1e9, 3], [3e10, 6], [2e15, 6], // out of the solar system
  [5 * LIGHT_YEAR, 0.7], [60 * LIGHT_YEAR, 0.4], [4000 * LIGHT_YEAR, 0.36], [2e4 * LIGHT_YEAR, 0.4], [7e5 * LIGHT_YEAR, 0.4], // stars, then the galaxy seen whole
  [3e6 * LIGHT_YEAR, 0.7], [1.2e7 * LIGHT_YEAR, 0.6], [6e7 * LIGHT_YEAR, 0.17], [7e8 * LIGHT_YEAR, 0.24], // the gap around it, then galaxies
];

export function leavingRate(gone: number): number {
  const x = Math.log(Math.max(gone, 1));
  for (let i = 1; i < PACE.length; i++) {
    const a = Math.log(PACE[i - 1][0]), b = Math.log(PACE[i][0]);
    if (x > b) continue;
    const t = Math.max(0, (x - a) / (b - a)), eased = t * t * (3 - 2 * t);
    return PACE[i - 1][1] + (PACE[i][1] - PACE[i - 1][1]) * eased;
  }
  return PACE[PACE.length - 1][1];
}

const FASTEST = 1.15; // the distance left shrinks by this power of e each second
const SETTLE = 0.8;

/** left: distance to the goal's centre. stop: where to come to rest. Negative when too close. */
export const arrivingRate = (left: number, stop: number): number =>
  Math.max(-FASTEST, Math.min(FASTEST, Math.log(left / stop) * SETTLE));

/**
 * Metres per second towards the goal, or away from it when too close, given metres from the centre of the place being left and of the goal. gone is
 * Infinity when the start is not near anything. Each limit alone would do near its own end; between them the two blend.
 */
export function warpSpeed(gone: number, left: number, stop: number): number {
  const arriving = arrivingRate(left, stop) * left;
  if (!arriving || gone === Infinity) return arriving;
  const leaving = leavingRate(gone) * gone;
  return (arriving * leaving) / Math.hypot(arriving, leaving);
}
