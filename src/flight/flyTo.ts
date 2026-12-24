import { displacement, move, rebase } from '../space/frames';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { UP, type Place } from '../world/types';
import { sidesOf } from '../world/directions';
import { holdOutside, SPEED, turnView, type Axes, type Flight } from './flight';
import { warpSpeed } from './warp';

const EASE = 0.9; // seconds to pick up speed
const TURN = 1.1; // radians per second at most
const TURN_EASE = 1.2; // radians per second, gained each second
const FACING = 0.99999; // the cosine of how nearly the ship must face its goal to have arrived
/** Radians: a view this near the ship's is near enough to end a flight. */
export const SETTLED = Math.acos(FACING);
/** Radians: far below a pixel, so the last of a swing can be made at once without showing. */
const ALIGNED = 2e-5;

/** How fast to turn with this angle still to go: starting gently, with a top speed, and slowing down on getting there. */
const turnRate = (away: number, turning: number, seconds: number) => Math.min(away * 1.8, TURN, turning + TURN_EASE * seconds);

/** Turns a towards b by a share of the angle between them. Both are unit vectors. side: which way round, if they are opposite. */
export function turnTowards(a: Vec3, b: Vec3, share: number, side: Vec3 = Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]): Vec3 {
  const cosine = Math.min(1, Math.max(-1, dot(a, b)));
  const angle = Math.acos(cosine);
  if (angle < 1e-9) return b;
  let across = add(b, scale(a, -cosine));
  if (length(across) < 1e-6) across = cross(a, side);
  return add(scale(a, Math.cos(angle * share)), scale(normalize(across), Math.sin(angle * share)));
}

/** How high above its equator an automatic flight ends, on the side given by the height it comes from. */
const settled = (goal: Place, elevation: number) =>
  (goal.empty ? elevation : (elevation < 0 && !goal.arrival.above ? -1 : 1) * goal.arrival.elevation);
/** How much of a lit disc to face after a jump, as the cosine of the angle between the camera and the sun: two thirds. */
const LIT = 1 / 3;

/**
 * Where an automatic flight to the goal ends, at rest and facing it, for a jump there. The same distance and height
 * above its equator as stepFlyTo stops at. from: where the camera was, which decides the side. A world lit by a sun is
 * reached from its day side instead.
 */
export function arrivalAt(goal: Place, from: Flight): Flight {
  const axis = goal.axis ?? UP, offset = displacement(goal.position, from.position);
  const outward = length(offset) > 0 ? normalize(offset) : sidesOf(axis)[0];
  const flatten = (v: Vec3) => sub(v, scale(axis, dot(v, axis)));
  const level = flatten(outward);
  let flat = length(level) > 1e-6 ? normalize(level) : sidesOf(axis)[0];
  let elevation = settled(goal, Math.asin(Math.max(-1, Math.min(1, dot(outward, axis)))));
  const sun = goal.body?.sun;
  if (sun) {
    const light = normalize(displacement(goal.position, sun)), height = dot(light, axis);
    elevation = (height < 0 ? -1 : 1) * goal.arrival.elevation;
    const noon = flatten(light), across = length(noon);
    if (across > 1e-6) {
      const towards = scale(noon, 1 / across);
      // Round from noon, on the side the camera came from.
      const cosine = Math.max(-1, Math.min(1, (LIT - Math.sin(elevation) * height) / (Math.cos(elevation) * across)));
      const aside = cross(axis, towards), side = dot(flat, aside) < 0 ? -1 : 1;
      flat = add(scale(towards, cosine), scale(aside, side * Math.sqrt(1 - cosine * cosine)));
    }
  }
  const away = goal.arrival.way ?? add(scale(flat, Math.cos(elevation)), scale(axis, Math.sin(elevation)));
  const position = rebase(move(goal.position, scale(away, goal.arrival.distance * goal.radius)));
  const forward = sight(goal, scale(away, goal.arrival.distance * goal.radius)), upright = sub(axis, scale(forward, dot(axis, forward)));
  const up = normalize(length(upright) > 1e-6 ? upright : sidesOf(forward)[0]);
  return { position, velocity: [0, 0, 0], drive: [0, 0, 0], forward, up, right: cross(forward, up), fov: from.fov, turning: 0 };
}

