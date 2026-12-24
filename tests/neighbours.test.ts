// @ts-expect-error the game has no Node types; only this test reads files
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import type { FlightInput } from '../src/flight/flight';
import { Voyage } from '../src/game/Voyage';
import { displacement } from '../src/space/frames';
import { length } from '../src/space/vec3';
import { readGalaxies, readStars } from '../src/world/catalogue/read';
import { earth } from '../src/world/handcrafted';
import { milkyWayHome } from '../src/world/home';
import { Space } from '../src/world/space';
import type { Place } from '../src/world/types';
import { listed } from '../src/ui/search';
import { cachedCells } from './cachedCells';

const file = (name: string) => readFileSync(new URL(`../public/catalogue/${name}`, import.meta.url));
const bytes = (name: string) => new Uint8Array(file(name)).buffer, names = (name: string) => JSON.parse(String(file(name))) as unknown;
const catalogue = { stars: readStars(bytes('stars.bin'), names('star-names.json')), galaxies: readGalaxies(bytes('galaxies.bin'), names('galaxy-names.json')) };
const still: FlightInput = { move: [0, 0, 0], turn: [0, 0, 0], boost: false };

async function begin() {
  const space = new Space(cachedCells(), catalogue, [milkyWayHome]);
  const voyage = new Voyage(space, viewFromShot(shots.earth), earth);
  await space.settle(voyage.flight.position);
  const cloud = listed(voyage.places, space.catalogue!).find((one) => one.name === 'Large Magellanic Cloud')!;
  return { voyage, cloud };
}

/** Flies to the end, and checks that the last 20 radii go by without a jerk: each step close to the one before. */
async function fly(voyage: Voyage, goal: Place) {
  voyage.flyTo(goal);
  let last = Infinity, step = 0, jerk = 0;
  for (let i = 0; i < 150 * 60 && voyage.trip; i++) {
    voyage.step(still, 1 / 60);
    await Promise.resolve();
    const away = length(displacement(goal.position, voyage.flight.position));
    if (away < 20 * goal.radius) {
      if (step) jerk = Math.max(jerk, Math.abs(last - away - step) - 0.2 * Math.abs(step));
      step = last < Infinity ? last - away : 0;
    }
    last = away;
  }
  expect(voyage.trip).toBeUndefined();
  expect(last / goal.radius).toBeCloseTo(goal.arrival.distance, 1);
  expect(jerk / goal.radius).toBeLessThan(1e-4);
}

describe('a flight between neighbouring galaxies', () => {
  it('arrives smoothly on Earth after a jump to the Large Magellanic Cloud', async () => {
    const { voyage, cloud } = await begin();
    voyage.jumpTo(cloud);
    await voyage.settle();
    await fly(voyage, earth);
  }, 60000);

  it('arrives smoothly at a planet of a star in the Large Magellanic Cloud, flown to from Earth', async () => {
    const { voyage, cloud } = await begin();
    voyage.flyTo(cloud);
    const galaxy = voyage.trip!.goal;
    await fly(voyage, galaxy);
    await voyage.settle();
    // On in by hand, among its stars, which keeps whatever frame the flight ended in.
    for (let i = 0; i < 90 * 60 && length(displacement(galaxy.position, voyage.flight.position)) > 0.3 * galaxy.radius; i++) {
      voyage.step({ ...still, move: [0, 0, 1] }, 1 / 60);
      await Promise.resolve();
    }
    await voyage.settle();
    // Look around until a star with planets is in the middle of the view.
    const found = () => (voyage.visited as readonly { place: Place; planets?: readonly Place[] }[]).find((visit) => visit.planets?.length);
    for (let i = 0; i < 3000 && !found(); i++) {
      voyage.step({ ...still, turn: [0.05, 0.03, 0] }, 1 / 60);
      await Promise.resolve();
      voyage.lookedAt();
    }
    await fly(voyage, found()!.planets![0]);
  }, 120000);
});
