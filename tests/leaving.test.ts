import { describe, expect, it } from 'vitest';
import { arrivalAt, planTrip, stepFlyTo, type Trip } from '../src/flight/flyTo';
import type { Flight } from '../src/flight/flight';
import { shots, viewFromShot } from '../src/debug/shots';
import { Voyage } from '../src/game/Voyage';
import { displacement, move } from '../src/space/frames';
import { length, normalize, scale, sub, type Vec3 } from '../src/space/vec3';
import { daphnis, earth, saturn } from '../src/world/handcrafted';
import { Space } from '../src/world/space';
import type { Place } from '../src/world/types';
import { cachedCells } from './cachedCells';

const step = 1 / 60;
const held = saturn.radius * saturn.closest;
/** Level, so that an arrival at no height keeps to the line. */
const WAY: Vec3 = [1, 0, 0];

/** A goal this many Saturn radii off, on the camera's side or beyond the planet, and so much to the side of the line. */
function goalAt(radii: number, aside = 0): Place {
  const position = move(saturn.position, scale([radii, 0, aside], saturn.radius));
  return { name: 'Beyond', origin: 'handcrafted', position, radius: saturn.radius, closest: 1.03, arrival: { distance: 3.6, elevation: 0 } } as Place;
}

/** At rest this many radii from Saturn, facing the goal. */
function at(radii: number, goal: Place): Flight {
  const flight = arrivalAt(saturn, { position: move(saturn.position, scale(WAY, 1e9)), fov: 60 } as Flight);
  const position = move(saturn.position, scale(WAY, radii * saturn.radius));
  const forward = normalize(displacement(position, goal.position));
  const up: Vec3 = [0, 1, 0], right: Vec3 = [-forward[2], 0, forward[0]];
  return { ...flight, position, forward, up, right };
}

/** Flies a trip. sharpest: the most the movement changed in a frame beside Saturn, as a share of it. */
function fly(flight: Flight, trip: Trip) {
  let sharpest = 0, lowest = Infinity, frames = 0, arrived = false;
  let from = displacement(saturn.position, flight.position), moved: Vec3 | undefined;
  for (; frames < 120 * 60 && !arrived; frames++) {
    ({ flight, arrived } = stepFlyTo(flight, step, trip));
    const to = displacement(saturn.position, flight.position), by = sub(to, from);
    // Setting off from rest is as on any flight.
    if (frames > 30 && length(to) < 8 * held) sharpest = Math.max(sharpest, length(sub(by, moved!)) / (length(moved!) + held * step));
    lowest = Math.min(lowest, length(to) / held);
    [from, moved] = [to, by];
  }
  return { flight, arrived, seconds: frames * step, sharpest, lowest };
}

describe('leaving a planet for a goal behind it', () => {
  for (const [name, radii] of [['the arrival distance', saturn.arrival.distance], ['the closest distance', saturn.closest]] as const) {
    for (const [line, aside] of [['exactly in line', 0], ['slightly off', 3]] as const) {
      it(`goes round it from ${name}, ${line}`, () => {
        const clear = goalAt(1000), goal = goalAt(-1000, aside);
        const usual = fly(at(radii, clear), planTrip(at(radii, clear), clear, saturn));
        const round = fly(at(radii, goal), planTrip(at(radii, goal), goal, saturn));
        expect(round.arrived).toBe(true);
        expect(round.lowest).toBeGreaterThan(0.999999);
        expect(round.sharpest).toBeLessThan(0.12);
        expect(round.seconds).toBeLessThan(2 * usual.seconds);
        expect(length(displacement(goal.position, round.flight.position)) / goal.radius).toBeCloseTo(goal.arrival.distance, 1);
      });
    }
  }
});

describe('leaving a planet for a star behind it', () => {
  it('goes round it without a jolt, though such a flight sets off faster', () => {
    const goal = goalAt(-2e7), start = at(saturn.arrival.distance, goal); // 0.13 light-years off
    const round = fly(start, planTrip(start, goal, saturn));
    expect(round.arrived).toBe(true);
    expect(round.lowest).toBeGreaterThan(0.999999);
    console.log(`far behind Saturn: sharpest ${round.sharpest.toFixed(3)}`);
    expect(round.sharpest).toBeLessThan(0.12);
  });
});

describe('a way round, at the body', () => {
  it('does not jump across in one frame', () => {
    const goal = { ...goalAt(0), position: move(saturn.position, [1000 * saturn.radius, 0, held]) };
    // Abreast of Saturn and touching it, moving along the way.
    const start = { ...at(1, goal), position: move(saturn.position, [0, 0, held]), velocity: scale(WAY, held) };
    const trip: Trip = { goal, round: [{ body: saturn, from: -10 * held, to: 100 * held }] };
    // A way round keeps 1.15 held radii less half of 0.15, so 0.075 of one is wanted here at once.
    expect(length(stepFlyTo(start, step, trip).flight.detour!)).toBeLessThan(0.25 * 0.075 * held);
  });
});

describe('leaving a planet for a moon close behind it', () => {
  it('still ends beside the moon', async () => {
    const voyage = new Voyage(new Space(cachedCells()), viewFromShot(shots.earth), earth);
    await voyage.space.settle(voyage.flight.position);
    voyage.jumpTo(saturn);
    // Straight across Saturn from Daphnis, facing it.
    const way = normalize(displacement(daphnis.position, saturn.position));
    const position = move(saturn.position, scale(way, saturn.arrival.distance * saturn.radius));
    voyage.flight = { ...voyage.flight, position, forward: scale(way, -1) };
    voyage.flyTo(daphnis);
    for (let i = 0; i < 60 * 60 && voyage.trip; i++) voyage.step({ move: [0, 0, 0], turn: [0, 0, 0], boost: false }, step);
    expect(voyage.trip).toBeUndefined();
    expect(length(displacement(daphnis.position, voyage.flight.position)) / daphnis.radius / daphnis.arrival.distance).toBeCloseTo(1, 1);
    expect(length(displacement(saturn.position, voyage.flight.position))).toBeGreaterThan(held);
  }, 20000);
});
