import { describe, expect, it } from 'vitest';
import type { FlightInput } from '../src/flight/flight';
import type { Visited } from '../src/render/Layer';
import { VolumeChoice } from '../src/render/galaxy/VolumeChoice';
import { displacement, move, rebase, type Position } from '../src/space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../src/space/units';
import { dot, length, normalize, scale, type Vec3 } from '../src/space/vec3';
import { type Found } from '../src/world/cells';
import { milkyWayFrame, universe } from '../src/world/handcrafted';
import type { Place } from '../src/world/types';
import { step, still, ahead, pixelAngle, view, aimed } from './setup';
import { newSpace, OUT, voyageAt, beside, turnTo, starsOf, nameOf, Watch, run, keepNear, away } from './lightsSetup';

describe('each imagined star is drawn once', () => {
  for (const [what, level] of [['the smallest cells', 0], ['cells of 512 light-years', 6]] as const) {
    it(`flying by F to one from ${what}`, async () => {
      const space = newSpace(), [target] = await starsOf(space, level, 1), watch = new Watch(target);
      const voyage = await beside(space, target.at, Math.max(1, 0.02 * target.size));
      watch.frame(voyage, true);
      const place = voyage.lookedAt()!;
      expect(length(displacement(place.position, target.at))).toBeLessThan(1e-9 * LIGHT_YEAR);
      expect(voyage.lookedAt()).toBe(place);
      voyage.flyTo(place);
      await run(voyage, 90 * 60, still, () => watch.frame(voyage, true), () => !voyage.trip);
      expect(voyage.trip).toBeUndefined();
      expect(voyage.visited.find((one) => one.place === place)!.share).toBe(1);
      expect(away(voyage, place.position) / place.radius).toBeCloseTo(6, 0);
    }, 120000);

    it(`reaching one from ${what} by hand`, async () => {
      const space = newSpace(), [target] = await starsOf(space, level, 1), watch = new Watch(target);
      let years = 1.5 * Math.max(1, 0.02 * target.size);
      const voyage = await beside(space, target.at, years);
      const own = () => voyage.visited.find((one) => nameOf(one.found) === nameOf(target.found));
      // Drifting in, slowly enough to be noticed.
      while ((own()?.share ?? 0) < 1) {
        years *= 0.985;
        expect(years).toBeGreaterThan(0.005 * target.size);
        voyage.flight = { ...voyage.flight, position: rebase(move(target.at, scale(OUT, years * LIGHT_YEAR))) };
        await run(voyage, 1, still, () => watch.frame(voyage, true));
      }
      expect(years).toBeLessThan(0.02 * target.size);
      const { place } = own()!;
      turnTo(voyage, place.position);
      // Then the keys alone.
      await run(voyage, 120 * 60, ahead, () => watch.frame(voyage, true), () => away(voyage, place.position) < 3 * place.radius);
      expect(away(voyage, place.position)).toBeLessThan(3 * place.radius);
      expect(away(voyage, place.position)).toBeGreaterThanOrEqual(1.29 * place.radius);
    }, 120000);
  }

  it('through stopping early, going elsewhere, turning back, and coming back after it was forgotten', async () => {
    const space = newSpace(), [a, ...others] = await starsOf(space, 0, 8);
    const voyage = await beside(space, a.at, 2);
    // One with no named place behind either of the two, which looking would pick instead.
    const clear = (from: Position, to: Position) => voyage.places.every((place) => {
      const way = displacement(from, place.position);
      if (length(way) < place.radius) return true;
      return Math.acos(dot(normalize(way), normalize(displacement(from, to)))) - place.radius / length(way) > 0.2;
    });
    const b = others.find((other) => clear(a.at, other.at) && clear(other.at, a.at) && clear(voyage.flight.position, other.at))!;
    const first = new Watch(a), second = new Watch(b);
    const frames = milkyWayFrame.children.length;
    const both = () => { first.frame(voyage, false); second.frame(voyage, false); };
    const go = async (at: Position, seconds: number) => {
      turnTo(voyage, at);
      await space.full();
      const place = voyage.lookedAt()!;
      expect(length(displacement(place.position, at))).toBeLessThan(1e-9 * LIGHT_YEAR);
      voyage.flyTo(place);
      await run(voyage, seconds * 60, still, both, () => !voyage.trip);
      voyage.stop();
      return place;
    };
    const starA = await go(a.at, 0.8);
    const starB = await go(b.at, 0.6); // soon more than the light-years off at which A is forgotten
    // A is still there, whole.
    expect(voyage.visited.find((one) => one.place === starA)?.share).toBe(1);
    expect(starB).not.toBe(starA);
    expect(await go(a.at, 90)).toBe(starA);
    expect(voyage.visited.find((one) => one.place === starA)?.share).toBe(1);

    // Away by hand until both are forgotten.
    turnTo(voyage, a.at);
    await run(voyage, 90 * 60, { ...still, move: [0, 0, -1], boost: true }, both,
      () => !voyage.places.includes(starA) && !voyage.places.includes(starB));
    expect(voyage.places).not.toContain(starA);
    expect(voyage.places).not.toContain(starB);
    expect(milkyWayFrame.children.length).toBe(frames);
    // Chosen from a list that was opened before it went.
    voyage.flyTo(starA);
    const again = voyage.trip!.goal;
    expect(again).not.toBe(starA);
    expect(length(displacement(again.position, a.at))).toBeLessThan(1e-9 * LIGHT_YEAR);
    await run(voyage, 90 * 60, still, () => first.frame(voyage, false), () => !voyage.trip);
    expect(away(voyage, again.position) / again.radius).toBeCloseTo(6, 0);
  }, 120000);

  it('keeps the one left behind until it is far, then lets its frame go', async () => {
    const space = newSpace(), [a, b] = await starsOf(space, 0, 2);
    const voyage = await beside(space, a.at, 0.5);
    const frames = milkyWayFrame.children.length;
    const starA = voyage.lookedAt()!;
    voyage.flyTo(starA);
    await run(voyage, 90 * 60, still, () => undefined, () => !voyage.trip);
    turnTo(voyage, b.at);
    voyage.flyTo(voyage.lookedAt()!);
    const share = () => voyage.visited.find((one) => one.place === starA)?.share;
    let last = 1;
    await run(voyage, 90 * 60, still, () => {
      const now = share() ?? 0;
      if (away(voyage, starA.position) < 5 * LIGHT_YEAR) expect(now).toBe(1);
      expect(last - now).toBeLessThan(0.06);
      last = now;
    }, () => !voyage.trip);
    await run(voyage, 90 * 60, { ...still, move: [0, 0, -1], boost: true }, () => undefined, () => !voyage.places.includes(starA));
    expect(voyage.places).not.toContain(starA);
    await run(voyage, 90 * 60, { ...still, move: [0, 0, -1], boost: true }, () => undefined, () => !voyage.visited.length);
    expect(milkyWayFrame.children.length).toBe(frames);
  });

  it('joins the pace of free flight without a jolt', async () => {
    const space = newSpace(), [target] = await starsOf(space, 6, 1);
    const voyage = await beside(space, target.at, 0.015 * target.size);
    const room = () => (voyage as unknown as { pace: { room: number } }).pace.room;
    const open = room(), d = away(voyage, target.at);
    // A throttle so light that the speed covers the distance in a second and more.
    const gentle: FlightInput = { ...still, move: [0, 0, (0.8 * d) / (0.45 * open)] };
    expect(open).toBeGreaterThan(3 * d);
    let last = 0, worst = 1;
    for (let i = 0; i < 180; i++) {
      voyage.step(gentle, step);
      const speed = length(voyage.flight.velocity);
      if (i > 2 && voyage.visited.length && voyage.visited[0].share < 1) worst = Math.max(worst, last / speed);
      last = speed;
    }
    expect(voyage.visited.length).toBe(1);
    expect(voyage.visited[0].share).toBe(1);
    expect(worst).toBeLessThan(1.3);
    expect(room()).toBeLessThan(1.01 * d);
  });

  it('keeps no more than four at once, letting the furthest go gently', async () => {
    const space = newSpace(), targets = await starsOf(space, 0, 6);
    const voyage = await beside(space, targets[0].at, 2);
    const frames = milkyWayFrame.children.length;
    for (const target of targets) {
      turnTo(voyage, target.at);
      voyage.flyTo(voyage.lookedAt()!);
      keepNear(voyage);
      await run(voyage, 40, still, () => expect(voyage.visited.filter((one) => one.share > 0).length).toBeLessThanOrEqual(4));
      voyage.stop();
    }
    await run(voyage, 120, still, () => undefined);
    expect(voyage.visited.length).toBe(4);
    expect(milkyWayFrame.children.length).toBe(frames + voyage.visited.length);
  });

  it('still shows one asked for again while it was leaving to make room', async () => {
    const space = newSpace(), targets = await starsOf(space, 0, 5);
    const voyage = await beside(space, targets[0].at, 2);
    const places: Place[] = [];
    for (const target of targets) {
      turnTo(voyage, target.at);
      places.push(voyage.lookedAt()!);
      voyage.flyTo(places.at(-1)!);
      keepNear(voyage);
      await run(voyage, target === targets[4] ? 6 : 40, still, () => undefined);
      voyage.stop();
    }
    const leaving = (voyage.visited as readonly (Visited & { evicted: boolean })[]).find((one) => one.evicted);
    expect(leaving).toBeDefined();
    const goal = leaving!.place;
    voyage.flyTo(goal);
    await run(voyage, 90, still, () => expect(voyage.visited.filter((one) => one.share > 0).length).toBeLessThanOrEqual(4));
    expect(voyage.visited.find((one) => one.place === goal)?.share).toBe(1);
  });

  it('never hides the wrong star once a slot of the stream is filled anew', async () => {
    const space = newSpace(), [target] = await starsOf(space, 0, 1), { id } = target.found;
    const number = space.stars.objectAt(id);
    expect(number).toBeGreaterThanOrEqual(0);
    await space.settle(move(target.at, [40 * LIGHT_YEAR, 0, 0])); // the cell that takes its slot is five cells on
    expect(space.stars.objectAt(id)).toBe(-1);
    await space.settle(target.at);
    expect(space.stars.objectAt(id)).toBe(number);
  });
});

