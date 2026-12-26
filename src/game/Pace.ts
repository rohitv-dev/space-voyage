/** The pace of free flight: the metres of room around the camera, which its speed goes by. */
import type { Flight } from '../flight/flight';
import { displacement } from '../space/frames';
import { MEGAPARSEC } from '../space/units';
import { dot, length, normalize, type Vec3 } from '../space/vec3';
import type { Score } from '../world/cells';
import { smooth } from '../space/smooth';
import { nearest, room } from '../world/nearest';
import { runawayTrail } from '../world/runaway';
import type { Space } from '../world/space';
import type { Place } from '../world/types';
import type { Visits } from './Visits';

/** Megaparsecs per second at most, so that the emptiest places stay under control. */
export const LIMIT = 60;
/**
 * Imagined galaxies slow free flight too, by leaving room for it, in units of their distance. The nearest, whichever
 * way it lies, sets the cruising pace, at ASIDE. One in the way brakes harder, down to AHEAD. So the player can stop
 * at any, and the rest streak past.
 */
const AHEAD = 2.5, ASIDE = 30;
/** No galaxy this far away, in megaparsecs, can leave less room than this. A hair under, against rounding. */
const leastRoom = (distance: number) => distance * Math.min(AHEAD, ASIDE) * (1 - 1e-6);
/** Seconds for the cruising pace to follow, both ways. Slow, or it would swing as galaxies come and go beside the way. */
const CRUISE = 3;
/**
 * A galaxy is in the way if the line of flight misses its middle by little: so many of its radii, and such a share of
 * its distance, for aim that is not exact. Wholly in the way within the first of each pair, not at all beyond the second.
 */
const MISS_RADII = [1, 2] as const, MISS_SHARE = [0.002, 0.006] as const;
/**
 * Cosines of the angles from the way of flight at which a galaxy counts as aside, and as ahead, for a player who has
 * let go: more generous, so that the ship still stops before one it only roughly heads at.
 */
const CONE = [0.985, 0.9985] as const;
/**
 * A visited galaxy sets the pace whichever way the ship flies within the first of these, in its radii. Beyond the second
 * it does so only in the way: aside or behind, it leaves as much more room as ASIDE says. Without this the ship would
 * brake at every galaxy it passes. The places that are always there follow the same rule, by their room, in REAL_RADIUS.
 */
const ABOUT = [2, 8] as const;
/**
 * One radius for every place that is always there, that of the largest (the empty voids do not count). The nearest of
 * them changes where two leave equal room, so with one radius the pace does not jump there. And it is more than the
 * Milky Way's, so that all in and near that is slow whichever way the ship flies. Named, not computed, so that a new
 * place cannot change the pace unnoticed: world.test.ts fails if one is larger.
 */
export const REAL_RADIUS = runawayTrail.radius;
/** Seconds for the pace to follow, when it falls and when it rises. */
const PACE_FALLS = 0.12, PACE_RISES = 0.8;
/**
 * The fastest, as a difference of logarithms per second, that the pace falls. A galaxy that comes into the way, or one
 * roughly ahead when the keys are let go, counts at once, and the ship would jolt.
 */
const PACE_BRAKES = 6;
/** The most, as a difference of logarithms, that the pace counts as behind when it rises: recovering is then no jerk. */
const MOST_BEHIND = 3;

/**
 * 0..1, how much a galaxy is in the way: along the line of flight and at a distance from the camera, both in the unit
 * of its radius. wide: those roughly ahead count too.
 */
function aheadOf(along: number, distance: number, radius: number, wide: boolean): number {
  if (along <= 0) return 0;
  const miss = Math.sqrt(Math.max(0, distance * distance - along * along));
  const inner = MISS_RADII[0] * radius + MISS_SHARE[0] * distance, outer = MISS_RADII[1] * radius + MISS_SHARE[1] * distance;
  return Math.max(1 - smooth(inner, outer, miss), wide ? smooth(...CONE, along / distance) : 0);
}

export class Pace {
  /** Metres of room that set the pace of free flight. */
  room = 0;
  /** Metres of room that the galaxies about leave, whichever way the ship flies, following slowly. */
  private cruise = 0;
  /**
   * Seconds since the pace was measured afresh, counted from when the galaxies' cells have come. What was measured
   * before that may be far off, so the cruising pace follows the faster the younger it is.
   */
  private age = 0;
  /** Set when the camera has been put somewhere, until the pace is measured there. */
  stale = false;

  /** real: the places that are always there. */
  constructor(
    private readonly ship: { readonly flight: Flight },
    private readonly space: Space,
    private readonly real: readonly Place[],
    private readonly visits: Visits,
    private readonly lone: { readonly place?: Place },
    private readonly cloud: { readonly place?: Place },
  ) {}

  /**
   * Metres of room around the camera, which set the pace of free flight, all at once. stopping: an automatic flight is
   * ending, so go by the way it was moving: the player may be looking elsewhere.
   */
  measureRoom(stopping = false): number {
    this.cruise = this.openRoom();
    this.age = 0;
    this.stale = false;
    return this.slowed(this.inTheWay(Math.min(this.realRoom(true, stopping), this.cruise), true, stopping), true, stopping);
  }

