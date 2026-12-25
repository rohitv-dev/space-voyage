import { describe, expect, it, vi } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import { startFlight, type FlightInput } from '../src/flight/flight';
import { arrivalAt, planTrip, stepFlyTo } from '../src/flight/flyTo';
import { Jump, type Ways } from '../src/game/Jump';
import { readSpot, spotStore, writeSpot } from '../src/game/spot';
import { Voyage } from '../src/game/Voyage';
import { displacement, move, type Position } from '../src/space/frames';
import { AU, LIGHT_YEAR, MEGAPARSEC } from '../src/space/units';
import { dot, length, normalize, scale, sub } from '../src/space/vec3';
import { fillCells } from '../src/world/cells';
import { cook } from '../src/world/cells.worker';
import { boötesVoid, earth, handcrafted, milkyWay, sagittariusA, sun } from '../src/world/handcrafted';
import { RULES, Space, WORLD_SEED } from '../src/world/space';
import { UP, type Place } from '../src/world/types';

const step = 1 / 60;
const still: FlightInput = { move: [0, 0, 0], turn: [0, 0, 0], boost: false };
const places = handcrafted.places();
const named = (name: string) => places.find((place) => place.name === name)!;
const out = (from: Place, to: Voyage) => displacement(from.position, to.flight.position);
const elevation = (goal: Place, way: ReturnType<typeof out>) => Math.asin(dot(normalize(way), goal.axis ?? UP));

async function begin(place: Place = earth, shot: (typeof shots)[keyof typeof shots] = shots.earth): Promise<Voyage> {
  const space = new Space((recipe) => { const source = cook(recipe); return (cells) => Promise.resolve(fillCells(source, cells)); });
  const voyage = new Voyage(space, viewFromShot(shot), place);
  await voyage.settle();
  return voyage;
}

describe('where a jump arrives', () => {
  const start = startFlight(viewFromShot(shots.earth), earth);

  it('is where an automatic flight would end, for every place', () => {
    for (const goal of places) {
      const flight = arrivalAt(goal, start), way = displacement(goal.position, flight.position);
      expect(length(way) / goal.radius / goal.arrival.distance, goal.name).toBeCloseTo(1, 6);
      // Looking at the place, or at what it shows beside it.
      expect(dot(flight.forward, normalize(sub(goal.arrival.aim ?? [0, 0, 0], way))), goal.name).toBeCloseTo(1, 9);
      expect(dot(flight.right, goal.axis ?? UP), goal.name).toBeCloseTo(0, 6); // level with its equator
      if (!goal.empty) expect(Math.abs(elevation(goal, way)), goal.name).toBeCloseTo(goal.arrival.elevation, 6);
      // A flight from there has nowhere left to go.
      expect(stepFlyTo(flight, step, planTrip(flight, goal, goal)).arrived, goal.name).toBe(true);
    }
  });

  it('keeps the height it came from, over the void', () => {
    const way = displacement(boötesVoid.position, arrivalAt(boötesVoid, start).position);
    expect(elevation(boötesVoid, way)).toBeCloseTo(elevation(boötesVoid, displacement(boötesVoid.position, start.position)), 9);
  });

  it('has about two thirds of a lit world in daylight', () => {
    for (const goal of places.filter((place) => place.body?.sun)) {
      for (const from of [start, arrivalAt(sun, start), arrivalAt(sagittariusA, start)]) {
        const way = normalize(displacement(goal.position, arrivalAt(goal, from).position));
        const lit = (1 + dot(way, normalize(displacement(goal.position, goal.body!.sun!)))) / 2;
        expect(lit, goal.name).toBeGreaterThan(0.6);
        expect(lit, goal.name).toBeLessThan(0.75);
      }
    }
  });
});

