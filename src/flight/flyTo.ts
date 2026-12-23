import { displacement, move, rebase } from '../space/frames';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { UP, type Place } from '../world/types';
import { sidesOf } from '../world/directions';
import { holdOutside, SPEED, type Flight } from './flight';
import { warpSpeed } from './warp';

const EASE = 0.9; // seconds to pick up speed
const TURN = 1.1; // radians per second at most
const TURN_EASE = 1.2; // radians per second, gained each second

/** Turns a towards b by a share of the angle between them. Both are unit vectors. side: which way round, if they are opposite. */
export function turnTowards(a: Vec3, b: Vec3, share: number, side: Vec3 = Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]): Vec3 {
  const cosine = Math.min(1, Math.max(-1, dot(a, b)));
  const angle = Math.acos(cosine);
  if (angle < 1e-9) return b;
  let across = add(b, scale(a, -cosine));
  if (length(across) < 1e-6) across = cross(a, side);
  return add(scale(a, Math.cos(angle * share)), scale(normalize(across), Math.sin(angle * share)));
}

/** An automatic flight under way. */
export interface Trip {
  readonly goal: Place;
  /** The place being left, if any. Its distance sets the pace of leaving. */
  readonly start?: Place;
  /** Something worth looking back at once it can be seen whole: the galaxy being left. */
  readonly behind?: Place;
}

/** Plans a flight from where the camera is. near: the place that sets the pace of free flight there. */
export function planTrip(flight: Flight, goal: Place, near: Place, home?: Place): Trip {
  const start = near === goal || near.galaxy ? undefined : near;
  // Look back only when leaving a galaxy for something far outside it.
  const leaves = home && length(displacement(home.position, flight.position)) < home.radius
    && length(displacement(home.position, goal.position)) > 40 * home.radius;
  return { goal, start, behind: leaves ? home : undefined };
}

/** Looks back while the galaxy behind is this many of its radii away: turn from the first to the second, and back again. */
const LOOK_BACK = [0.25, 0.9, 5, 16] as const;

const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * t * (t * (t * 6 - 15) + 10);
};

/** Where to look during a trip: at the goal, or for a while at the galaxy left behind. ahead is the way to the goal. */
function gaze({ behind }: Trip, flight: Flight, ahead: Vec3): Vec3 {
  if (!behind) return ahead;
  const back = displacement(flight.position, behind.position), distance = length(back);
  const l = Math.log(distance / behind.radius), [a, b, c, d] = LOOK_BACK.map(Math.log);
  const share = smooth(a, b, l) * (1 - smooth(c, d, l));
  return share ? normalize(turnTowards(ahead, scale(back, 1 / distance), share, behind.axis)) : ahead;
}

/**
 * One step of an automatic flight. It turns to face the goal, speeds up, levels out with the goal's equator, then
 * eases to a stop. arrived turns true once it has settled.
 */
export function stepFlyTo(flight: Flight, seconds: number, trip: Trip): { flight: Flight; arrived: boolean } {
  const { goal, start } = trip, axis = goal.axis ?? UP;
  const offset = scale(displacement(goal.position, flight.position), 1 / goal.radius);
  const distance = length(offset), left = distance * goal.radius, stop = goal.arrival.distance * goal.radius;
  const outward = scale(offset, 1 / distance), ahead = scale(outward, -1);

  // Speed up gently towards the limit, but obey it at once as it falls.
  const gone = start ? Math.max(length(displacement(start.position, flight.position)) - 0.6 * start.radius, 0.4 * start.radius) : Infinity;
  const limit = warpSpeed(gone, left, stop), alone = warpSpeed(Infinity, left, stop);
  const look = gaze(trip, flight, ahead);
  const setOff = !!trip.behind && length(displacement(trip.behind.position, flight.position)) > trip.behind.radius;
  const facing = look === ahead && !setOff ? 0.15 + 0.85 * smooth(0.5, 0.95, dot(flight.forward, ahead)) : 1; // look first, then go, but never brake on turning back from the galaxy behind
  const along = dot(flight.velocity, ahead);
  const share = Math.min(1, Math.max(0, along / limit || 0));
  const speed = limit * (facing < share ? facing : share + (facing - share) * (1 - Math.exp(-seconds / EASE)));
  const drift = scale(sub(flight.velocity, scale(ahead, along)), Math.exp(-seconds / 0.35)); // left over from steering

  // Drift to a little above the equator, on whichever side the camera is. Only near the end: while leaving, it would be a detour.
  const ending = goal.empty ? 0 : Math.min(1, limit / alone || 1);
  const height = dot(outward, axis);
  const elevation = Math.asin(Math.max(-1, Math.min(1, height)));
  const wantedElevation = goal.empty ? elevation : (elevation < 0 ? -1 : 1) * goal.arrival.elevation;
  const raised = elevation + (wantedElevation - elevation) * (1 - Math.exp(-0.45 * ending * seconds));
  const level = sub(outward, scale(axis, height));
  const flat = length(level) > 1e-6 ? normalize(level) : sidesOf(axis)[0];
  const swung = ending > 1e-3 ? add(scale(flat, Math.cos(raised)), scale(axis, Math.sin(raised))) : outward;

  // Small steps from where the camera is, never from the goal: that may be too far away to be exact.
  const change = left * Math.expm1((-speed / left) * seconds);
  let step = add(scale(outward, change), scale(drift, seconds));
  if (swung !== outward) step = add(step, scale(sub(swung, outward), left + change));
  let position = move(flight.position, step);
  if (start) position = holdOutside(position, start);

  // Turning starts gently, has a top speed, and slows down as it gets there.
  const away = Math.acos(Math.min(1, Math.max(-1, dot(flight.forward, look))));
  const turning = Math.min(away * 1.8, TURN, (flight.turning ?? 0) + TURN_EASE * seconds);
  const turn = 1 - Math.exp(-1.8 * seconds);
  const forward = normalize(turnTowards(flight.forward, look, Math.min(1, (turning * seconds) / Math.max(away, 1e-9)), flight.up));
  const leaning = normalize(sub(flight.up, scale(forward, dot(flight.up, forward))));
  const upright = sub(axis, scale(forward, dot(axis, forward)));
  const up = ending > 1e-3 && length(upright) > 1e-3 ? normalize(turnTowards(leaning, normalize(upright), turn * ending)) : leaning;
  const right = normalize(cross(forward, up));
  return {
    flight: { ...flight, position: rebase(position), velocity: add(scale(ahead, speed), drift), forward, right, up: cross(right, forward), turning },
    arrived: Math.abs(Math.log(left / stop)) < 0.01 && dot(forward, ahead) > 0.99999 && Math.abs(wantedElevation - elevation) < 0.005,
  };
}

/** Hands the controls to the player without a jolt. space: the room that sets the pace of free flight here. */
export const takeOver = (flight: Flight, space: number): Flight =>
  ({ ...flight, drive: scale(flight.velocity, 1 / (SPEED * space)), turning: 0 });