/** Which way an arrival looks, from so many metres off the goal: at the goal, or at what it shows beside it. */
const sight = ({ arrival: { aim } }: Place, offset: Vec3): Vec3 => normalize(sub(aim ?? [0, 0, 0], offset));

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
  // A galaxy or trail is flown out of, not away from.
  const start = near === goal || near.galaxy || near.trail ? undefined : near;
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
  // Near the end, the view turns on to what the arrival looks at.
  const near = goal.arrival.aim ? smooth(Math.log(8 * stop), Math.log(1.5 * stop), Math.log(left)) : 0;
  const sought = gaze(trip, flight, ahead);
  const look = near ? normalize(turnTowards(sought, sight(goal, scale(offset, goal.radius)), near, axis)) : sought;
  const setOff = !!trip.behind && length(displacement(trip.behind.position, flight.position)) > trip.behind.radius;
  const facing = sought === ahead && !setOff ? 0.15 + 0.85 * smooth(0.5, 0.95, dot(flight.forward, ahead)) : 1; // look first, then go, but never brake on turning back from the galaxy behind
  const along = dot(flight.velocity, ahead);
  const share = Math.min(1, Math.max(0, along / limit || 0));
  const speed = limit * (facing < share ? facing : share + (facing - share) * (1 - Math.exp(-seconds / EASE)));
  const drift = scale(sub(flight.velocity, scale(ahead, along)), Math.exp(-seconds / 0.35)); // left over from steering

  // Drift to a little above the equator, on whichever side the camera is. Only near the end: while leaving, it would be a detour.
  const ending = goal.empty ? 0 : Math.min(1, limit / alone || 1);
  const height = dot(outward, axis);
  const elevation = Math.asin(Math.max(-1, Math.min(1, height)));
  const wantedElevation = settled(goal, elevation);
  const raised = elevation + (wantedElevation - elevation) * (1 - Math.exp(-0.45 * ending * seconds));
  const level = sub(outward, scale(axis, height));
  const flat = length(level) > 1e-6 ? normalize(level) : sidesOf(axis)[0];
  const { way } = goal.arrival;
  // A goal with a side of its own is come round to as well.
  const swung = ending <= 1e-3 ? outward : way ? turnTowards(outward, way, 1 - Math.exp(-0.45 * ending * seconds))
    : add(scale(flat, Math.cos(raised)), scale(axis, Math.sin(raised)));

  // Small steps from where the camera is, never from the goal: that may be too far away to be exact.
  const change = left * Math.expm1((-speed / left) * seconds);
  let step = add(scale(outward, change), scale(drift, seconds));
  if (swung !== outward) step = add(step, scale(sub(swung, outward), left + change));
  let position = move(flight.position, step);
  if (start) position = holdOutside(position, start);

  const away = Math.acos(Math.min(1, Math.max(-1, dot(flight.forward, look))));
  const turning = turnRate(away, flight.turning ?? 0, seconds);
  const turn = 1 - Math.exp(-1.8 * seconds);
  const forward = normalize(turnTowards(flight.forward, look, Math.min(1, (turning * seconds) / Math.max(away, 1e-9)), flight.up));
  const leaning = normalize(sub(flight.up, scale(forward, dot(flight.up, forward))));
  const upright = sub(axis, scale(forward, dot(axis, forward)));
  const up = ending > 1e-3 && length(upright) > 1e-3 ? normalize(turnTowards(leaning, normalize(upright), turn * ending)) : leaning;
  const right = normalize(cross(forward, up));
  return {
    flight: { ...flight, position: rebase(position), velocity: add(scale(ahead, speed), drift), forward, right, up: cross(right, forward), turning },
    arrived: Math.abs(Math.log(left / stop)) < 0.01 && dot(forward, goal.arrival.aim ? look : ahead) > FACING && (way ? Math.acos(Math.min(1, dot(outward, way))) < 0.005 : Math.abs(wantedElevation - elevation) < 0.005),
  };
}

/** The turn from one view to another: its angle, and its axis, twice the sine of the angle long. */
function between(from: Axes, to: Axes) {
  const pairs = [[from.up, to.up], [from.right, to.right], [from.forward, to.forward]] as const;
  const twist = pairs.reduce<Vec3>((sum, [a, b]) => add(sum, cross(a, b)), [0, 0, 0]);
  const cosine = (pairs.reduce((sum, [a, b]) => sum + dot(a, b), 0) - 1) / 2;
  // The sine keeps tiny angles exact, where the cosine alone would lose them.
  return { pairs, twist, cosine, angle: Math.atan2(length(twist) / 2, cosine) };
}

export const angleBetween = (from: Axes, to: Axes): number => between(from, to).angle;

/**
 * One step of swinging a view round to another, as one turn about a single axis, so that forward and up arrive together.
 * turning: how fast it was turning, in radians per second.
 */
export function swingView(view: Axes, to: Axes, turning: number, seconds: number): { view: Axes; turning: number; aligned: boolean } {
  const { pairs, twist, cosine, angle: away } = between(view, to);
  const rate = turnRate(away, turning, seconds), angle = rate * seconds;
  if (away - angle < ALIGNED) return { view: to, turning: rate, aligned: true };
  let axis = twist;
  if (cosine < -0.9) {
    // Nearly opposite, the twist fades to nothing. Old and new directions added together still lie along the axis.
    // Up comes first, so that from straight behind the view swings round level.
    const sums = pairs.map(([a, b]) => add(a, b));
    axis = sums.reduce((best, sum) => (length(sum) > length(best) + 1e-6 ? sum : best));
    if (dot(axis, twist) < 0) axis = scale(axis, -1);
  }
  const n = normalize(axis), c = Math.cos(angle), s = Math.sin(angle);
  const rotate = (v: Vec3) => add(add(scale(v, c), scale(cross(n, v), s)), scale(n, dot(n, v) * (1 - c)));
  const turned = { right: rotate(view.right), up: rotate(view.up), forward: rotate(view.forward) };
  return { view: turnView(turned, [0, 0, 0]), turning: rate, aligned: false };
}

/** Hands the controls to the player without a jolt. space: the room that sets the pace of free flight here. */
export const takeOver = (flight: Flight, space: number): Flight =>
  ({ ...flight, drive: scale(flight.velocity, 1 / (SPEED * space)), turning: 0 });