describe('imagined galaxies', () => {
  it('are visited by hand before their volume would show, which takes over from just that sprite', async () => {
    const space = newSpace(), start: Position = { frame: universe, offset: [30, 10, -20] };
    await space.settle(start);
    const one = space.galaxies.find(space.galaxiesAt, false, (_x, _y, _z, d, data, at) => (data[at + 4] < 0.01 ? Infinity : d))!;
    const v = one.values, at: Position = { frame: universe, offset: one.at };
    const voyage = await voyageAt(space, move(at, scale(OUT, 47 * v[4] * MEGAPARSEC)), at);
    await run(voyage, 60, still, () => undefined);
    const visit = voyage.visited.find((other) => nameOf(other.found) === nameOf(one))!;
    expect(visit.share).toBe(1);

    const choice = new VolumeChoice(), choose = (seconds: number) =>
      choice.choose([visit.place], voyage.visited, aimed(voyage.flight.position, visit.place.position), view, pixelAngle, seconds);
    expect(choose(-1)).toBeUndefined();
    voyage.flight = { ...voyage.flight, position: rebase(move(visit.place.position, scale(OUT, 15 * visit.place.radius))) };
    expect(choose(step)!.presence).toBe(0);
    for (let i = 0; i < 30; i++) choose(step);
    const full = choose(step)!;
    expect(full.presence).toBeGreaterThan(0.5);
    expect(full.standIn).toEqual([{ found: visit.found, share: full.presence }]);
  });

  it('never swap one volume for another at once', () => {
    const at = (x: number, name: string): Place => ({
      name, origin: 'imagined', position: { frame: universe, offset: [x, 0, 0] }, radius: 0.01 * MEGAPARSEC, closest: 0,
      arrival: { distance: 2.6, elevation: 0.6 }, galaxy: { seed: 1, arms: 2, pitch: 0.3, turn: 0, disc: 0.2, thickness: 0.01, bulge: 0.03, bar: 0 },
    });
    const places = [at(0, 'one'), at(0.3, 'two')], between: Position = { frame: universe, offset: [0.15, 0, 0] };
    const visited = places.map((place, index): Visited => ({ place, kind: 'galaxy', share: 1, found: { id: { from: 'catalogue', key: index } } as Found }));
    const choice = new VolumeChoice(), pose = (x: number) => aimed({ frame: universe, offset: [x, 0, 0.15] }, between);
    let last = choice.choose(places, visited, pose(0.1), view, pixelAngle, -1)!;
    let swaps = 0;
    for (let i = 0; i < 90; i++) {
      // The camera jumps past the middle: the other is now the larger one.
      const now = choice.choose(places, visited, pose(0.2), view, pixelAngle, step)!;
      if (now.galaxy !== last.galaxy) {
        swaps++;
        expect(last.presence).toBeLessThan(0.02);
        expect(now.presence).toBeLessThan(0.02);
      } else if (i) expect(Math.abs(now.presence - last.presence)).toBeLessThan(0.1);
      expect(now.standIn[0].found.id).toEqual({ from: 'catalogue', key: places.indexOf(now.galaxy) });
      last = now;
    }
    expect(swaps).toBe(1);
    expect(last.galaxy.name).toBe('two');
    expect(last.presence).toBeGreaterThan(0.3);
  });
});