describe('jumping', () => {
  it('stops the flight and all speed, and suits the pace to the new place', async () => {
    const voyage = await begin();
    voyage.flyTo(named('Jupiter'));
    for (let i = 0; i < 120; i++) voyage.step(still, step);
    voyage.jumpTo(named('Saturn'));
    await voyage.settle();
    expect(voyage.trip).toBeUndefined();
    expect(voyage.flight.velocity).toEqual([0, 0, 0]);
    const before = voyage.flight.position;
    for (let i = 0; i < 60; i++) voyage.step(still, step);
    expect(length(displacement(before, voyage.flight.position))).toBeLessThan(1);
    expect(voyage.near.name).toBe('Saturn');
    voyage.step({ ...still, move: [0, 0, 1] }, step);
    expect(length(voyage.flight.velocity)).toBeLessThan(named('Saturn').radius);
  });

  it('visits an imagined goal at once, forgotten or not, and lets go of the others', async () => {
    const voyage = await begin(sagittariusA, shots.speck);
    const look = () => {
      const found = voyage.space.stars.find(voyage.space.starsAt, true, (_x, _y, _z, distance) => distance)!;
      voyage.flight = { ...voyage.flight, forward: normalize(found.offset) };
      return voyage.lookedAt()!;
    };
    voyage.jumpTo(sun);
    await voyage.settle();
    voyage.flight = { ...voyage.flight, position: move(sun.position, [30 * LIGHT_YEAR, 0, 0]) };
    await voyage.settle();
    const first = look();
    expect(first.origin).toBe('imagined');
    voyage.jumpTo(first);
    expect(voyage.visited.map((visit) => [visit.place, visit.share])).toEqual([[first, 1]]);
    await voyage.settle();
    voyage.jumpTo(earth); // far behind, so forgotten
    expect(voyage.visited).toEqual([]);
    await voyage.settle();
    voyage.jumpTo(first);
    expect(voyage.visited).toHaveLength(1);
    expect(voyage.visited[0].place.name).toBe(first.name);
    expect(length(out(voyage.visited[0].place, voyage)) / first.radius).toBeCloseTo(first.arrival.distance, 3);
  });
});

describe('the sequence of a jump', () => {
  const run = (change: Partial<Ways> = {}) => {
    const done: string[] = [], note = (what: string) => async () => { done.push(what); };
    const jump = new Jump({
      cover: async (dark) => { done.push(dark ? `dark, held ${jump.held}` : `light, held ${jump.held}`); },
      move: (goal) => { done.push(`move to ${goal.name}, held ${jump.held}`); },
      load: note('load'), redraw: note('redraw'), resume: () => { done.push('resume'); }, report: (error) => { done.push(`report ${String(error)}`); },
      ...change,
    });
    return { jump, done };
  };

  it('moves and redraws behind the black, then comes back', async () => {
    const { jump, done } = run();
    const going = jump.to(earth);
    expect(jump.busy).toBe(true);
    await jump.to(sun); // nothing happens: one is under way
    await going;
    expect(done).toEqual(['dark, held false', 'move to Earth, held true', 'load', 'redraw', 'resume', 'light, held false']);
    expect(jump.busy).toBe(false);
  });

  it('never leaves the screen black', async () => {
    const fail = () => Promise.reject(new Error('no'));
    for (const change of [{ load: fail }, { redraw: fail }, { move: () => { throw new Error('no'); } }]) {
      const { jump, done } = run(change);
      await jump.to(earth);
      expect(done.at(-1)).toBe('light, held false');
      expect(done).toContain('report Error: no');
      expect(jump.busy || jump.held).toBe(false);
    }
  });
});

