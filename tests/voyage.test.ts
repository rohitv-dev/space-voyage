import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import type { FlightInput } from '../src/flight/flight';
import { angleBetween, SETTLED, swingView } from '../src/flight/flyTo';
import { turnView, type Axes } from '../src/flight/flight';
import { Voyage } from '../src/game/Voyage';
import { displacement } from '../src/space/frames';
import { AU, MEGAPARSEC } from '../src/space/units';
import { dot, length, normalize } from '../src/space/vec3';
import { fillCells } from '../src/world/cells';
import { cook } from '../src/world/cells.worker';
import { boötesVoid, earth, handcrafted, milkyWay, milkyWayFrame, moon, sagittariusA, universe } from '../src/world/handcrafted';
import { orbitTo } from '../src/world/orbiting';
import { Space } from '../src/world/space';
import type { Place } from '../src/world/types';

const step = 1 / 60;
const still: FlightInput = { move: [0, 0, 0], turn: [0, 0, 0], boost: false };
const ahead: FlightInput = { ...still, move: [0, 0, 1] };

async function begin(shot: (typeof shots)[keyof typeof shots], place: Place): Promise<Voyage> {
  const space = new Space((recipe) => { const source = cook(recipe); return (cells) => Promise.resolve(fillCells(source, cells)); });
  // A shot is measured with the planets at time 0, and an earlier test may have left them elsewhere.
  for (const { orbit } of handcrafted.places()) if (orbit) orbitTo(orbit, 0);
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

  it('picks an imagined star looked at straight on, and not one of its planets beside it', async () => {
    const voyage = await begin(shots['milky-way-inside'], shots['milky-way-inside'].place);
    // Look around until an imagined star with planets is in the middle of the view.
    const found = () => (voyage.visited as readonly { place: Place; planets?: readonly Place[] }[]).find((visit) => visit.planets?.length);
    for (let i = 0; i < 2000 && !found(); i++) {
      voyage.step({ ...still, turn: [0.05, 0.03, 0] }, step);
      voyage.lookedAt();
    }
    const star = found()!.place, planets = found()!.planets!;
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

/** Radians between two views, counting roll. */
const between = (a: Axes, b: Axes) =>
  Math.acos(Math.min(1, Math.max(-1, (dot(a.right, b.right) + dot(a.up, b.up) + dot(a.forward, b.forward) - 1) / 2)));
const axes = ({ right, up, forward }: Axes): Axes => ({ right, up, forward });
const facing = (voyage: Voyage, place: Place) => dot(voyage.flight.forward, normalize(displacement(voyage.flight.position, place.position)));
const drag: FlightInput = { ...still, turn: [0.01, 0.004, 0.003] };
/** Half a turn, spread over three seconds. */
const BACKWARDS = 180;
const backwards: FlightInput = { ...still, turn: [Math.PI / BACKWARDS, 0, 0] };
/** A step of one of two games side by side. They share the planets, so each first puts its own world back. */
const own = (voyage: Voyage, input = still) => { voyage.setTime(voyage.clock.time); voyage.step(input, step); };
const run = (voyage: Voyage, frames: number, input = still) => { for (let i = 0; i < frames; i++) voyage.step(input, step); };

describe('looking around during an automatic flight', () => {
  it('changes neither the path nor the speed', async () => {
    const plain = await begin(shots.earth, earth), looking = await begin(shots.earth, earth);
    plain.flyTo(boötesVoid);
    looking.flyTo(boötesVoid);
    let frames = 0, lookedBack = false, apart = 0;
    for (; frames < 120 * 60 && plain.trip; frames++) {
      own(plain);
      own(looking, drag);
      const a = plain.flight, b = looking.flight;
      expect(b.position.frame).toBe(a.position.frame);
      expect(b.position.offset).toEqual(a.position.offset);
      expect(b.velocity).toEqual(a.velocity);
      apart = Math.max(apart, between(a, b));
      lookedBack ||= distance(plain, milkyWay) > milkyWay.radius && facing(plain, milkyWay) > 0.95;
    }
    expect(plain.trip).toBeUndefined();
    expect(looking.trip).toBeUndefined(); // still dragging when it arrived
    expect(lookedBack).toBe(true);
    expect(apart).toBeGreaterThan(1);
  }, 30000);

  for (const goal of [moon, milkyWay, boötesVoid]) {
    it(`comes round gently to arrive at ${goal.name}, after looking backwards`, async () => {
      const plain = await begin(shots.earth, earth), voyage = await begin(shots.earth, earth);
      plain.flyTo(goal);
      voyage.flyTo(goal);
      let usual = 0;
      for (; usual < 120 * 60 && plain.trip; usual++) plain.step(still, step);
      voyage.setTime(0); // the other game has moved the planets they share
      let frames = 0, fastest = 0;
      for (; frames < 120 * 60 && voyage.trip; frames++) {
        const before = voyage.flight;
        voyage.step(frames < BACKWARDS ? backwards : still, step);
        fastest = Math.max(fastest, between(before, voyage.flight));
      }
      expect(voyage.trip).toBeUndefined();
      expect(facing(voyage, goal)).toBeGreaterThan(0.999);
      expect(between(voyage.flight, plain.flight)).toBeLessThan(0.01);
      expect(fastest).toBeLessThan(0.02);
      expect(frames).toBe(usual); // the view was round before the ship had arrived, so it cost no time
    }, 30000);
  }

  for (const [shot, place, goal] of [
    [shots.speck, sagittariusA, sagittariusA], [shots.earth, earth, moon], [shots.earth, earth, milkyWay], [shots.earth, earth, boötesVoid],
  ] as const) {
    it(`ends without a twitch at ${goal.name}, after looking backwards`, async () => {
      const voyage = await begin(shot, place);
      voyage.flyTo(goal);
      const turns: number[] = [];
      let after = 0;
      for (let i = 0; i < 120 * 60 && after < 60; i++) {
        const before = voyage.flight;
        // A second in, two seconds of dragging.
        voyage.step(i >= 60 && i < 180 ? { ...still, turn: [Math.PI / 120, 0, 0] } : still, step);
        turns.push(angleBetween(before, voyage.flight));
        if (!voyage.trip) after++;
      }
      expect(voyage.trip).toBeUndefined();
      const last = turns.slice(-4 * 60);
      const sudden = Math.max(...last.slice(1).map((turn, i) => Math.abs(turn - last[i])));
      expect(sudden).toBeLessThan(1e-4);
    }, 30000);
  }

  it('keeps the view where the player put it until the arrival', async () => {
    const voyage = await begin(shots.earth, earth);
    voyage.flyTo(boötesVoid);
    run(voyage, 20 * 60);
    run(voyage, 30, drag);
    const view = axes(voyage.flight);
    run(voyage, 10 * 60);
    expect(voyage.trip).toBeDefined();
    expect(axes(voyage.flight)).toEqual(view);
  });

  it('stops without moving the view or jolting, even among the galaxies', async () => {
    const voyage = await begin(shots.earth, earth);
    voyage.flyTo(boötesVoid);
    run(voyage, 60 * 60);
    run(voyage, BACKWARDS, backwards);
    const view = axes(voyage.flight), speed = length(voyage.flight.velocity);
    voyage.stop();
    expect(axes(voyage.flight)).toEqual(view);
    voyage.step(still, step);
    expect(between(voyage.flight, view)).toBeLessThan(1e-6);
    expect(length(voyage.flight.velocity) / speed).toBeGreaterThan(0.85);
    expect(length(voyage.flight.velocity) / speed).toBeLessThan(1.05);
  });

  it('lets the movement keys take over, with the view as it was', async () => {
    const voyage = await begin(shots.earth, earth);
    voyage.flyTo(milkyWay);
    run(voyage, 20 * 60);
    run(voyage, 60, drag);
    const view = axes(voyage.flight);
    voyage.step(ahead, step);
    expect(voyage.trip).toBeUndefined();
    expect(between(voyage.flight, view)).toBeLessThan(1e-6);
  });

  it('leaves the view to a player who is still turning it on arrival', async () => {
    const voyage = await begin(shots.earth, earth);
    voyage.flyTo(moon);
    run(voyage, BACKWARDS, backwards);
    for (let i = 0; i < 90 * 60 && voyage.trip; i++) voyage.step({ ...still, turn: [0, 0, 0.001] }, step);
    expect(voyage.trip).toBeUndefined();
    expect(facing(voyage, moon)).toBeLessThan(0);
    const view = axes(voyage.flight);
    run(voyage, 300);
    expect(between(voyage.flight, view)).toBeLessThan(1e-6);
  });

  it('can set out somewhere else while looking aside, without a jump', async () => {
    const voyage = await begin(shots.earth, earth);
    voyage.flyTo(milkyWay);
    run(voyage, 20 * 60);
    run(voyage, 90, backwards);
    const { position } = voyage.flight, view = axes(voyage.flight);
    voyage.flyTo(boötesVoid);
    expect(voyage.flight.position).toBe(position);
    expect(axes(voyage.flight)).toEqual(view);
    voyage.step(still, step);
    expect(between(voyage.flight, view)).toBeLessThan(0.001);
  });

  it('turns exactly even at tiny angles', () => {
    const goal: Axes = { right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1] };
    for (const away of [1e-3, 1e-4, 3e-5]) {
      const { view, aligned } = swingView(turnView(goal, [away, 0, 0]), goal, 1, step);
      expect(aligned).toBe(false);
      expect(angleBetween(view, goal) / (away * (1 - 1.8 * step))).toBeCloseTo(1, 8);
    }
    expect(swingView(turnView(goal, [2e-5, 0, 0]), goal, 1, step).view).toBe(goal);
  });

  it('swings round from exactly opposite, forward and up together', () => {
    const goal: Axes = { right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1] };
    for (const turn of [[Math.PI, 0, 0], [0, Math.PI, 0], [0, 0, Math.PI]] as const) {
      let view = turnView(goal, turn), turning = 0, aligned = false, frames = 0, fastest = 0, first = 0, settled = 0;
      for (; frames < 900 && !aligned; frames++) {
        const before = view;
        ({ view, turning, aligned } = swingView(view, goal, turning, step));
        fastest = Math.max(fastest, between(before, view));
        first ||= between(before, view);
        if (!settled && angleBetween(view, goal) < SETTLED) settled = frames;
      }
      expect(aligned).toBe(true);
      expect(settled * step).toBeLessThan(6);
      expect(first).toBeLessThan(0.001);
      expect(fastest).toBeLessThan(0.02);
    }
  });
});
