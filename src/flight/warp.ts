import { LIGHT_YEAR } from '../space/units';
import { smooth } from '../world/galaxyShape';

/**
 * The speed of automatic flight. Leaving, the distance behind grows by a steady share per second; arriving, the
 * distance ahead shrinks by one. So a trip between planets and one between galaxies both take a watchable time.
 */

type Table = readonly (readonly [distance: number, rate: number])[];

/** Growth per second at each distance from the start, in metres: the empty gaps between planets, stars and galaxies pass fastest,
 * and the places where things move past the camera slowest. This is for a flight within a planetary system. */
const PACE: Table = [
  [3e7, 0.9], [1e9, 3], [3e10, 6], [2e15, 6], // out of the solar system
  [5 * LIGHT_YEAR, 0.7], [60 * LIGHT_YEAR, 0.4], [4000 * LIGHT_YEAR, 0.36], [2e4 * LIGHT_YEAR, 0.4], [7e5 * LIGHT_YEAR, 0.4], // stars, then the galaxy seen whole
  [3e6 * LIGHT_YEAR, 0.7], [1.2e7 * LIGHT_YEAR, 0.6], [6e7 * LIGHT_YEAR, 0.17], [7e8 * LIGHT_YEAR, 0.24], // the gap around it, then galaxies
];

/**
 * A flight out of the system is faster from the last planets to the first light-years, where nothing is near and nothing
 * in view would move. From here on it is the same whatever is left.
 */
const BEYOND: Table = [
  [1e16, 18],
  [10 * LIGHT_YEAR, 1.5], [60 * LIGHT_YEAR, 0.45], [300 * LIGHT_YEAR, 0.21], [4000 * LIGHT_YEAR, 0.2], [2e4 * LIGHT_YEAR, 0.22], [7e5 * LIGHT_YEAR, 0.32],
  [3e6 * LIGHT_YEAR, 0.7], [1.2e7 * LIGHT_YEAR, 0.6], [6e7 * LIGHT_YEAR, 0.15], [7e8 * LIGHT_YEAR, 0.2],
];
let built: { readonly leap: number; readonly table: Table } | undefined;

/** leap: metres, the size of what is being left. Speeding up waits until well clear of it, or going round it would jolt. */
function farPace(leap: number): Table {
  if (built?.leap !== leap) {
    // Capped, to stay in order whatever the size.
    built = { leap, table: [[Math.min(3 * leap, 1e13), 2], [Math.min(16 * leap, 1e14), 8], [Math.min(160 * leap, 1e15), 18], ...BEYOND] };
  }
  return built.table;
}

/** leap: given for a flight out of the system, as in farPace. */
export function leavingRate(gone: number, leap?: number): number {
  const pace = leap ? farPace(leap) : PACE;
  const x = Math.log(Math.max(gone, 1));
  for (let i = 1; i < pace.length; i++) {
    const a = Math.log(pace[i - 1][0]), b = Math.log(pace[i][0]);
    if (x > b) continue;
    return pace[i - 1][1] + (pace[i][1] - pace[i - 1][1]) * smooth(a, b, x);
  }
  return pace[pace.length - 1][1];
}

export const FASTEST = 1.15; // the distance left shrinks by this power of e each second
const SETTLE = 0.8;
/** On a flight out of the system, slower than that while the goal grows from a point to its full size, so that it is seen to grow. */
const GROW = 0.8;
/** And this much faster while it is still a point far off in the empty space between stars, where nothing moves. */
const GAP = 6;
/** Metres. That ends as it would for a goal that stops the ship this far off, or it would rush through a planet's whole system. */
const SYSTEM = 7e9;

/** The most that rate is on such a flight. */
function farMost(left: number, stop: number): number {
  const x = Math.log(left);
  const far = smooth(Math.log(60 * stop), Math.log(400 * stop), x);
  const empty = 1 - smooth(Math.log(0.1 * LIGHT_YEAR), Math.log(1.5 * LIGHT_YEAR), x);
  const outside = smooth(Math.log(60 * Math.max(stop, SYSTEM)), Math.log(400 * Math.max(stop, SYSTEM)), x);
  return GROW + (FASTEST - GROW) * far + GAP * outside * empty;
}

/** left: distance to the goal's centre. stop: where to come to rest. Negative when too close. */
export const arrivingRate = (left: number, stop: number, leap?: number): number =>
  Math.max(-FASTEST, Math.min(leap ? farMost(left, stop) : FASTEST, Math.log(left / stop) * SETTLE));

/**
 * Metres per second towards the goal, or away from it when too close, given metres from the centre of the place being left and of the goal. gone is
 * Infinity when the start is not near anything. Each limit alone would do near its own end; between them the two blend.
 */
export function warpSpeed(gone: number, left: number, stop: number, leap?: number): number {
  const arriving = arrivingRate(left, stop, leap) * left;
  if (!arriving || gone === Infinity) return arriving;
  const leaving = leavingRate(gone, leap) * gone;
  return (arriving * leaving) / Math.hypot(arriving, leaving);
}
