import { describe, expect, it } from 'vitest';
import { shots } from '../src/debug/shots';
import { angleBetween, arrivalAt } from '../src/flight/flyTo';
import type { Flight } from '../src/flight/flight';
import { canWarpNear, nearPath } from '../src/flight/nearWarp';
import { NEAR_AFTER, NEAR_FLIGHT } from '../src/flight/warpJump';
import type { Voyage } from '../src/game/Voyage';
import { displacement, move, rebase } from '../src/space/frames';
import { add, dot, length, normalize, scale } from '../src/space/vec3';
import { sidesOf } from '../src/world/directions';
import { boötesVoid, cygnusX1, daphnis, earth, gaiaBH1, gaiaStar, hde226868, milkyWay, moon, saturn, trappist1 } from '../src/world/handcrafted';
import type { Place } from '../src/world/types';
import { ahead, step, still } from './setup';
import { begin, distance, run } from './voyageSetup';

const named = (voyage: Voyage, name: string) => voyage.places.find((place) => place.name === name)!;
const away = (flight: Flight, place: Place) => length(displacement(place.position, flight.position));
/** The camera turned to the goal, as the game does before a warp. */
async function lineUp(voyage: Voyage, goal: Place): Promise<void> {
  const lined = voyage.lineUp(goal);
  for (let i = 0; i < 1200 && voyage.liningUp; i++) voyage.step(still, step);
  expect(voyage.liningUp).toBe(false); // or the wait would never end
  expect(await lined).toBe(true);
}

/** The trips to hold: where from, where to, and for one that starts by its goal, at how many arrival distances. */
const TRIPS: readonly [from: string, to: string, off?: number][] = [
  ['The Sun', 'The Moon'], ['Earth', 'Mars'], ['Saturn', 'Daphnis'], ['The Moon', 'The Moon', 2], ['Earth', 'Earth', 0.6], ['Mars', 'Mars', 1],
];

async function trip(from: string, to: string, off?: number) {
  const voyage = await begin(shots.earth, earth);
  voyage.jumpTo(named(voyage, from));
  const goal = named(voyage, to);
  if (from !== to) {
    // Beside the start, on the side the goal is on, and aslant, as a player who looked at it there would be.
    const start = named(voyage, from), out = normalize(displacement(start.position, goal.position));
    const aside = normalize(sidesOf(out)[0]);
    const slant = normalize(add(scale(out, 0.4), scale(aside, 0.92)));
    voyage.flight = { ...voyage.flight, position: rebase(move(start.position, scale(slant, start.arrival.distance * start.radius))) };
  }
  if (off) {
    const out = normalize(displacement(goal.position, voyage.flight.position));
    voyage.flight = { ...voyage.flight, position: rebase(move(goal.position, scale(out, off * goal.arrival.distance * goal.radius))) };
  }
  await lineUp(voyage, goal);
  return { voyage, goal };
}

describe('the path of a warp within a system', () => {
  for (const [from, to, off] of TRIPS) {
    it(`goes from ${from} to ${to}${off ? ` from ${off} arrival distances` : ''}`, async () => {
      const { voyage, goal } = await trip(from, to, off);
      const start = voyage.flight, places = voyage.places;
      expect(canWarpNear(start, goal)).toBe(true);
      const { at: path, lasts } = nearPath(start, goal, places), end = path(lasts), stop = goal.arrival.distance * goal.radius;
      const first = away(start, goal), falls = first >= stop ? 1 : -1;
      expect(length(displacement(path(0).position, start.position))).toBeLessThan(1e-6 * Math.max(1, first * 1e-9));
      expect(angleBetween(path(0), start)).toBeLessThan(1e-6);
      expect(away(end, goal) / stop).toBeCloseTo(1, 9);
      // The end is reached, not jumped to.
      const last = path(lasts - 1e-6);
      expect(length(displacement(last.position, end.position))).toBeLessThan(1e-3 * stop);
      expect(angleBetween(last, end)).toBeLessThan(1e-4);

      const dt = 1 / 240;
      let before = path(0), closing = 0, turning = 0, low = Infinity;
      for (let t = dt; t <= lasts + dt; t += dt) {
        const now = path(t), was = away(before, goal), is = away(now, goal);
        expect([...now.position.offset, ...now.forward, ...now.up].every(Number.isFinite)).toBe(true);
        expect((was - is) * falls).toBeGreaterThan(-1e-9 * was);
        expect(Math.abs(dot(now.forward, now.up))).toBeLessThan(1e-9);
        closing = Math.max(closing, Math.abs(Math.log(was / is)) / dt);
        turning = Math.max(turning, (angleBetween(before, now) * 180) / Math.PI / dt);
        for (const place of places) if (place.closest && !place.trail) low = Math.min(low, away(now, place) / (place.radius * place.closest));
        before = now;
      }
      console.log(`${from} -> ${to}${off ? ` (${off})` : ''}: ${first.toExponential(2)} m, ${closing.toFixed(1)} e-folds/s, ${turning.toFixed(0)} deg/s, lowest ${low.toFixed(2)}`);
      expect(low).toBeGreaterThan(0.999);
      expect(turning).toBeLessThan(65);
      expect(closing).toBeLessThan(12);
    });
  }
});

