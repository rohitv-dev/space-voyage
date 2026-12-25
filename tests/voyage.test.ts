import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import { readSpot, writeSpot } from '../src/game/spot';
import { displacement, move } from '../src/space/frames';
import { AU, MEGAPARSEC } from '../src/space/units';
import { length, normalize, scale, sub, type Vec3 } from '../src/space/vec3';
import { daphnis, earth, milkyWay, milkyWayFrame, saturn, trappist1, universe } from '../src/world/handcrafted';
import type { Place } from '../src/world/types';
import { step, still, ahead } from './setup';
import { begin, distance, run } from './voyageSetup';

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

  it('picks an imagined star looked at straight on, and not one of its planets beside it', async () => {
    const voyage = await begin(shots['milky-way-inside'], shots['milky-way-inside'].place);
    // Look around until an imagined star with planets is in the middle of the view.
    const found = () => (voyage.visited as readonly { place: Place; within?: readonly Place[] }[]).find((visit) => visit.within?.length);
    for (let i = 0; i < 2000 && !found(); i++) {
      voyage.step({ ...still, turn: [0.05, 0.03, 0] }, step);
      voyage.lookedAt();
    }
    const star = found()!.place, planets = found()!.within!;
    // From 20 astronomical units the star is a small dot, and its planets are within a few degrees of it.
    voyage.standBeside(star, () => viewFromShot({ ...shots.earth, place: star, distance: (20 * AU) / star.radius, elevation: 0, yaw: 0, pitch: 0 }));
    await voyage.settle();
    expect(voyage.lookedAt()).toBe(star);

    const way = displacement(voyage.flight.position, planets[0].position);
    voyage.flight = { ...voyage.flight, forward: normalize(way) };
    expect(voyage.lookedAt()).toBe(planets[0]);
  });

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

  it('flies round a planet that stands in the way, smoothly, and can be taken over there', async () => {
    const voyage = await begin(shots.earth, earth);
    voyage.jumpTo(daphnis); // Saturn is between it and TRAPPIST-1
    voyage.flyTo(trappist1.star);
    const held = saturn.radius * saturn.closest;
    let low = Infinity, sharpest = 0, taken = false, from = displacement(saturn.position, voyage.flight.position), moved: Vec3 | undefined;
    /** A frame on: how much the camera's motion beside Saturn changed, as a share of it, with a little for standing still. */
    const change = (input = still) => {
      voyage.step(input, step);
      const to = displacement(saturn.position, voyage.flight.position), by = sub(to, from);
      const share = moved ? length(sub(by, moved)) / (length(moved) + held * step) : 0;
      [from, moved] = [to, by];
      low = Math.min(low, length(to) / held);
      return share;
    };
    for (let i = 0; i < 90 * 60 && voyage.trip; i++) {
      const share = change();
      if (length(from) < 5 * held) sharpest = Math.max(sharpest, share);
      // Once, moving mostly aside and still beside it: the keys take over in a game of its own.
      if (!taken && length(from) < 5 * held && length(voyage.flight.swerve ?? [0, 0, 0]) > 0.5 * length(voyage.flight.velocity)) {
        taken = true;
        const other = await begin(shots.earth, earth);
        other.jumpTo(daphnis);
        other.flyTo(trappist1.star);
        for (let j = 0; j < i; j++) other.step(still, step);
        const at = () => displacement(saturn.position, other.flight.position);
        const a = at();
        other.step(still, step);
        const b = at();
        other.step(ahead, step);
        expect(other.trip).toBeUndefined();
        expect(length(sub(sub(at(), b), sub(b, a))) / length(sub(b, a))).toBeLessThan(0.1);
        voyage.setTime(voyage.clock.time); // the other game has moved the planets they share
      }
    }
    expect(taken).toBe(true);
    expect(voyage.trip).toBeUndefined();
    expect(low).toBeGreaterThan(1);
    expect(sharpest).toBeLessThan(0.12);
    expect(distance(voyage, trappist1.star) / trappist1.star.radius).toBeCloseTo(trappist1.star.arrival.distance, 0);
  }, 30000);

  it('comes back from a refresh still carried by the planet that was holding on', async () => {
    const voyage = await begin(shots.earth, earth);
    // Out past where Earth takes hold, but not past where it lets go.
    const away = normalize(displacement(earth.position, voyage.flight.position));
    voyage.flight = { ...voyage.flight, position: move(earth.position, scale(away, 1.1 * earth.orbit!.within)) };
    voyage.step(still, step);
    const next = await begin(shots.earth, earth);
    expect(next.restore(readSpot(writeSpot(voyage.spot))!)).toBe(true);
    const before = distance(next, earth);
    run(next, 600);
    expect(distance(next, earth) / before).toBeCloseTo(1, 6);
  });

  it('keeps the hold that a flight gave through a refresh, until the camera moves away', async () => {
    const voyage = await begin(shots.earth, earth);
    const mars = voyage.places.find((one) => one.name === 'Mars')!;
    voyage.flyTo(mars);
    // Held as the goal, from far beyond where it would take hold of a camera by itself.
    const held = () => voyage.spot.held === mars.name && distance(voyage, mars) > 2 * mars.orbit!.within;
    for (let i = 0; i < 90 * 60 && !held(); i++) voyage.step(still, step);
    expect(held()).toBe(true);
    const spot = readSpot(writeSpot(voyage.spot))!;
    const next = await begin(shots.earth, earth);
    expect(next.restore(spot)).toBe(true);
    const before = distance(next, mars);
    run(next, 600);
    expect(next.spot.held).toBe(mars.name);
    expect(distance(next, mars) / before).toBeCloseTo(1, 6);
    const away = normalize(displacement(mars.position, next.flight.position));
    next.flight = { ...next.flight, position: move(next.flight.position, scale(away, before)) };
    next.step(still, step);
    expect(next.spot.held).not.toBe(mars.name);
  }, 30000);
});
