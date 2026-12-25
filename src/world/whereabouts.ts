import { displacement, type Position } from '../space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../space/units';
import { length } from '../space/vec3';
import { COMPANION_REACH } from './galaxyShape';
import { room } from './nearest';
import { PLANET_SEEN } from './orbiting';
import type { Space } from './space';
import type { Place } from './types';

/** How far a solid thing names the camera's surroundings. */
const REACH = 3 * LIGHT_YEAR;
/** And a galaxy, in its radii. */
const AROUND = 1.2;
/** The place named holds on until the camera is this much further, and a rival must be this much nearer. */
const HOLD = 1.05;
/** A ring galaxy far off, placed by hand in its remote part of the universe, names nothing past this many of its radii. */
const REMOTE = 100;

/** A pulsar's cloud names the surroundings throughout, and from a little beyond where a flight to it ends. */
const windReach = ({ wind, arrival, radius }: Place) => Math.max(2 * wind!.cloud.half * LIGHT_YEAR, 1.5 * arrival.distance * radius);

interface Kind {
  readonly is: (place: Place) => boolean;
  /** How far from its middle it can be where the camera is, in metres. */
  readonly limit: (place: Place) => number;
  /** The lowest wins. */
  readonly rank: (place: Place, at: Position, distance: number) => number;
}

/** In order: what names the camera's surroundings first comes first. */
const KINDS: readonly Kind[] = [
  { is: (p) => !!(p.body || p.blackHole || p.neutronStar || p.moonlet || p.pair), limit: (p) => (p.wind ? windReach(p) : REACH), rank: room },
  // Among its stars, and from a little beyond where a flight to it ends.
  { is: (p) => !!p.cluster, limit: (p) => 1.5 * p.arrival.distance * p.radius, rank: (p, _, distance) => distance / p.radius },
  // Inside a nebula, and from a little beyond where a flight to it ends.
  { is: (p) => !!p.nebula, limit: (p) => 1.5 * p.arrival.distance * p.radius, rank: (p, _, distance) => distance / p.radius },
  // Near a companion, though also inside its larger neighbour.
  { is: (p) => p.galaxy?.host !== undefined, limit: (p) => COMPANION_REACH * p.radius, rank: (p, _, distance) => distance / p.radius },
  { is: (p) => !!p.galaxy, limit: (p) => AROUND * p.radius, rank: (p, _, distance) => distance / p.radius },
  { is: (p) => !!p.empty, limit: (p) => p.radius, rank: (p, _, distance) => distance / p.radius },
  // Otherwise the nearest galaxy, however far.
  { is: (p) => !!p.galaxy, limit: (p) => (p.galaxy!.wheel ? REMOTE * p.radius : Infinity), rank: (_, __, distance) => distance },
];

/**
 * The place to name on the label. Not nearest(): that sets the pace of flight, and passes over empty regions.
 * before: the place named last, which keeps its claim for a little, unless it is gone.
 */
export function whereabouts(places: readonly Place[], at: Position, before?: Place): Place {
  for (const { is, limit, rank } of KINDS) {
    let best: Place | undefined, least = Infinity;
    for (const place of places) {
      if (!is(place)) continue;
      const distance = length(displacement(place.position, at)), held = place === before;
      if (distance > limit(place) * (held ? HOLD : 1) || (place.orbit && distance > PLANET_SEEN)) continue;
      // A lone hole, one inside a cloud and a star of a pair say nothing from beyond their speaksWithin.
      if (place.speaksWithin && (place.unseen || place.body || place.shrouded) && distance > place.speaksWithin) continue;
      const value = rank(place, at, distance) / (held ? HOLD : 1);
      if (value < least) { least = value; best = place; }
    }
    if (best) return best;
  }
  return before ?? places[0];
}

export interface NearestGalaxy {
  readonly metres: number;
  readonly imagined: boolean;
}

/** A hair under the distance itself, against rounding. */
const leastDistance = (distance: number) => distance * (1 - 1e-6);

/** The galaxy nearest to the camera, real or drawn from the cells around it. */
export function nearestGalaxy(space: Space, places: readonly Place[], at: Position): NearestGalaxy {
  let metres = Infinity, imagined = false;
  for (const place of places) {
    if (place.galaxy && place.origin !== 'imagined') metres = Math.min(metres, length(displacement(place.position, at)));
  }
  for (const { stream, at: from } of space.streamsOf('galaxy')) {
    const found = stream.find(from, false, (_x, _y, _z, distance) => distance, leastDistance);
    if (found && found.distance * MEGAPARSEC < metres) {
      metres = found.distance * MEGAPARSEC;
      imagined = found.id.from === 'cells';
    }
  }
  return { metres, imagined };
}
