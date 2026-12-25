import { shots, viewFromShot } from '../src/debug/shots';
import type { FlightInput } from '../src/flight/flight';
import { Voyage } from '../src/game/Voyage';
import { displacement } from '../src/space/frames';
import { MEGAPARSEC } from '../src/space/units';
import { length } from '../src/space/vec3';
import { STRIDE } from '../src/world/cells';
import { cook } from '../src/world/cells.worker';
import { handcrafted, milkyWay } from '../src/world/handcrafted';
import { orbitTo } from '../src/world/orbiting';
import { Space, starRecipe } from '../src/world/space';
import type { Place } from '../src/world/types';
import { step, ahead, cells, still } from './setup';

/** What the voyage tests share. */

export async function begin(shot: (typeof shots)[keyof typeof shots], place: Place): Promise<Voyage> {
  const space = new Space(cells);
  // A shot is measured with the planets at time 0, and an earlier test may have left them elsewhere.
  for (const { orbit } of handcrafted.places()) if (orbit) orbitTo(orbit, 0);
  const voyage = new Voyage(space, viewFromShot(shot), place);
  await space.settle(voyage.flight.position);
  return voyage;
}
export const distance = (voyage: Voyage, place: Place) => length(displacement(place.position, voyage.flight.position));

/** A game without stars, to save time: between galaxies they have no say in the pace. */
export async function starless(shot: (typeof shots)[keyof typeof shots], place: Place): Promise<Voyage> {
  const space = new Space((recipe) => recipe.kind === 'stars'
    ? (wanted) => Promise.resolve(new Float32Array(wanted.length * cook(starRecipe).capacity * STRIDE))
    : cells(recipe));
  for (const { orbit } of handcrafted.places()) if (orbit) orbitTo(orbit, 0);
  const voyage = new Voyage(space, viewFromShot(shot), place);
  await voyage.settle();
  return voyage;
}
export const speed = (voyage: Voyage) => length(voyage.flight.velocity) / MEGAPARSEC;
export async function go(voyage: Voyage, input: FlightInput): Promise<void> {
  voyage.step(input, step);
  for (let i = 0; i < 4; i++) await Promise.resolve(); // lets new cells arrive
}
export const boosted: FlightInput = { ...ahead, boost: true };
/** A view of the Milky Way from far enough out that galaxies set the pace. */
export const farOut = (yaw: number, elevation: number) => starless({ ...shots['milky-way'], distance: 300, yaw, elevation }, milkyWay);
export const own = (voyage: Voyage, input = still) => { voyage.setTime(voyage.clock.time); voyage.step(input, step); };
export const run = (voyage: Voyage, frames: number, input = still) => { for (let i = 0; i < frames; i++) voyage.step(input, step); };
