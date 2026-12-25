import { describe, expect, it } from 'vitest';
import { shots } from '../src/debug/shots';
import { displacement, move } from '../src/space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../src/space/units';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../src/space/vec3';
import { boötesVoid, earth, handcrafted, milkyWay, sagittariusA } from '../src/world/handcrafted';
import { nearest, room } from '../src/world/nearest';
import { rbh1, runawayTrail, trailShape } from '../src/world/runaway';
import type { Place } from '../src/world/types';
import { step, still, ahead } from './setup';
import { begin, starless, speed, go, boosted, farOut, run } from './voyageSetup';

describe('a voyage', () => {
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