describe('which galaxy gets the volume', () => {
  const galaxy = (name: string, offset: Vec3, radius = 0.01, origin: Place['origin'] = 'imagined'): Place => ({
    name, origin, position: { frame: universe, offset }, radius: radius * MEGAPARSEC, closest: 0,
    arrival: { distance: 2.6, elevation: 0.6 }, galaxy: { seed: 1, arms: 2, pitch: 0.3, turn: 0, disc: 0.2, thickness: 0.01, bulge: 0.03, bar: 0 },
  });
  const visitsOf = (places: readonly Place[]) => places.map((place, index): Visited => ({ place, kind: 'galaxy', share: 1, found: { id: { from: 'catalogue', key: index } } as Found }));
  const eye: Position = { frame: universe, offset: [0, 0, 0] };
  /** A camera at the origin, turned by an angle from -z towards +x. */
  const turned = (angle: number) => aimed(eye, { frame: universe, offset: [Math.sin(angle), 0, -Math.cos(angle)] });
  const chooser = (places: readonly Place[]) => {
    const choice = new VolumeChoice(), visited = visitsOf(places);
    return (angle: number, seconds = step, frames = 1) => {
      let chosen;
      for (let i = 0; i < frames; i++) chosen = choice.choose(places, visited, turned(angle), view, pixelAngle, seconds);
      return chosen;
    };
  };

  it('is never one behind the camera, however large', () => {
    const ahead = galaxy('ahead', [0, 0, -0.2]), behind = galaxy('behind', [0, 0, 0.12]);
    const look = chooser([ahead, behind]);
    expect(look(0, -1)!.galaxy).toBe(ahead);
    expect(look(0, step, 60)!.galaxy).toBe(ahead);
    expect(look(Math.PI, step, 60)!.galaxy).toBe(behind);
    expect(look(0, step, 60)!.galaxy).toBe(ahead);
  });

  it('is found already there on turning, and stays while nothing else is in view', () => {
    const one = galaxy('one', [0, 0, -0.15]), look = chooser([one]);
    expect(look(0, -1)!.presence).toBeGreaterThan(0.5);
    const full = look(0)!.presence;
    for (const angle of [0.5, 1.2, 2, 3, 1.2, 0]) expect(look(angle)!.presence).toBeCloseTo(full, 9);
    // Just outside the picture still counts: half its width is 40 degrees.
    const other = chooser([galaxy('near', [0, 0, -0.15]), galaxy('far', [-0.2, 0, 0])]);
    expect(other(-Math.PI / 2, -1)!.galaxy.name).toBe('far');
    expect(other((-48 * Math.PI) / 180, step, 60)!.galaxy.name).toBe('near');
  });

  it('does not pass back and forth between two of nearly one size', () => {
    const places = [galaxy('one', [-0.05, 0, -0.2]), galaxy('two', [0.05, 0, -0.19])];
    const choice = new VolumeChoice(), visited = visitsOf(places);
    const at = (x: number) => choice.choose(places, visited, aimed({ frame: universe, offset: [x, 0, 0] }, { frame: universe, offset: [x, 0, -1] }), view, pixelAngle, step)!;
    const first = at(0).galaxy;
    // Each in turn a little the larger.
    for (let i = 0; i < 300; i++) expect(at(0.008 * Math.sin(i / 5)).galaxy).toBe(first);
  });

  it('is the Milky Way from inside, whichever way one looks', () => {
    const inside = galaxy('the Milky Way', [0, 0, 0.005], 0.016, 'handcrafted'), far = galaxy('far', [0, 0, -0.1]);
    const look = chooser([inside, far]);
    for (const angle of [0, 1.5, Math.PI]) expect(look(angle, -1)!.galaxy).toBe(inside);
  });
});
