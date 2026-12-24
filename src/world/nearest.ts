import { displacement, type Position } from '../space/frames';
import { length } from '../space/vec3';
import { PLANET_SEEN } from './orbiting';
import { trailRoom } from './runaway';
import type { Place } from './types';

/** Metres of room at a position: how far it is from where flight near this place is held. Never quite 0. */
export function room({ position, radius, closest, trail, moonlet }: Place, at: Position): number {
  if (trail) return trailRoom(trail, position, at);
  const gap = Math.max(length(displacement(position, at)) / radius - closest, 0.15) * radius;
  // Grows steeply beyond its reach, and without a step, so that its planet speaks for it there.
  return moonlet ? gap * Math.max(1, gap / moonlet.within) ** 2 : gap;
}

/** The place that leaves the least room, which sets the pace of flight. Empty regions do not count. */
export function nearest(places: readonly Place[], at: Position): Place {
  let best = places[0], least = Infinity;
  for (const place of places) {
    // A planet too far away to be seen leaves its star to speak for it.
    if (place.empty || (place.orbit && length(displacement(place.position, at)) > PLANET_SEEN)) continue;
    const gap = room(place, at);
    if (gap < least) { least = gap; best = place; }
  }
  return best;
}