  /**
   * The room that the places which are always there leave. From afar, one that is not in the way leaves more. By its
   * own room, not by any galaxy's distance, so that a place far out from its galaxy, as RBH-1 is, keeps its slow pace.
   * wide: as in inTheWay, or left out to count no aim.
   */
  private realRoom(wide?: boolean, stopping = false): number {
    const { position } = this.ship.flight, place = nearest(this.real, position), own = room(place, position);
    return Math.min(this.counted(own, own, place, REAL_RADIUS, wide, stopping), LIMIT * MEGAPARSEC);
  }

  /** The way of flight, or of the view at rest. stopping: as in measureRoom. */
  private way(stopping: boolean): Vec3 {
    const { velocity, drive, forward } = this.ship.flight;
    const moving = stopping ? length(velocity) > 0 : length(drive) > 0.05;
    return moving ? normalize(velocity) : forward;
  }

  /**
   * The room own of a place, as it counts from off metres away, by ABOUT and radius: more if it is neither near nor in
   * the way. wide: as in inTheWay, or left out to count no aim, as if it were not in the way.
   */
  private counted(own: number, off: number, place: Place, radius: number, wide?: boolean, stopping = false): number {
    const away = smooth(...ABOUT, off / radius);
    if (!away) return own;
    let ahead = 0;
    if (wide !== undefined) {
      const to = displacement(this.ship.flight.position, place.position);
      ahead = aheadOf(dot(to, this.way(stopping)), length(to), radius, wide);
    }
    return own * ASIDE ** (away * (1 - ahead));
  }

  /** The room that the nearest imagined galaxy leaves, whichever way it lies. Real places are left out: they do not lag. */
  private openRoom(): number {
    const score: Score = (_x, _y, _z, distance, data, start) => Math.max(distance, data[start + 4]) * ASIDE;
    return this.leastByGalaxies(LIMIT * MEGAPARSEC, score, (distance) => distance * ASIDE * (1 - 1e-6));
  }

  /**
   * The least of pace and the room that the galaxies in the way leave. wide: the player is not steering at anything, so
   * count those roughly ahead too.
   */
  private inTheWay(pace: number, wide: boolean, stopping = false): number {
    const [a, b, c] = this.way(stopping);
    const score: Score = (x, y, z, distance, data, start) => {
      const radius = data[start + 4], ahead = aheadOf(x * a + y * b + z * c, distance, radius, wide);
      return ahead ? Math.max(distance, radius) * Math.exp(Math.log(ASIDE) + Math.log(AHEAD / ASIDE) * ahead) : Infinity;
    };
    return this.leastByGalaxies(pace, score, leastRoom);
  }

  /** The least of pace, in metres, and what any imagined galaxy scores, in megaparsecs. atLeast: see CellStream.find. */
  private leastByGalaxies(pace: number, score: Score, atLeast: (distance: number) => number): number {
    for (const { stream, at } of this.space.streamsOf('galaxy')) {
      // Only a galaxy that leaves less room matters. A hair over, so that rounding loses none.
      const galaxy = stream.find(at, true, score, atLeast, (pace / MEGAPARSEC) * (1 + 1e-6));
      if (galaxy) pace = Math.min(pace, score(...galaxy.offset, galaxy.distance, galaxy.values, 0) * MEGAPARSEC);
    }
    return pace;
  }

  /**
   * The room with the visited places counted. Each counts by how far it has taken over, evenly in ratios. A galaxy
   * counts in full only near it or in the way, by wide and stopping as in realRoom, and so does its black hole.
   */
  private slowed(pace: number, wide?: boolean, stopping = false): number {
    const { position } = this.ship.flight;
    // A lone hole counts only close by, where its room is small.
    // An imagined nebula likewise.
    let open = pace;
    for (const one of [this.lone.place, this.cloud.place]) if (one) open = Math.min(open, room(one, position));
    return this.visits.list.reduce((least, { place, within, paced, kind }) => [place, ...within].reduce((low, one) => {
      let own = room(one, position);
      if (kind === 'galaxy') own = this.counted(own, length(displacement(place.position, position)), place, place.radius, wide, stopping);
      return own < pace ? Math.min(low, pace * (own / pace) ** paced) : low;
    }, least), open);
  }

  /** The room, following with a short delay, so that passing galaxies cause no jerks. Real places count at once. */
  updateRoom(seconds: number, wide: boolean): void {
    // A settle that the game overtook has measured nothing, and the pace is still that of the place left.
    if (this.stale) this.room = this.measureRoom();
    if (this.age || this.space.galaxies.filled) this.age += seconds;
    const follow = this.age ? 1 - Math.exp(-seconds / Math.min(CRUISE, this.age)) : 1;
    this.cruise *= (this.openRoom() / this.cruise) ** follow;
    const now = this.slowed(this.inTheWay(Math.min(this.realRoom(wide), this.cruise), wide), wide);
    const change = Math.min(MOST_BEHIND, Math.log(now / this.room));
    const eased = change * (1 - Math.exp(-seconds / (change < 0 ? PACE_FALLS : PACE_RISES)));
    const limited = Math.max(-PACE_BRAKES * seconds, eased);
    // At once, so with no aim counted: turning at a place would brake within a frame.
    this.room = Math.min(this.room * Math.exp(limited), this.slowed(this.realRoom()));
  }
}
