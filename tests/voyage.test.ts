// @ts-expect-error the game has no Node types; only this test reads files
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import type { FlightInput } from '../src/flight/flight';
import { angleBetween, SETTLED, swingView } from '../src/flight/flyTo';
import { turnView, type Axes } from '../src/flight/flight';
import { HeartOffer } from '../src/game/heart';
import { readSpot, writeSpot } from '../src/game/spot';
import { Voyage } from '../src/game/Voyage';
import { searchAll } from '../src/ui/search';
import { readGalaxies } from '../src/world/catalogue/read';
import { displacement, move, rebase } from '../src/space/frames';
import { AU, LIGHT_YEAR, MEGAPARSEC } from '../src/space/units';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../src/space/vec3';
import { fillCells, STRIDE } from '../src/world/cells';
import { cook } from '../src/world/cells.worker';
import { boötesVoid, daphnis, earth, handcrafted, milkyWay, milkyWayFrame, moon, sagittariusA, saturn, trappist1, universe } from '../src/world/handcrafted';
import { nearest, room } from '../src/world/nearest';
import { orbitTo } from '../src/world/orbiting';
import { rbh1, runawayTrail, trailShape } from '../src/world/runaway';
import { Space, starRecipe } from '../src/world/space';
import type { Place } from '../src/world/types';
import { cachedCells } from './cachedCells';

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

