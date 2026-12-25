import { displacement, move, rebase, type Position } from '../space/frames';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { UP, type Place } from '../world/types';
import { sidesOf } from '../world/directions';
import { LIGHT_YEAR } from '../space/units';
import { holdOutside, SPEED, turnView, type Axes, type Flight } from './flight';
import { FASTEST, warpSpeed } from './warp';

/**
 * Seconds to pick up speed, and how much of it the ship has when facing away from the goal and from which cosine that
 * grows. Out of the system it sets off sooner, or nothing in view would move for long after the turn.
 */
const NEAR = { ease: 0.9, least: 0.15, from: 0.5 }, FAR = { ease: 0.6, least: 0.3, from: 0 };
/** A goal further than this is out of the system. */
const OUT = 0.1 * LIGHT_YEAR;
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
  /** For a flight out of the system: metres, the size of what is being left. */
  readonly leap?: number;
  /** The place being left, if any. Its distance sets the pace of leaving. */
  readonly start?: Place;
  /** Something worth looking back at once it can be seen whole: the galaxy being left. */
  readonly behind?: Place;
  /** Bodies ahead, to go round any that comes to stand in the straight way. */
  readonly round?: readonly Round[];
  /** The way round the place being left, where that stands in the way. */
  readonly around?: Around;
}

/** A body ahead where the flight began: metres along the way from abreast of it to there (less than 0), and to the arrival. */
interface Round { readonly body: Place; readonly from: number; readonly to: number }

/** The way round a body being left, as it was where the flight began. */
interface Around {
  /** As Round's. */
  readonly from: number;
  /** From the middle of the body to the camera, and square to that, the side to go round by. Both unit vectors. */
  readonly out: Vec3;
  readonly side: Vec3;
  /** Metres from the middle: at the beginning, and the least on the way. */
  readonly height: number;
  readonly floor: number;
  /** How far above the floor it already follows the straight flight's height again, less half of SOFT. */
  readonly lift: number;
  /** Metres of the straight flight in which to get round. */
  readonly span: number;
}

/** A way round keeps this many held radii from the middle of a body, less half of SOFT at most. */
const CLEAR = 1.15, SOFT = 0.15;
/** Seconds to move across, so that a planet that sweeps through the way does not jolt the camera. */
const SWERVE = 0.25;
/** And never fewer than this, even at a body, or the camera would jump. */
const SOONEST = 0.08;

/**
 * Every body ahead but the goal and the start, which has a way round of its own. Not only those in the way now:
 * as the goal takes the camera along, a planet can come into it.
 */
function roundAbout(flight: Flight, goal: Place, places: readonly Place[], start?: Place): Round[] {
  const way = displacement(flight.position, goal.position), far = length(way), u = scale(way, 1 / far);
  return places.flatMap((body) => {
    if (!body.body || body === goal || body === start) return [];
    const from = dot(displacement(body.position, flight.position), u), to = from + far - goal.arrival.distance * goal.radius;
    return from < -body.radius * body.closest && to > 0 ? [{ body, from, to }] : [];
  });
}

/** 0 up to 0, then x less half of soft, with no sudden change of slope or bend between. */
const above = (x: number, soft: number) =>
  (x <= 0 ? 0 : x < soft ? (x / soft) ** 3 * (soft - x / 2) : x - soft / 2);

/** A way round the body being left, only if the straight flight would run into it. */
function roundStart(flight: Flight, goal: Place, start?: Place): Around | undefined {
  if (!start?.body) return undefined;
  const offset = displacement(start.position, flight.position), way = displacement(flight.position, goal.position);
  const u = normalize(way), from = dot(offset, u), miss = length(sub(offset, scale(u, from)));
  const held = start.radius * start.closest, travel = length(way) - goal.arrival.distance * goal.radius;
  if (from >= 0 || miss >= held || travel <= -from - Math.sqrt(held * held - miss * miss)) return undefined;
  const height = length(offset), out = scale(offset, 1 / height), square = sub(u, scale(out, dot(u, out)));
  // Exactly in line, any side will do, but it has to be the same one all the way.
  const side = length(square) > 1e-6 ? normalize(square) : sidesOf(out)[0];
  // Where there is room, begin level with the camera and level off below, so that one on its way down is not stopped short.
  const half = (SOFT / 2) * held, lift = height >= held + half ? half : 0;
  const floor = lift ? Math.max(held, Math.min(CLEAR * held, height - half)) : height;
  return { from, out, side, height, floor, lift, span: Math.min(travel, Math.max(-2 * from, 4 * floor)) };
}

/**
 * How far aside of the straight flight the camera is, going round the body it is leaving. It may begin right at the
 * closest distance and head for the middle, where no push square to the way is quick enough. So it swings round the
 * body instead, never lower than the floor, and joins the straight flight once past, or at the latest on arriving. at:
 * on the straight flight.
 */
