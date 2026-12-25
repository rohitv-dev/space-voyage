import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import type { FlightInput } from '../src/flight/flight';
import { angleBetween, SETTLED, swingView } from '../src/flight/flyTo';
import { turnView, type Axes } from '../src/flight/flight';
import { HeartOffer } from '../src/game/heart';
import { Voyage } from '../src/game/Voyage';
import { searchAll } from '../src/ui/search';
import { displacement, move, rebase } from '../src/space/frames';
import { LIGHT_YEAR } from '../src/space/units';
import { dot, length, normalize } from '../src/space/vec3';
import { STRIDE } from '../src/world/cells';
import { cook } from '../src/world/cells.worker';
import { boötesVoid, earth, milkyWay, moon, sagittariusA, trappist1 } from '../src/world/handcrafted';
import { Space, starRecipe } from '../src/world/space';
import type { Place } from '../src/world/types';
import { step, still, ahead, cells, loadGalaxies } from './setup';
import { begin, distance, go, own, run } from './voyageSetup';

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

describe('the offer of a galaxy\'s black hole', () => {
  /** Puts the camera this many metres from a place, without flying there. */
  const put = (voyage: Voyage, place: Place, metres: number) => {
    voyage.flight = { ...voyage.flight, position: rebase(move(place.position, [0, metres, 0])) };
  };

  it('is made from Earth, not on the way to the hole or near it, and again after flying off', async () => {
    const voyage = await begin(shots.earth, earth), heart = new HeartOffer();
    expect(heart.offer(voyage)?.hole).toBe(sagittariusA);
    voyage.flyTo(trappist1.star);
    voyage.step(still, step);
    expect(heart.offer(voyage)?.hole).toBe(sagittariusA);
    voyage.flyTo(sagittariusA);
    expect(heart.offer(voyage)).toBeUndefined();
    for (let i = 0; i < 90 * 60 && voyage.trip; i++) voyage.step(still, step);
    expect(voyage.trip).toBeUndefined();
    expect(heart.offer(voyage)).toBeUndefined();
    const arrival = sagittariusA.arrival.distance * sagittariusA.radius;
    put(voyage, sagittariusA, 3.5 * arrival);
    expect(heart.offer(voyage)).toBeUndefined();
    put(voyage, sagittariusA, 4.5 * arrival);
    expect(heart.offer(voyage)?.hole).toBe(sagittariusA);
    put(voyage, sagittariusA, 3.5 * arrival);
    expect(heart.offer(voyage)?.hole).toBe(sagittariusA);
  }, 30000);

  it('is made as far out as a flight to the galaxy ends, and does not flicker at the edge', async () => {
    const voyage = await begin(shots.earth, earth), heart = new HeartOffer();
    const at = (radii: number) => {
      put(voyage, milkyWay, radii * milkyWay.radius);
      return heart.offer(voyage)?.galaxy;
    };
    const ends = milkyWay.arrival.distance;
    expect(at(1.07 * ends)).toBeUndefined();
    expect(at(1.04 * ends)).toBe(milkyWay);
    expect(at(1.07 * ends)).toBe(milkyWay);
    expect(at(1.15 * ends)).toBeUndefined();
    expect(at(1.07 * ends)).toBeUndefined();

    const galaxies = loadGalaxies();
    const space = new Space((recipe) => (recipe.kind === 'stars'
      ? (wanted) => Promise.resolve(new Float32Array(wanted.length * cook(starRecipe).capacity * STRIDE))
      : cells(recipe)), { galaxies });
    const there = new Voyage(space, viewFromShot(shots.earth), earth);
    there.jumpTo(searchAll('Andromeda Galaxy', there.places, space.catalogue)[0]);
    await there.settle();
    const away = new HeartOffer();
    expect(away.offer(there)?.galaxy.name).toBe('Andromeda Galaxy');

    // A flight ends further out than the Milky Way becomes the home of the stars, and its hole is offered still.
    there.flyTo(milkyWay);
    for (let i = 0; i < 90 * 60 && there.trip; i++) await go(there, still);
    expect(there.trip).toBeUndefined();
    expect(distance(there, milkyWay)).toBeGreaterThan(milkyWay.radius + 65536 * LIGHT_YEAR);
    expect(away.offer(there)?.hole).toBe(sagittariusA);
  });
});