const cells = cachedCells();
/** A game without stars, to save time: between galaxies they have no say in the pace. */
async function starless(shot: (typeof shots)[keyof typeof shots], place: Place): Promise<Voyage> {
  const space = new Space((recipe) => recipe.kind === 'stars'
    ? (wanted) => Promise.resolve(new Float32Array(wanted.length * cook(starRecipe).capacity * STRIDE))
    : cells(recipe));
  for (const { orbit } of handcrafted.places()) if (orbit) orbitTo(orbit, 0);
  const voyage = new Voyage(space, viewFromShot(shot), place);
  await voyage.settle();
  return voyage;
}
const speed = (voyage: Voyage) => length(voyage.flight.velocity) / MEGAPARSEC;
async function go(voyage: Voyage, input: FlightInput): Promise<void> {
  voyage.step(input, step);
  for (let i = 0; i < 4; i++) await Promise.resolve(); // lets new cells arrive
}
const boosted: FlightInput = { ...ahead, boost: true };
/** A view of the Milky Way from far enough out that galaxies set the pace. */
const farOut = (yaw: number, elevation: number) => starless({ ...shots['milky-way'], distance: 300, yaw, elevation }, milkyWay);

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

  it('flies steadily past the galaxies, and still stops before one ahead', async () => {
    // A course with no galaxy dead ahead.
    const passing = await farOut(20, 50);
    let fastest = 0, worst = 1;
    for (let i = 0; i < 40 * 60; i++) {
      await go(passing, boosted);
      if (i < 15 * 60) continue;
      fastest = Math.max(fastest, speed(passing));
      worst = Math.min(worst, speed(passing) / fastest);
    }
    expect(worst).toBeGreaterThan(1 / 3);

    // At speed, turned at a galaxy far ahead, or so many degrees beside it. Flies for 8 s, and lets go of the keys so many megaparsecs before it.
    const approach = async (boost: boolean, letGo = 0, beside = 0) => {
      const voyage = await farOut(170, 0);
      for (let i = 0; i < 9 * 60; i++) await go(voyage, boosted);
      const { forward, up, drive, velocity } = voyage.flight, { stream, at } = voyage.space.streamsOf('galaxy')[0];
      const goal = stream.find(at, false, (x, y, z, d) => (d > 16 && x * forward[0] + y * forward[1] + z * forward[2] > 0.95 * d ? d : Infinity))!;
      const straight = normalize(goal.offset), aim = (beside * Math.PI) / 180;
      const way = normalize(add(straight, scale(normalize(cross(straight, up)), Math.tan(aim)))), right = normalize(cross(way, up));
      voyage.flight = { ...voyage.flight, forward: way, right, up: cross(right, way), drive: scale(way, length(drive)), velocity: scale(way, length(velocity)) };
      /** Megaparsecs to go, negative once past. */
      const left = () => { const to = sub(goal.at, voyage.space.galaxiesAt); return Math.sign(dot(to, way)) * length(to); };
      let released = false;
      for (let i = 0; i < 8 * 60; i++) {
        released ||= left() < letGo;
        await go(voyage, released ? still : { ...ahead, boost });
      }
      return { radii: left() / goal.values[4], speed: speed(voyage) };
    };
    const held = await approach(false);
    expect(held.radii).toBeGreaterThan(0);
    expect(held.radii).toBeLessThan(10);
    expect(held.speed).toBeLessThan(0.05);
    // Only roughly at it: it is in the way only for a player who lets go.
    const released = await approach(true, 15, 2);
    expect(released.radii).toBeGreaterThan(0);
    expect(released.speed).toBeLessThan(0.01);
  }, 60000);

  it('slows without a jolt when the keys are let go', async () => {
    const voyage = await farOut(20, 50);
    voyage['visits']['reach'] = () => {}; // a visited place takes over the pace by a rule of its own
    for (let i = 0; i < 5 * 60; i++) await go(voyage, boosted);
    let worst = 1;
    for (let turn = 0; turn < 8; turn++) {
      for (let i = 0; i < 90; i++) {
        const before = speed(voyage);
        await go(voyage, still);
        worst = Math.min(worst, speed(voyage) / before);
      }
      for (let i = 0; i < 150; i++) await go(voyage, boosted);
    }
    expect(worst).toBeGreaterThan(0.85);
  }, 30000);

  it('does not brake for a visited galaxy that it passes well aside', async () => {
    const voyage = await farOut(170, 0);
    for (let i = 0; i < 5 * 60; i++) await go(voyage, ahead);
    const way = normalize(voyage.flight.velocity), { stream, at } = voyage.space.streamsOf('galaxy')[0];
    // The first galaxy on ahead that the line of flight misses by about 20 of its radii.
    const goal = stream.find(at, false, (x, y, z, d, data, start) => {
      const along = dot([x, y, z], way), miss = Math.sqrt(Math.max(0, d * d - along * along)) / data[start + 4];
      return along > 0 && d > 60 * data[start + 4] && miss > 15 && miss < 25 ? along : Infinity;
    })!;
    const to = () => sub(goal.at, voyage.space.galaxiesAt);
    let place: Place | undefined, passed = false, worst = 1;
    const speeds: number[] = [];
    for (let i = 0; i < 4 * 60; i++) {
      // At this speed it is not visited by itself, so as when the player picks it, at the distance where it would be.
      if (!place && length(to()) < 48 * goal.values[4]) place = voyage['visits'].visit(goal, 'galaxy');
      if (!passed && dot(to(), way) < 0) {
        passed = true;
        expect(voyage.visited.some((visit) => visit.place === place)).toBe(true);
      }
      await go(voyage, ahead);
      worst = Math.min(worst, speed(voyage) / Math.max(speed(voyage), ...speeds.slice(-60)));
      speeds.push(speed(voyage));
    }
    expect(passed).toBe(true);
    expect(worst).toBeGreaterThan(0.7);
  }, 30000);

  it('does not brake for the Milky Way that it passes well aside', async () => {
    const voyage = await farOut(20, 50);
    voyage['visits']['reach'] = () => {};
    // A line that passes it 1 Mpc aside, from 4 Mpc before to 3 Mpc past.
    const way: Vec3 = [1, 0, 0], side: Vec3 = [0, 1, 0], from = () => displacement(milkyWay.position, voyage.flight.position);
    const start = scale(add(scale(way, -4), side), MEGAPARSEC);
    voyage.flight = { ...voyage.flight, position: move(voyage.flight.position, sub(start, from())), forward: way, right: side, up: cross(side, way) };
    await voyage.settle();
    const speeds: number[] = [];
    let worst = 1;
    for (let i = 0; i < 40 * 60 && dot(from(), way) < 3 * MEGAPARSEC; i++) {
      await go(voyage, boosted);
      worst = Math.min(worst, speed(voyage) / Math.max(speed(voyage), ...speeds.slice(-60)));
      speeds.push(speed(voyage));
    }
    expect(dot(from(), way)).toBeGreaterThanOrEqual(3 * MEGAPARSEC);
    expect(worst).toBeGreaterThan(0.7);
  }, 30000);

  it('keeps the slow pace beside RBH-1, and no jump where its trail takes over', async () => {
    const voyage = await starless(shots['runaway-hole'], rbh1);
    await go(voyage, still);
    expect(voyage['pace'].room).toBe(room(rbh1, voyage.flight.position));

    // Round it 300,000 light-years out, from the side where it is the nearest to where its trail is.
    const [back, up] = trailShape.axes, names = new Set<string>();
    let last = 0, step = 0;
    for (let degrees = -90; degrees <= 90; degrees += 0.5) {
      const angle = (degrees * Math.PI) / 180, way = add(scale(back, -Math.cos(angle)), scale(up, Math.sin(angle)));
      voyage.flight = { ...voyage.flight, position: move(rbh1.position, scale(way, 3e5 * LIGHT_YEAR)) };
      names.add(nearest(handcrafted.places(), voyage.flight.position).name);
      const now = voyage['pace']['realRoom']();
      if (last) step = Math.max(step, Math.abs(Math.log(now / last)));
      last = now;
    }
    expect(names).toEqual(new Set([rbh1.name, runawayTrail.name]));
    expect(step).toBeLessThan(0.05);
  }, 30000);

  it('soon finds its pace after taking over a fast flight', async () => {
    const voyage = await starless(shots.earth, earth);
    voyage.flyTo(boötesVoid);
    for (let i = 0; i < 76 * 60; i++) await go(voyage, still);
    expect(voyage.trip).toBeDefined();
    for (let i = 0; i < 2 * 60; i++) await go(voyage, ahead);
    expect(speed(voyage)).toBeLessThan(17);
  }, 30000);

  it('shows no speed soon after landing by a galaxy, and its own again in free flight', async () => {
    const voyage = await starless(shots.earth, earth);
    // Out from where a jump ends, so that the flight comes straight in.
    voyage.jumpTo(milkyWay);
    const out = scale(displacement(milkyWay.position, voyage.flight.position), 3);
    voyage.flight = { ...voyage.flight, position: move(milkyWay.position, out) };
    voyage.flyTo(milkyWay);
    let before = 0;
    for (let i = 0; i < 90 * 60 && voyage.trip; i++) {
      before = voyage.speed;
      voyage.step(still, step);
    }
    expect(voyage.trip).toBeUndefined();
    expect(before).toBeGreaterThan(0);
    run(voyage, 2 * 60);
    expect(voyage.speed).toBe(0);
    expect(length(voyage.flight.velocity)).toBeGreaterThan(500); // still fading, and the label would count it
    run(voyage, 2 * 60, ahead);
    expect(voyage.speed).toBe(length(voyage.flight.velocity));
    expect(voyage.speed).toBeGreaterThan(0);
  });

  it('starts gently by hand after a flight, and can still go close', async () => {
    const voyage = await begin(shots.speck, sagittariusA);
    voyage.flyTo(sagittariusA);
    for (let i = 0; i < 90 * 60 && voyage.trip; i++) voyage.step(still, step);
    expect(voyage.trip).toBeUndefined();
    const radii = () => voyage.distance(sagittariusA), fast = { ...ahead, pace: 3 };
    run(voyage, 60, fast);
    const early = radii();
    run(voyage, 90, fast);
    const later = radii();
    run(voyage, 10 * 60, fast);
    console.log(`by the hole: ${early.toFixed(2)}, ${later.toFixed(2)}, ${radii().toFixed(2)} radii`);
    expect(early).toBeGreaterThan(20);
    expect(later).toBeGreaterThan(8);
    expect(radii()).toBeLessThan(2);
  }, 30000);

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

    const file = (name: string) => readFileSync(new URL(`../public/catalogue/${name}`, import.meta.url));
    const galaxies = readGalaxies(new Uint8Array(file('galaxies.bin')).buffer, JSON.parse(String(file('galaxy-names.json'))));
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
