import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import type { FlightInput } from '../src/flight/flight';
import { Voyage } from '../src/game/Voyage';
import { displacement } from '../src/space/frames';
import { MEGAPARSEC } from '../src/space/units';
import { length } from '../src/space/vec3';
import { fillCells } from '../src/world/cells';
import { cook } from '../src/world/cells.worker';
import { earth, milkyWay, milkyWayFrame, universe } from '../src/world/handcrafted';
import { Space } from '../src/world/space';
import type { Place } from '../src/world/types';

const step = 1 / 60;
const still: FlightInput = { move: [0, 0, 0], turn: [0, 0, 0], boost: false };
const ahead: FlightInput = { ...still, move: [0, 0, 1] };

async function begin(shot: (typeof shots)[keyof typeof shots], place: Place): Promise<Voyage> {
  const space = new Space((recipe) => { const source = cook(recipe); return (cells) => Promise.resolve(fillCells(source, cells)); });
  const voyage = new Voyage(space, viewFromShot(shot), place);
  await space.settle(voyage.flight.position);
  return voyage;
}
const distance = (voyage: Voyage, place: Place) => length(displacement(place.position, voyage.flight.position));

describe('a voyage', () => {
  it('starts above Earth, and nothing moves until the player acts', async () => {
    const voyage = await begin(shots.earth, earth);
    const before = distance(voyage, earth);
    for (let i = 0; i < 300; i++) voyage.step(still, step);
    expect(voyage.trip).toBeUndefined();
    expect(distance(voyage, earth)).toBeCloseTo(before, 0);
    expect((before - earth.radius) / 1e6).toBeCloseTo(20, 0); // 20,000 km up
  });

  for (const [name, shot, place, frame] of [
    ['star', shots['milky-way-inside'], shots['milky-way-inside'].place, milkyWayFrame],
    ['galaxy', { ...shots['milky-way'], distance: 300, yaw: 170 }, milkyWay, universe],
  ] as const) {
    it(`can fly to an imagined ${name}, which gets a frame that is later forgotten`, async () => {
      const voyage = await begin(shot as typeof shots.earth, place);
      const known = frame.children.length;
      let goal: Place | undefined;
      // Look around until something imagined is in the middle of the view.
      for (let i = 0; i < 400 && goal?.origin !== 'imagined'; i++) { voyage.step({ ...still, turn: [0.05, 0.03, 0] }, step); goal = voyage.lookedAt(); }
      expect(goal?.origin).toBe('imagined');
      expect(frame.children.length).toBe(known + 1);
      voyage.flyTo(goal!);
      for (let i = 0; i < 90 * 60 && voyage.trip; i++) voyage.step(still, step);
      expect(voyage.trip).toBeUndefined();
      expect(distance(voyage, goal!) / goal!.radius).toBeCloseTo(goal!.arrival.distance, 0);
      expect(voyage.near).toBe(goal);

      // Leave again by hand, backwards and in a hurry.
      for (let i = 0; i < 90 * 60 && voyage.places.includes(goal!); i++) voyage.step({ ...still, move: [0, 0, -1], boost: true }, step);
      expect(voyage.places).not.toContain(goal);
      expect(frame.children.length).toBe(known);
    }, 20000);
  }

  it('speeds up in the open between galaxies, without jerks', async () => {
    const voyage = await begin({ ...shots['milky-way'], distance: 300, yaw: 170 }, milkyWay);
    let fastest = 0, jerk = 0, last = 0;
    for (let i = 0; i < 7 * 60; i++) {
      voyage.step({ ...ahead, boost: true }, step);
      await Promise.resolve(); // lets new cells arrive
      const speed = length(voyage.flight.velocity) / MEGAPARSEC;
      if (i > 60) jerk = Math.max(jerk, speed / last);
      fastest = Math.max(fastest, speed);
      last = speed;
    }
    expect(fastest).toBeGreaterThan(8);
    expect(jerk).toBeLessThan(1.1);
  }, 20000);

  it('gives the controls back at once, without a jolt', async () => {
    const voyage = await begin(shots.earth, earth);
    voyage.flyTo(milkyWay);
    for (let i = 0; i < 25 * 60; i++) voyage.step(still, step);
    const before = length(voyage.flight.velocity);
    voyage.step(ahead, step);
    expect(voyage.trip).toBeUndefined();
    expect(length(voyage.flight.velocity) / before).toBeGreaterThan(0.8);
    expect(length(voyage.flight.velocity) / before).toBeLessThan(1.2);
  });
});