describe('a load that was overtaken', () => {
  /** A space whose cells are made only when the test says so. */
  const late = () => {
    const waiting: (() => void)[] = [];
    const space = new Space((recipe) => {
      const source = cook(recipe);
      return (cells) => new Promise((done) => waiting.push(() => done(fillCells(source, cells))));
    });
    /** Answers everything, and what is asked for on the way, until the loads end. */
    const answer = async (loads: Promise<unknown>) => {
      let over = false;
      void loads.then(() => { over = true; });
      while (!over) {
        waiting.splice(0).forEach((send) => send());
        await new Promise((next) => setTimeout(next, 1));
      }
    };
    return { space, answer };
  };
  const state = ({ starsAt, galaxiesAt, starsMoved, galaxiesMoved }: Space) => ({ starsAt, galaxiesAt, starsMoved, galaxiesMoved });
  const still3 = [0, 0, 0];

  it('leaves the camera where it has got to', async () => {
    const { space, answer } = late();
    const first = space.settle(earth.position);
    space.update(boötesVoid.position, -1);
    space.update(move(boötesVoid.position, [1e20, 0, 0]), step);
    const before = state(space);
    await answer(first);
    expect(await first).toBe(false);
    expect(state(space)).toEqual(before);
  });

  it('sees no movement when the game goes on while it waits', async () => {
    const { space, answer } = late();
    const loading = space.settle(boötesVoid.position);
    space.update(boötesVoid.position, step); // the wait gave up
    expect(space.galaxiesMoved).toEqual(still3);
    expect(space.starsMoved).toEqual(still3);
    await answer(loading);
  });

  it('changes neither cells nor pace when two jumps end the wrong way round', async () => {
    const { space, answer } = late();
    const voyage = new Voyage(space, viewFromShot(shots.earth), earth);
    const room = () => voyage['pace'].room;
    const ends: (() => void)[] = [];
    const full = space.full.bind(space);
    space.full = () => new Promise((done) => { ends.push(() => void full().then(done)); });
    const jump = (goal: Place) => { voyage.jumpTo(goal); return voyage.settle(); };
    const before = room(), first = jump(boötesVoid), second = jump(named('Saturn'));
    ends[1]();
    await answer(second);
    const there = state(space), pace = room(), cells = [...space.galaxies.cells];
    expect(pace).not.toBe(before);
    ends[0]();
    await answer(first);
    expect(state(space)).toEqual(there);
    expect([...space.galaxies.cells]).toEqual(cells);
    expect(room()).toBe(pace);
  });

  it('still suits the pace to the new place', async () => {
    const { space, answer } = late();
    const voyage = new Voyage(space, viewFromShot(shots.earth), earth);
    await answer(voyage.settle());
    voyage.jumpTo(milkyWay);
    const loading = voyage.settle();
    voyage.step(still, step); // the wait gave up
    await answer(loading);
    const { forward, right } = voyage.flight;
    voyage.flight = { ...voyage.flight, forward: scale(forward, -1), right: scale(right, -1) };
    const before = length(out(milkyWay, voyage));
    for (let i = 0; i < 3 * 60; i++) voyage.step({ ...still, move: [0, 0, 1], boost: true }, step);
    expect((length(out(milkyWay, voyage)) - before) / milkyWay.radius).toBeGreaterThan(0.5);
  });

  it('holds for a single stream too', async () => {
    const { space, answer } = late();
    const stream = space.galaxies, size = stream.sizes[0], there: Position['offset'] = [500 * size, 0, 0];
    const first = stream.settle([0, 0, 0]);
    stream.update(there, 0, -1);
    const updated = vi.spyOn(stream, 'update');
    await answer(first);
    expect(updated).not.toHaveBeenCalled();
  });
});

