import { displacement, type Position } from '../space/frames';
import { length } from '../space/vec3';
import type { Place } from './types';

/** The place whose surface is closest to a position. */
export function nearest(places: readonly Place[], position: Position): Place {
  let best = places[0], least = Infinity;
  for (const place of places) {
    const gap = length(displacement(place.position, position)) - place.radius;
    if (gap < least) { least = gap; best = place; }
  }
  return best;
}
