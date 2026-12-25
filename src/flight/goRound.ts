/** Going round a body that stands in the way of an automatic flight (flyTo.ts). */
import { displacement, type Position } from '../space/frames';
import { smoother } from '../space/smooth';
import { add, dot, length, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { sidesOf } from '../world/directions';
import type { Place } from '../world/types';
import type { Flight } from './flight';

/** A body ahead where the flight began: metres along the way from abreast of it to there (less than 0), and to the arrival. */
export interface Round { readonly body: Place; readonly from: number; readonly to: number }

/** The way round a body being left, as it was where the flight began. */
export interface Around {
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
export const SWERVE = 0.25;
/** And never fewer than this, even at a body, or the camera would jump. */
export const SOONEST = 0.08;

/**
 * Every body ahead but the goal and the start, which has a way round of its own. Not only those in the way now:
 * as the goal takes the camera along, a planet can come into it.
 */
export function roundAbout(flight: Flight, goal: Place, places: readonly Place[], start?: Place): Round[] {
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
export function roundStart(flight: Flight, goal: Place, start?: Place): Around | undefined {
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
export function circle({ from, out, side, height, floor, lift, span }: Around, body: Place, goal: Place, at: Position): Vec3 {
  const offset = displacement(body.position, at), held = body.radius * body.closest, soft = SOFT * held;
  const target = displacement(body.position, goal.position), stop = goal.arrival.distance * goal.radius;
  // The way from where the flight began: from close by the goal, the way to it would swing about.
  const u = normalize(sub(target, scale(out, height)));
  const along = dot(offset, u), gone = along - from, joined = smoother(span, 2 * span, gone);
  // Wholly round until the body is behind, however near to it the goal is.
  const room = Math.max(length(target) - stop - (CLEAR + SOFT) * held, soft);
  const arriving = smoother(0, room, length(displacement(at, goal.position)) - stop);
  if (joined === 1 || !arriving) return [0, 0, 0];
  const share = smoother(0, span, gone);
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

/**
 * How far aside of the straight flight the camera is, going round. It swells from nothing where the flight began to its
 * most abreast of a body, and goes again well after, or by the arrival. The straight flight knows nothing of it, so
 * takes no longer. taken: how far aside it was.
 */
export function aside(round: readonly Round[], goal: Place, at: Position, taken?: Vec3): Vec3 {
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
    const share = smoother(from, 0, along) * (1 - smoother(held, Math.max(20 * held, -from), along))
      * smoother(0, to, left - goal.arrival.distance * goal.radius);
    return add(sum, scale(side, share * above(CLEAR * held - dot(across, side), SOFT * held)));
  }, [0, 0, 0]);
}
