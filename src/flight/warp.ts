import { LIGHT_YEAR } from '../space/units';

/**
 * The speed of automatic flight. Leaving, the distance behind grows by a steady share per second; arriving, the
 * distance ahead shrinks by one. So a trip between planets and one between galaxies both take a watchable time.
 */

/** Growth per second at each distance from the start, in metres: the empty gap between planets and stars passes fastest. */
const PACE: readonly (readonly [distance: number, rate: number])[] = [
  [3e7, 0.55], [1e9, 1.15], [3e10, 2.9], [3e15, 2.9], [5 * LIGHT_YEAR, 0.46], [3000 * LIGHT_YEAR, 0.42], [1e6 * LIGHT_YEAR, 0.36], [2e8 * LIGHT_YEAR, 0.33],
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