/** Flights with something in the way: the camera is put behind it, as seen from the goal. */
const BLOCKED: readonly [body: string, to: string, radii: number][] = [
  ['The Sun', 'The Moon', 6], ['Earth', 'The Moon', 3.6], ['Earth', 'The Moon', 1.05], ['The Sun', 'Mars', 6], ['Saturn', 'Daphnis', 5.5], ['Earth', 'Mars', 3.6],
];

describe('a warp with something in the way', () => {
  for (const [body, to, radii] of BLOCKED) {
    it(`goes round ${body} to ${to} from ${radii} radii behind it`, async () => {
      const voyage = await begin(shots.earth, earth);
      voyage.jumpTo(named(voyage, body));
      const blocker = named(voyage, body), goal = named(voyage, to);
      const behind = normalize(displacement(goal.position, blocker.position));
      // Dead behind its middle, as seen from the goal before lining up.
      voyage.flight = { ...voyage.flight, position: rebase(move(blocker.position, scale(behind, radii * blocker.radius))) };
      await lineUp(voyage, goal);
      const start = voyage.flight, places = voyage.places;
      const { at: path, lasts } = nearPath(start, goal, places), end = path(lasts);
      expect(length(displacement(path(0).position, start.position))).toBeLessThan(1);
      expect(away(end, goal) / (goal.arrival.distance * goal.radius)).toBeCloseTo(1, 9);
      expect(length(displacement(path(lasts - 1e-6).position, end.position))).toBeLessThan(1e-3 * goal.arrival.distance * goal.radius);
      expect(angleBetween(path(lasts - 1e-6), end)).toBeLessThan(1e-3);

      // How near it comes, looked at finely: with room to spare, so that holdOutside never had to push.
      let low = Infinity, turning = 0, by = 0, jolt = 0, before = path(0), moved: number | undefined;
      for (let t = 0; t <= lasts; t += 1 / 2400) {
        const now = path(t);
        for (const place of places) if (place.closest && !place.trail) low = Math.min(low, away(now, place) / (place.radius * place.closest));
      }
      for (let frame = 1; frame <= Math.ceil(lasts * 60); frame++) {
        const now = path(frame / 60), went = length(displacement(before.position, now.position));
        const rate = (angleBetween(before, now) * 180) / Math.PI * 60;
        if (away(now, blocker) > 4 * blocker.radius) turning = Math.max(turning, rate);
        else by = Math.max(by, rate);
        // No kick by the body: a frame's step is not suddenly far more than the one before, once under way.
        if (moved && frame > 12 && frame < lasts * 60 && away(now, blocker) < 20 * blocker.radius) jolt = Math.max(jolt, went / moved);
        [before, moved] = [now, went];
      }
      console.log(`round ${body} to ${to} (${radii}): lowest ${low.toFixed(2)}, ${turning.toFixed(0)} deg/s, ${by.toFixed(0)} deg/s by it, step grows ${jolt.toFixed(2)} times`);
      expect(low).toBeGreaterThan(1);
      expect(turning).toBeLessThan(65);
      expect(jolt).toBeLessThan(1.6);
    });
  }
});

