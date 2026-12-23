import { displacement, type Position } from '../space/frames';
import { length } from '../space/vec3';
import type { Place } from '../world/types';

export interface Group { readonly title: string; readonly places: readonly Place[] }

const TITLES = ['Near Earth and the Sun', 'In our galaxy', 'Far away'] as const;

function titleOf(place: Place): (typeof TITLES)[number] {
  if (place.galaxy || place.empty) return 'Far away';
  return place.body && place.origin !== 'imagined' ? 'Near Earth and the Sun' : 'In our galaxy';
}

/** Sorts places into the groups of the list, nearest group first. Empty groups are left out. */
export function groupPlaces(places: readonly Place[]): Group[] {
  return TITLES.map((title) => ({ title, places: places.filter((place) => titleOf(place) === title) }))
    .filter((group) => group.places.length > 0);
}

/** Metres to a place: to the surface of solid things, and to the middle of what you can fly through. */
export function metresTo(place: Place, at: Position): number {
  const distance = length(displacement(at, place.position));
  return place.closest > 0 ? Math.max(0, distance - place.radius) : distance;
}
