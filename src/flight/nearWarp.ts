/**
 * A warp within a planetary system: a true and very fast flight, so that the sky stays in place and what is on the way
 * is passed. Pure maths: where the camera is at each moment of it.
 */
import { displacement, move, rebase } from '../space/frames';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { smooth } from '../space/smooth';
import { FLOOR, nearest, room } from '../world/nearest';
import { sidesOf } from '../world/directions';
import { UP, type Place } from '../world/types';
import { holdOutside, type Flight } from './flight';
import { arrivalAt, arrivalFrom, OUT, sight, turnTowards } from './flyTo';
import { NEAR_FLIGHT } from './warpJump';

/**
 * The most the side it comes from swings round on the way, in radians: the sky turns no more than gently. A goal with a
 * side of its own is swung to all the way, and the flight lasts as much longer, up to the most.
 */
const SWING = Math.PI / 3, LONGEST = 2;
/**
 * The shares of the flight between which the side swings round. The swing moves the camera by a lot while the goal is
 * far, so with a body to get past by the start it waits until that is passed, but no later than the second.
 */
const SWINGS_FROM = 0.1, SWINGS_LATEST = 0.3, SWUNG = 0.95;
/** The share of the flight over which it picks up. It does not slow down again. */
const EASE_IN = 0.25;
/** Points along the way at which a path is tried for something solid. The stretches between are tried too. */
const TRIED = 600;
/** How far aside it may stand to clear a body, in the body's limits: the first that does is taken. */
const ASIDE = [2, 3, 4.5, 7];
/** The bodies stood aside from at most. holdOutside holds the camera off any other. */
const ROUNDED = 2;

/** Whether the goal is reached this way: in the same system, and a solid thing with a size. */
export function canWarpNear(from: Flight, goal: Place): boolean {
  if (!goal.closest || !(goal.body || goal.moonlet || goal.neutronStar || goal.blackHole)) return false;
  return length(displacement(from.position, goal.position)) <= OUT;
}

/** A solid body by the way: its middle as seen from the goal, and the distance from there that the camera is held at. */
interface Solid { readonly at: Vec3; readonly held: number }

/** One body stood aside from: which way, how far at most, and how far along the way it is. */
interface Bump { readonly way: Vec3; readonly size: number; readonly along: number }

/**
 * How far aside, 0..1, having gone `gone` with `left` to go: widest abreast of the body, and exactly 0 at both ends.
 * Measured from the nearer end. From the goal it leaves by the square, so that the view has come straight again
 * before the goal is near.
 */
function aside({ along }: Bump, gone: number, left: number): number {
  const way = gone + left, fromStart = along < way / 2;
  const x = fromStart ? gone : left, at = fromStart ? along : way - along;
  const rise = (x / at) * Math.exp(1 - x / at);
  return (fromStart ? rise : rise * rise) * (1 - smooth(at, way, x));
}

/** v turned about the unit axis n. */
const turned = (v: Vec3, n: Vec3, angle: number): Vec3 =>
  add(add(scale(v, Math.cos(angle)), scale(cross(n, v), Math.sin(angle))), scale(n, dot(n, v) * (1 - Math.cos(angle))));

/**
 * How the side the camera is on comes round: from `first`, as seen from the goal, to `to`, by `turn` radians about
 * `axis`. That is as far towards where arrivalAt ends, a lit side or the goal's own, as is allowed. angle: all the way
 * there. side: which way round, if that is straight opposite.
 */
function swingOf(from: Flight, goal: Place) {
  const arrival = arrivalAt(goal, from);
  const first = normalize(displacement(goal.position, from.position)), wanted = normalize(displacement(goal.position, arrival.position));
  const angle = Math.atan2(length(cross(first, wanted)), dot(first, wanted));
  // Not by the camera's view, which lining up turns by what is worked out here.
  const pole = goal.axis ?? UP, side = length(cross(first, pole)) > 0.1 ? pole : sidesOf(first)[0];
  const share = goal.arrival.way ? 1 : Math.min(1, SWING / Math.max(angle, 1e-9));
  const to = share === 1 ? wanted : turnTowards(first, wanted, share, side);
  const axis = normalize(cross(first, turnTowards(first, to, 0.5, side)));
  return { arrival, first, to, axis, turn: angle * share, angle, side };
}

