import { displacement, type Position } from '../space/frames';
import { LIGHT_YEAR } from '../space/units';
import { length } from '../space/vec3';
import { sun } from '../world/handcrafted';
import { isPlace, type Destination } from '../world/types';

export interface Group<T> { readonly title: string; readonly places: readonly T[] }

/** Metres: beyond this, nothing is in our galaxy. */
const FAR = 1e6 * LIGHT_YEAR;
/** And within this, part of our own system. */
const HOME = 0.1 * LIGHT_YEAR;
const TITLES = ['Near Earth and the Sun', 'In our galaxy', 'Far away'] as const;

function titleOf(place: Destination): (typeof TITLES)[number] {
  if (place.galaxy || place.empty || place.catalogue?.kind === 'galaxy') return 'Far away';
  if (isPlace(place) && (place.trail || place.blackHole)) {
    // Every black hole but the galaxy's own.
    return length(displacement(sun.position, place.position)) > FAR ? 'Far away' : 'In our galaxy';
  }
  // The Sun, and what it lights.
  const lit = (place.body?.sun || ('moonlet' in place && place.moonlet)) && length(displacement(sun.position, place.position)) < HOME;
  return place === sun || lit ? 'Near Earth and the Sun' : 'In our galaxy';
}

/** Sorts places into the groups of the list, nearest group first. Empty groups are left out. */
export function groupPlaces<T extends Destination>(places: readonly T[]): Group<T>[] {
  return TITLES.map((title) => ({ title, places: places.filter((place) => titleOf(place) === title) }))
    .filter((group) => group.places.length > 0);
}

/** Metres to a place: to the surface of solid things, and to the middle of what you can fly through. */
export function metresTo(place: Destination, at: Position): number {
  const distance = length(displacement(at, place.position));
  return place.closest > 0 ? Math.max(0, distance - place.radius) : distance;
}
