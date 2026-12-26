/** The thing nearest the ship, of all the game knows: what would seem to move first. */
import { displacement, type Position } from '../space/frames';
import { LIGHT_YEAR } from '../space/units';
import { length } from '../space/vec3';
import type { Space } from '../world/space';
import type { Place } from '../world/types';
import { nearestGalaxy } from '../world/whereabouts';

const nounOf = (place: Place) => (place.blackHole ? 'black hole' : place.neutronStar ? 'neutron star'
  : place.body?.kind === 'star' ? 'star' : place.body ? 'world' : undefined);

/** A hair under the distance itself, against rounding. */
const leastDistance = (distance: number) => distance * (1 - 1e-6);

export function nearestThing(space: Space, places: readonly Place[], at: Position): { metres: number; noun: string } {
  let { metres } = nearestGalaxy(space, places, at), noun = 'galaxy';
  const nearer = (distance: number, what: string) => { if (distance < metres) { metres = distance; noun = what; } };
  for (const place of places) {
    const what = nounOf(place);
    if (what) nearer(length(displacement(place.position, at)), what);
  }
  for (const { stream, at: from } of space.streamsOf('star')) {
    const found = stream.find(from, false, (_x, _y, _z, distance) => distance, leastDistance);
    if (found) nearer(found.distance * LIGHT_YEAR, 'star');
  }
  return { metres, noun };
}