/** Which way is up on leaving, for the swing on the way to bring it to the arrival's up. */
export function leavingUp(from: Flight, goal: Place): Vec3 {
  const { arrival, axis, turn } = swingOf(from, goal);
  return turned(arrival.up, axis, -turn);
}

/** A flight within a system. */
export interface NearPath {
  /** Seconds until it is at its end. */
  readonly lasts: number;
  /** Where the camera is, by seconds from its start. */
  at(seconds: number): Flight;
}

/** The flight from where the camera is to the goal. */
export function nearPath(from: Flight, goal: Place, places: readonly Place[]): NearPath {
  const offset = displacement(goal.position, from.position), start = length(offset), stop = goal.arrival.distance * goal.radius;
  const swing = swingOf(from, goal), { first, side } = swing, span = start - stop;
  const own = !!goal.arrival.way;
  const lasts = NEAR_FLIGHT * (own ? Math.min(LONGEST, Math.max(1, swing.angle / SWING)) : 1);
  // The scales of leaving and of arriving, as shares of the whole way: the room to what is nearest at the start, as the
  // game measures it, and what will be left to the goal at the end.
  const share = (metres: number) => Math.min(1, metres / Math.abs(span) || 1);
  const leaving = share(room(nearest(places, from.position), from.position));
  const arriving = share(Math.max(goal.arrival.distance - goal.closest, FLOOR) * goal.radius);
  // Steep enough that the distance changes by ratio at both ends, and never flatter than about a steady speed.
  const steep = Math.max(1, -Math.log(leaving * arriving) / 2);
  const g = Math.sqrt(leaving), h = Math.sqrt(arriving);

  let swings = SWINGS_FROM;
  /** Where it is on the way, t of the way through from 0 to 1, coming to the side `to`: as if nothing were in it. */
  const straight = (t: number, to: Vec3) => {
    const u = (t < EASE_IN ? (t * t) / (2 * EASE_IN) : t - EASE_IN / 2) / (1 - EASE_IN / 2);
    const g1 = g * Math.expm1(steep * u), h1 = h * Math.expm1(steep * (1 - u)), whole = g1 + h1;
    const swung = smooth(swings, SWUNG, t), away = turnTowards(first, to, swung, side);
    const gone = (Math.abs(span) * g1) / whole, left = (Math.abs(span) * h1) / whole;
    // Small steps from the start while near it, and from the goal while near that, to be exact at both.
    const fromStart = g1 < h1, by = (-span * g1) / whole;
    const distance = fromStart ? start + by : stop + (span * h1) / whole;
    return { swung, away, distance, gone, left, fromStart, by };
  };
  /** The same standing aside: where that is from the goal. */
  const place = (t: number, to: Vec3, bumps: readonly Bump[]) => {
    const on = straight(t, to);
    const off = bumps.reduce<Vec3>((sum, bump) => add(sum, scale(bump.way, bump.size * aside(bump, on.gone, on.left))), [0, 0, 0]);
    return { ...on, off, rel: add(scale(on.away, on.distance), off) };
  };

  const solids: readonly Solid[] = places.filter((one) => one !== goal && one.closest && !one.trail)
    .map((one) => ({ at: displacement(goal.position, one.position), held: one.radius * one.closest }));
  /**
   * The bodies that a path runs into, in the order met: how far along it comes nearest, and which way from the middle
   * that is. worst: the least of its distance from a body as a share of what it should keep.
   */
  const tried = (to: Vec3, bumps: readonly Bump[]) => {
    const points = Array.from({ length: TRIED + 1 }, (_, i) => place(i / TRIED, to, bumps));
    const hits: { solid: Solid; along: number; out: Vec3 }[] = [];
    let worst = Infinity;
    const reach = points.reduce((most, { rel }) => Math.max(most, length(rel)), 0);
    for (const solid of solids) {
      if (length(solid.at) - 1.02 * solid.held > reach) continue; // further off than the path ever is
      // A little clear of its limit, but no more than where the flight itself begins and ends.
      const keep = Math.min(1.02 * solid.held, length(sub(points[0].rel, solid.at)), length(sub(points[TRIED].rel, solid.at))) * (1 - 1e-9);
      let least = Infinity, along = 0, out: Vec3 = [0, 0, 0];
      for (let i = 1; i <= TRIED; i++) {
        const a = points[i - 1], b = points[i], stretch = sub(b.rel, a.rel);
        const share = Math.min(1, Math.max(0, dot(sub(solid.at, a.rel), stretch) / dot(stretch, stretch) || 0));
        const offset = sub(add(a.rel, scale(stretch, share)), solid.at), distance = length(offset);
        if (distance < least) { least = distance; out = offset; along = a.gone + (b.gone - a.gone) * share; }
      }
      worst = Math.min(worst, least / keep);
      if (least < keep) hits.push({ solid, along, out });
    }
    return { hits: hits.sort((a, b) => a.along - b.along), worst };
  };

  /** Ways to stand aside from what the straight path runs into. Each is tried on each side, the nearest side first. */
  const round = (hits: ReturnType<typeof tried>['hits']): Bump[][] => {
    const across = (v: Vec3) => sub(v, scale(first, dot(v, first)));
    const ways = hits.slice(0, ROUNDED).map(({ solid, along, out }) => {
      const way = across(out);
      // Right through the middle there is no side of its own: to the camera's right.
      const n = normalize(length(way) > 0.05 * solid.held ? way : across(from.right));
      const whole = Math.abs(span);
      return { n, held: solid.held, along: Math.min(Math.max(along, solid.held), Math.max(whole - solid.held, whole / 2)) };
    });
    return ASIDE.flatMap((far) => [0, 1, -1, 2].map((quarter) => ways.map(({ n, held, along }) => {
      const turned = cross(first, n);
      const way = quarter === 0 ? n : quarter === 2 ? scale(n, -1) : scale(turned, quarter);
      return { way, size: far * held, along };
    })));
  };

  // The last body in the way that is nearer the start than the goal.
  const early = tried(first, []).hits.filter(({ along }) => along < Math.abs(span) / 2).at(-1);
  if (early) {
    while (swings < SWINGS_LATEST && straight(swings, first).gone < 10 * Math.max(early.along, early.solid.held)) swings += 0.01;
  }
  // Come round to the side that arrivalAt picks, going round what is in the way. Where that is only a lit one, and no
  // way round clears it, stay on the side it came from: a goal's own side is kept to. Failing all, the clearest, and
  // holdOutside does the rest.
  let chosen: { to: Vec3; bumps: readonly Bump[]; worst: number } = { to: swing.to, bumps: [], worst: -1 };
  search: for (const to of own ? [swing.to] : [swing.to, first]) {
    const bare = tried(to, []);
    for (const bumps of bare.hits.length ? round(bare.hits) : [[]]) {
      const { worst } = bumps.length ? tried(to, bumps) : bare;
      if (worst > chosen.worst) chosen = { to, bumps, worst };
      if (worst >= 1) break search;
    }
  }
  const { to, bumps } = chosen;
  const end = own ? swing.arrival : arrivalFrom(goal, to, from.fov);
  const turn = to === first ? 0 : swing.turn;
  // The arrival's up as it would be before the swing: up eases to that, and is carried round with the side.
  const upright = turned(end.up, swing.axis, -turn);
  const held = (position: Flight['position']) => places.reduce((at, one) => (one.trail ? at : holdOutside(at, one)), position);

  const at = (seconds: number): Flight => {
    const t = Math.max(0, seconds / lasts);
    if (t >= 1) return end;
    const { swung, away, distance, off, rel, fromStart, by } = place(t, to, bumps);
    const position = rebase(fromStart
      ? move(from.position, add(add(scale(first, by), scale(sub(away, first), distance)), off))
      : move(goal.position, rel));
    // Facing the goal, and towards the end what the arrival looks at: as seen from its end all along, as from the true
    // distance it would swing round only in the last instant.
    const toGoal = normalize(scale(rel, -1));
    const facing = turnTowards(toGoal, sight(goal, scale(away, stop)), smooth(0.3, 1, t), from.up);
    const forward = normalize(turnTowards(from.forward, facing, smooth(0, 0.25, t), from.up));
    const leaning = turned(turnTowards(from.up, upright, smooth(0, 1, t), from.forward), swing.axis, turn * swung);
    const up = normalize(sub(leaning, scale(forward, dot(leaning, forward))));
    return { position: held(position), velocity: [0, 0, 0], drive: [0, 0, 0], forward, up, right: cross(forward, up), fov: from.fov, turning: 0 };
  };
  return { lasts, at };
}