function circle({ from, out, side, height, floor, lift, span }: Around, body: Place, goal: Place, at: Position): Vec3 {
  const offset = displacement(body.position, at), held = body.radius * body.closest, soft = SOFT * held;
  const target = displacement(body.position, goal.position), stop = goal.arrival.distance * goal.radius;
  // The way from where the flight began: from close by the goal, the way to it would swing about.
  const u = normalize(sub(target, scale(out, height)));
  const along = dot(offset, u), gone = along - from, joined = smooth(span, 2 * span, gone);
  // Wholly round until the body is behind, however near to it the goal is.
  const room = Math.max(length(target) - stop - (CLEAR + SOFT) * held, soft);
  const arriving = smooth(0, room, length(displacement(at, goal.position)) - stop);
  if (joined === 1 || !arriving) return [0, 0, 0];
  const share = smooth(0, span, gone);
  const distance = floor + above(length(offset) - floor + lift, soft);
  let turn = Math.atan2(dot(u, side), dot(u, out));
  if (turn < -Math.PI / 2) turn += 2 * Math.PI; // a goal that has just crossed the line: go on round
  // Short of the straight flight's own side by what it is off the line, taken softly abreast, where that is sudden.
  const angle = share * (turn - Math.atan2(length(sub(offset, scale(u, along))), Math.hypot(along, held)));
  // At first, move as the straight flight does in all but coming down, so that a moving camera keeps its speed.
  const since = sub(offset, scale(out, height)), down = dot(since, out);
  const across = sub(since, scale(out, lift ? down : Math.min(0, down)));
  const round = add(add(scale(out, distance * Math.cos(angle)), scale(side, distance * Math.sin(angle))), scale(across, 1 - share));
  return scale(sub(round, offset), (1 - joined) * arriving);
}