describe('the saved spot', () => {
  const back = async (voyage: Voyage) => {
    const spot = readSpot(writeSpot(voyage.spot))!;
    const next = await begin();
    expect(next.restore(spot)).toBe(true);
    await next.settle();
    return next;
  };

  it('comes back to within a metre deep in a planet\'s frame', async () => {
    const voyage = await begin();
    voyage.jumpTo(named('Saturn'));
    voyage.flight = { ...voyage.flight, position: move(voyage.flight.position, [1234.5, -67.8, 9]), velocity: [5, 0, 0] };
    const next = await back(voyage);
    expect(length(displacement(voyage.flight.position, next.flight.position))).toBeLessThan(1);
    expect(next.flight.forward).toEqual(voyage.flight.forward);
    expect(dot(next.flight.right, voyage.flight.right)).toBeCloseTo(1, 9);
    expect(next.flight.velocity).toEqual([0, 0, 0]);
  });

  it('comes back beside an imagined star', async () => {
    const voyage = await begin();
    voyage.jumpTo(sun);
    voyage.flight = { ...voyage.flight, position: move(sun.position, [30 * LIGHT_YEAR, 0, 0]) };
    await voyage.settle();
    const found = voyage.space.stars.find(voyage.space.starsAt, true, (_x, _y, _z, distance) => distance)!;
    voyage.flight = { ...voyage.flight, forward: normalize(found.offset) };
    const star = voyage.lookedAt()!;
    voyage.jumpTo(star);
    await voyage.settle();
    expect(voyage.spot.imagined?.kind).toBe('star');
    const next = await back(voyage);
    expect(next.near.name).toBe(star.name);
    expect(next.visited[0].share).toBe(1);
    expect(length(sub(displacement(next.near.position, next.flight.position), out(star, voyage)))).toBeLessThan(1);
    expect(length(displacement(voyage.flight.position, next.flight.position))).toBeLessThan(0.001 * AU);
  });

  it('comes back beside the second of two imagined stars', async () => {
    const voyage = await begin();
    voyage.jumpTo(sun);
    voyage.flight = { ...voyage.flight, position: move(sun.position, [30 * LIGHT_YEAR, 0, 0]) };
    await voyage.settle();
    const lookAt = (nth: number) => {
      // The nearest, then the nearest beyond it.
      const found = voyage.space.stars.find(voyage.space.starsAt, true, (_x, _y, _z, distance) => (distance > nth ? distance : Infinity))!;
      voyage.flight = { ...voyage.flight, forward: normalize(found.offset) };
      return { star: voyage.lookedAt()!, distance: found.distance };
    };
    const first = lookAt(0), second = lookAt(first.distance * 1.001);
    expect(second.star).not.toBe(first.star);
    voyage.jumpTo(second.star);
    await voyage.settle();
    const next = await back(voyage);
    expect(next.near.name).toBe(second.star.name);
    expect(length(displacement(voyage.flight.position, next.flight.position))).toBeLessThan(0.001 * AU);
  });

  it('comes back in the void and far out', async () => {
    const voyage = await begin();
    voyage.jumpTo(boötesVoid);
    await voyage.settle();
    const next = await back(voyage);
    expect(length(displacement(voyage.flight.position, next.flight.position))).toBeLessThan(0.001 * MEGAPARSEC);
  });

  it('refuses anything that makes no sense', async () => {
    const voyage = await begin();
    const good = JSON.parse(writeSpot(voyage.spot)) as Record<string, unknown>;
    const star = { kind: 'star', cell: [0, 1, 2, 3], index: 0, values: [0.5, 0.5, 0.5, 1, 0.5, 0.5, 0, 0] };
    expect(readSpot(JSON.stringify(good))).toBeDefined();
    const wrong: Record<string, unknown>[] = [
      { version: 1 }, { seed: WORLD_SEED + 1 }, { rules: RULES - 1 }, { real: { kind: 'star', key: 'x' } }, { real: 7 }, { near: 3 }, { offset: [1, 2] }, { offset: [1, 2, null] }, { offset: [1e40, 0, 0] },
      { forward: [2, 0, 0] }, { up: good.forward }, { fov: 0 }, { imagined: 'star' }, { imagined: { ...star, kind: 'moon' } },
      { imagined: { ...star, values: [1, 2, 3] } }, { imagined: { ...star, cell: [0, 1.5, 0, 0] } }, { imagined: { ...star, index: -1 } },
      { imagined: { ...star, kind: 'galaxy', values: [0.5, 0.5, 0.5, 1, -1, 0, 0, 0] } },
    ];
    for (const change of wrong) expect(readSpot(JSON.stringify({ ...good, ...change })), JSON.stringify(change)).toBeUndefined();
    for (const text of ['', 'null', '7', '{', '[]']) expect(readSpot(text), text).toBeUndefined();

    const spot = voyage.spot, before = voyage.flight;
    expect(voyage.restore({ ...spot, near: 'Vulcan' })).toBe(false);
    expect(voyage.restore({ ...spot, offset: [earth.radius / 2, 0, 0] })).toBe(false); // inside the Earth
    expect(voyage.restore({ ...spot, imagined: { ...star, kind: 'star', cell: [99, 0, 0, 0] } })).toBe(false);
    expect(voyage.restore({ ...spot, imagined: { ...star, kind: 'star', cell: [0, 1, 2, 3] } })).toBe(false); // not the star it names
    expect(voyage.visited).toEqual([]);
    expect(voyage.flight).toBe(before);
  });

  it('is forgotten when broken, and does no harm where storage is blocked', async () => {
    const kept = new Map<string, string>([['space-voyage-spot', '{']]);
    const store = spotStore(() => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); }, removeItem: (k) => { kept.delete(k); } }));
    expect(store.load()).toBeUndefined();
    expect(kept.size).toBe(0);
    const spot = (await begin()).spot;
    store.save(spot);
    expect(store.load()?.near).toBe(spot.near);
    const blocked = spotStore(() => { throw new Error('blocked'); });
    expect(blocked.load()).toBeUndefined();
    blocked.save(spot);
    blocked.forget();
  });
});