describe('a warp to a goal with a side of its own', () => {
  for (const [from, to] of [['Saturn', 'Daphnis'], [hde226868.name, cygnusX1.name], [gaiaStar.name, gaiaBH1.name]]) {
    it(`ends from ${from} at ${to} just as a jump does`, async () => {
      const voyage = await begin(shots.earth, earth);
      voyage.jumpTo([...voyage.places, cygnusX1, hde226868, gaiaBH1, gaiaStar, saturn, daphnis].find((one) => one.name === from)!);
      const goal = [daphnis, cygnusX1, gaiaBH1].find((one) => one.name === to)!;
      // Far round from where it ends.
      const way = goal.arrival.way!, aside = normalize(sidesOf(way)[0]);
      const side = from === 'Saturn' ? normalize(add(scale(way, -0.9), scale(aside, 0.44))) : undefined;
      if (side) voyage.flight = { ...voyage.flight, position: rebase(move(goal.position, scale(side, 3 * saturn.radius))) };
      await lineUp(voyage, goal);
      const start = voyage.flight, places = voyage.places, wanted = arrivalAt(goal, start);
      const angle = Math.acos(dot(normalize(displacement(goal.position, start.position)), way));
      const { at, lasts } = nearPath(start, goal, places), end = at(lasts);
      expect(length(displacement(end.position, wanted.position))).toBe(0);
      expect(end.forward).toEqual(wanted.forward);
      expect(end.up).toEqual(wanted.up);
      expect(lasts).toBeCloseTo(NEAR_FLIGHT * Math.min(2, Math.max(1, (3 * angle) / Math.PI)), 6);
      const last = at(lasts - 1e-6);
      expect(angleBetween(last, end)).toBeLessThan(1e-3);
      expect(length(displacement(last.position, end.position))).toBeLessThan(1e-3 * goal.arrival.distance * goal.radius);

      let before = at(0), turning = 0, low = Infinity;
      for (let t = 1 / 240; t <= lasts; t += 1 / 240) {
        const now = at(t);
        expect([...now.position.offset, ...now.forward, ...now.up].every(Number.isFinite)).toBe(true);
        turning = Math.max(turning, (angleBetween(before, now) * 180 * 240) / Math.PI);
        for (const place of places) if (place.closest && !place.trail) low = Math.min(low, away(now, place) / (place.radius * place.closest));
        before = now;
      }
      console.log(`${from} -> ${to}: ${((angle * 180) / Math.PI).toFixed(0)} deg round, ${lasts.toFixed(2)} s, ${turning.toFixed(0)} deg/s, lowest ${low.toFixed(2)}`);
      if (from === 'Saturn') expect(angle).toBeGreaterThan(Math.PI / 3);
      expect(low).toBeGreaterThan(0.999);
    });
  }

  it('comes round from straight opposite by a steady side', async () => {
    const voyage = await begin(shots.earth, earth);
    voyage.jumpTo(daphnis);
    const way = daphnis.arrival.way!;
    voyage.flight = { ...voyage.flight, position: rebase(move(daphnis.position, scale(way, -5 * daphnis.arrival.distance * daphnis.radius))) };
    await lineUp(voyage, daphnis);
    for (const up of [voyage.flight.up, way]) {
      const { at, lasts } = nearPath({ ...voyage.flight, up }, daphnis, voyage.places);
      for (let t = 0; t <= lasts; t += 1 / 60) expect([...at(t).position.offset, ...at(t).forward].every(Number.isFinite)).toBe(true);
    }
  });
});

describe('which warp is taken', () => {
  it('flies to any solid thing in this system, and to nothing else', async () => {
    const { voyage } = await trip('Earth', 'Mars');
    const yes = (goal: Place) => canWarpNear(voyage.flight, goal);
    for (const goal of [moon, earth, daphnis, named(voyage, 'Mars')]) expect(yes(goal), goal.name).toBe(true);
    expect(yes(trappist1.star)).toBe(false); // another star
    expect(yes(milkyWay)).toBe(false);
    expect(yes(boötesVoid)).toBe(false);
    expect(voyage.warpNear(milkyWay)).toBeUndefined();
    expect(voyage.warping).toBe(false);
  });
});

describe('a warp within a system', () => {
  it('arrives at rest with the controls back, and the planets having waited', async () => {
    const { voyage, goal } = await trip('Saturn', 'Daphnis');
    expect(goal).toBe(daphnis);
    const clock = voyage.clock.time, from = distance(voyage, saturn);
    let over = false;
    void voyage.warpNear(goal)!.then(() => { over = true; });
    expect(voyage.warping).toBe(true);
    let frames = 0;
    // Keys held all through do nothing.
    for (; frames < (NEAR_FLIGHT - 0.05) / step; frames++) voyage.step(ahead, step);
    expect(voyage.clock.time).toBe(clock);
    for (; voyage.warping && frames < 600; frames++) voyage.step(still, step);
    await Promise.resolve();
    expect(over).toBe(true);
    expect(frames * step).toBeGreaterThan(NEAR_FLIGHT + NEAR_AFTER - 0.1);
    expect(frames * step).toBeLessThan(2 * NEAR_FLIGHT + NEAR_AFTER + 0.1);
    expect(voyage.warpLook).toBeUndefined();
    expect(voyage.near).toBe(daphnis);
    expect(distance(voyage, daphnis) / daphnis.radius).toBeCloseTo(daphnis.arrival.distance, 0);
    expect(distance(voyage, saturn)).not.toBe(from);
    expect(length(voyage.flight.velocity)).toBe(0);
    const held = distance(voyage, daphnis);
    run(voyage, 300);
    expect(distance(voyage, daphnis) / held).toBeCloseTo(1, 6);
    run(voyage, 60, ahead);
    expect(distance(voyage, daphnis)).toBeLessThan(held);
  });

  it('is ended at once by a jump, a restore or a stop', async () => {
    const { voyage, goal } = await trip('Earth', 'Mars');
    const spot = voyage.spot, start = voyage.flight;
    for (const other of [() => voyage.jumpTo(moon), () => void voyage.restore(spot), () => voyage.stop(), () => voyage.flyTo(goal)]) {
      let over = false;
      voyage.stop();
      voyage.flight = start;
      void voyage.warpNear(goal)!.then(() => { over = true; });
      run(voyage, 60);
      other();
      await Promise.resolve();
      expect(over, String(other)).toBe(true);
      expect(voyage.warping).toBe(false);
    }
  });
});