/** Plans a flight from where the camera is. near: the place that sets the pace of free flight there. */
export function planTrip(flight: Flight, goal: Place, near: Place, home?: Place, places: readonly Place[] = []): Trip {
  // A galaxy or trail is flown out of, not away from.
  const start = near === goal || near.galaxy || near.trail ? undefined : near;
  // Look back only when leaving a galaxy for something far outside it.
  const leaves = home && length(displacement(home.position, flight.position)) < home.radius
    && length(displacement(home.position, goal.position)) > 40 * home.radius;
  // The largest thing close by, and never less than the Earth.
  const far = length(displacement(flight.position, goal.position)) > OUT;
  const leap = far ? places.reduce((size, one) => (one.body && length(displacement(one.position, flight.position)) < 100 * one.radius
    ? Math.max(size, one.radius) : size), Math.max(6.4e6, start?.radius ?? 0)) : undefined;
  return { goal, leap, start, behind: leaves ? home : undefined, round: roundAbout(flight, goal, places, start), around: roundStart(flight, goal, start) };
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
 * How far aside of the straight flight the camera is, going round. It swells from nothing where the flight began to its
 * most abreast of a body, and goes again well after, or by the arrival. The straight flight knows nothing of it, so
 * takes no longer. taken: how far aside it was.
 */
function aside(round: readonly Round[], goal: Place, at: Position, taken?: Vec3): Vec3 {
  const way = displacement(at, goal.position), left = length(way), u = scale(way, 1 / left);
  return round.reduce<Vec3>((sum, { body, from, to }) => {
    const offset = displacement(body.position, at), along = dot(offset, u), held = body.radius * body.closest;
    // From the middle of the body, square to the way, also once it is behind: to the camera itself would turn the push
    // forwards on passing. Only a body beyond the goal is measured from the goal.
    const across = add(offset, scale(u, Math.min(left, -along))), off = length(across);
    if (off >= CLEAR * held) return sum;
    let side = off > 1e-3 * held ? scale(across, 1 / off) : sidesOf(u)[0];
    // Where the way goes nearly through the middle, keep to the side taken, or it could flip to and fro.
    const kept = taken && off < 0.25 * held ? sub(taken, scale(u, dot(taken, u))) : undefined;
    if (kept && length(kept) > 0) side = normalize(kept);
    // Far behind, a planet that crosses the way is left alone.
    const share = smooth(from, 0, along) * (1 - smooth(held, Math.max(20 * held, -from), along))
      * smooth(0, to, left - goal.arrival.distance * goal.radius);
    return add(sum, scale(side, share * above(CLEAR * held - dot(across, side), SOFT * held)));
  }, [0, 0, 0]);
}

/**
 * One step of an automatic flight. It turns to face the goal, speeds up, levels out with the goal's equator, then
 * eases to a stop. arrived turns true once it has settled.
 */
export function stepFlyTo(from: Flight, seconds: number, trip: Trip): { flight: Flight; arrived: boolean } {
  // All is worked out for the straight flight, from which a way round stands aside.
  const flight = from.detour ? { ...from, position: move(from.position, scale(from.detour, -1)) } : from;
  const { goal, leap, start, round = [], around } = trip, axis = goal.axis ?? UP;
  const offset = scale(displacement(goal.position, flight.position), 1 / goal.radius);
  const distance = length(offset), left = distance * goal.radius, stop = goal.arrival.distance * goal.radius;
  const outward = scale(offset, 1 / distance), ahead = scale(outward, -1);

  // Speed up gently towards the limit, but obey it at once as it falls.
  // Going round it, by where the camera is: the straight flight may pass through its middle.
  const gone = start ? Math.max(length(displacement(start.position, (around ? from : flight).position)) - 0.6 * start.radius, 0.4 * start.radius) : Infinity;
  const limit = warpSpeed(gone, left, stop, leap), alone = warpSpeed(Infinity, left, stop, leap);
  const pace = leap ? FAR : NEAR;
  // Near the end, the view turns on to what the arrival looks at.
  const near = goal.arrival.aim ? smooth(Math.log(8 * stop), Math.log(1.5 * stop), Math.log(left)) : 0;
  const sought = gaze(trip, flight, ahead);
  const look = near ? normalize(turnTowards(sought, sight(goal, scale(offset, goal.radius)), near, axis)) : sought;
  const setOff = !!trip.behind && length(displacement(trip.behind.position, flight.position)) > trip.behind.radius;
  const facing = sought === ahead && !setOff ? pace.least + (1 - pace.least) * smooth(pace.from, 0.95, dot(flight.forward, ahead)) : 1; // look first, then go, but never brake on turning back from the galaxy behind
  const along = dot(flight.velocity, ahead);
  const share = Math.min(1, Math.max(0, along / limit || 0));
  const speed = limit * (facing < share ? facing : share + (facing - share) * (1 - Math.exp(-seconds / pace.ease)));
  // Left over from steering. Approaching fast, the way to the goal turns with any motion aside, which would feed on itself
  // and throw the camera off the goal: so it dies much sooner then.
  const fade = 1 / 0.35 + 8 * Math.max(0, speed / left - FASTEST);
  const drift = scale(sub(flight.velocity, scale(ahead, along)), Math.exp(-seconds * fade));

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
  if (start && !around) position = holdOutside(position, start);
  let detour: Vec3 | undefined, swerve: Vec3 | undefined;
  if (around || round.length) {
    // Held out as well, should a planet come too fast.
    const straight = position;
    const last = from.detour ?? [0, 0, 0];
    // The way round the start follows the straight flight exactly; only the ways round the others lag.
    const circled = around ? circle(around, start!, goal, position) : [0, 0, 0] as const;
    const others = around && from.detour ? sub(last, circle(around, start!, goal, flight.position)) : last;
    const wanted = aside(round, goal, position, from.detour && others);
    // Quicker when a body is nearly reached: a planet can cross the way late.
    const reach = Math.min(...round.map(({ body }) => length(displacement(body.position, from.position)) - body.radius * body.closest));
    const lag = Math.max(SOONEST, Math.min(SWERVE, Math.max(reach, 0) / (2 * length(flight.velocity)) || 0));
    const across = add(circled, add(others, scale(sub(wanted, others), 1 - Math.exp(-seconds / lag))));
    position = round.reduce((at, { body }) => holdOutside(at, body), move(position, across));
    if (start) position = holdOutside(position, start);
    const by = displacement(straight, position);
    if (by.some(Boolean)) detour = by;
    if (detour || from.detour) swerve = scale(sub(by, last), 1 / seconds);
  }

  const away = Math.acos(Math.min(1, Math.max(-1, dot(flight.forward, look))));
  const turning = turnRate(away, flight.turning ?? 0, seconds);
  const turn = 1 - Math.exp(-1.8 * seconds);
  const forward = normalize(turnTowards(flight.forward, look, Math.min(1, (turning * seconds) / Math.max(away, 1e-9)), flight.up));
  const leaning = normalize(sub(flight.up, scale(forward, dot(flight.up, forward))));
  const upright = sub(axis, scale(forward, dot(axis, forward)));
  const up = ending > 1e-3 && length(upright) > 1e-3 ? normalize(turnTowards(leaning, normalize(upright), turn * ending)) : leaning;
  const right = normalize(cross(forward, up));
  return {
    flight: { ...flight, position: rebase(position), detour, swerve, velocity: add(scale(ahead, speed), drift), forward, right, up: cross(right, forward), turning },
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

/**
 * The flight with the camera's true motion as its velocity, and no longer aside of anything: for whatever takes over
 * from an automatic flight.
 */
export const trueMotion = (flight: Flight): Flight =>
  (flight.swerve ? { ...flight, velocity: add(flight.velocity, flight.swerve), detour: undefined, swerve: undefined } : flight);

/** Hands the controls to the player without a jolt. space: the room that sets the pace of free flight here. */
export const takeOver = (flight: Flight, space: number): Flight =>
  ({ ...flight, drive: scale(flight.velocity, 1 / (SPEED * space)), turning: 0 });
