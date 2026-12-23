import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import type { FlightInput } from '../src/flight/flight';
import { Voyage } from '../src/game/Voyage';
import { Hush, VOID_SKY } from '../src/render/cells/voidSky';
import { nearestText } from '../src/ui/words';
import { displacement, move } from '../src/space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../src/space/units';
import { length } from '../src/space/vec3';
import { fillCells } from '../src/world/cells';
import { cook } from '../src/world/cells.worker';
import { boötesVoid, earth, handcrafted, milkyWay, surveys } from '../src/world/handcrafted';
import { Space } from '../src/world/space';
import { depthAt } from '../src/world/surveys';
import { nearestGalaxy } from '../src/world/whereabouts';

const step = 1 / 60;
const still: FlightInput = { move: [0, 0, 0], turn: [0, 0, 0], boost: false };
const radius = boötesVoid.radius;
/** At a distance from the middle of the void, in its radii, on the side of the Milky Way. */
const at = (radii: number) => {
  const out = displacement(boötesVoid.position, milkyWay.position), far = length(out);
  return move(boötesVoid.position, [out[0], out[1], out[2]].map((x) => (x / far) * radii * radius) as [number, number, number]);
};
/** The share of its light a galaxy keeps, as placeCellGalaxy works it out. d: its distance in megaparsecs. */
const kept = (hush: Hush, d: number) => {
  const [from, by] = VOID_SKY.behind, t = Math.min(1, Math.max(0, (d / hush.radius - from) / (by - from)));
  const wall = VOID_SKY.trace * (1 - t * t * (3 - 2 * t));
  return 1 + (wall - 1) * hush.depth;
};

describe('the depth inside a known void', () => {
  it('runs from 0 at the edge to 1 well inside, for that region only', () => {
    expect(depthAt(surveys, at(2)).depth).toBe(0);
    expect(depthAt(surveys, at(1.000001)).depth).toBe(0);
    expect(depthAt(surveys, at(0.999)).depth).toBeGreaterThan(0);
    expect(depthAt(surveys, at(0.999)).depth).toBeLessThan(0.01);
    expect(depthAt(surveys, at(0.5)).depth).toBeCloseTo(1, 9);
    expect(depthAt(surveys, boötesVoid.position).depth).toBe(1);
    expect(depthAt(surveys, at(0.5)).radius).toBe(radius);
    expect(depthAt(surveys, milkyWay.position).depth).toBe(0); // the Local Group is surveyed, not empty
  });

  it('leaves a trace of the walls, and nothing of what lies well behind', () => {
    const hush = new Hush();
    hush.update(surveys, boötesVoid.position, -1);
    expect(hush.depth).toBe(1);
    expect(kept(hush, hush.radius)).toBeCloseTo(VOID_SKY.trace, 9);
    expect(kept(hush, 2.5 * hush.radius)).toBeCloseTo(0, 9);
    hush.update(surveys, milkyWay.position, -1);
    expect(kept(hush, 100)).toBe(1);
  });

  it('changes gently on the automatic flight, there and back', async () => {
    const space = new Space((recipe) => { const source = cook(recipe); return (cells) => Promise.resolve(fillCells(source, cells)); });
    const voyage = new Voyage(space, viewFromShot(shots.earth), earth);
    await space.settle(voyage.flight.position);
    const hush = new Hush();
    for (const goal of [boötesVoid, earth]) {
      voyage.flyTo(goal);
      let time = 0, begun = 0, done = 0, steepest = 0;
      const walls = [0.5, 1, 1.4, 2.5].map((radii) => kept(hush, radii * hush.radius));
      while (voyage.trip && time < 120) {
        voyage.step(still, step);
        time += step;
        const before = hush.depth;
        hush.update(surveys, voyage.flight.position, step);
        const inward = goal === boötesVoid;
        if (!begun && hush.depth !== before) begun = time;
        if (!done && (inward ? hush.depth === 1 : hush.depth === 0)) done = time;
        walls.forEach((last, i) => {
          walls[i] = kept(hush, [0.5, 1, 1.4, 2.5][i] * hush.radius);
          steepest = Math.max(steepest, Math.abs(walls[i] - last));
        });
      }
      console.log(`to ${goal.name}: ${time.toFixed(1)} s, changes from ${begun.toFixed(1)} to ${done.toFixed(1)} s, at most ${(100 * steepest).toFixed(2)} % a frame`);
      expect(voyage.trip).toBeUndefined();
      expect(steepest).toBeLessThan(0.02);
      expect(done - begun).toBeGreaterThan(5);
      if (goal === boötesVoid) {
        expect(hush.depth).toBe(1); // before the arrival
        expect(time).toBeGreaterThan(80);
        expect(time).toBeLessThan(95);
      }
    }
  }, 60000);

  it('knows the nearest galaxy, quickly enough to ask twice a second', async () => {
    const space = new Space((recipe) => { const source = cook(recipe); return (cells) => Promise.resolve(fillCells(source, cells)); });
    await space.settle(boötesVoid.position);
    const places = handcrafted.places(), found = nearestGalaxy(space, places, boötesVoid.position);
    expect(found.imagined).toBe(true);
    expect(found.metres).toBeGreaterThan(0.98 * radius); // none inside the void
    expect(found.metres).toBeLessThan(1.3 * radius);
    expect(nearestText(found)).toMatch(/^nearest galaxy \d+ million light-years, imagined$/);
    const start = performance.now();
    for (let i = 0; i < 50; i++) nearestGalaxy(space, places, boötesVoid.position);
    console.log(`nearest galaxy ${(found.metres / MEGAPARSEC).toFixed(1)} Mpc, found in ${((performance.now() - start) / 50).toFixed(2)} ms`);

    await space.settle(milkyWay.position);
    const home = nearestGalaxy(space, places, move(milkyWay.position, [1e5 * LIGHT_YEAR, 0, 0]));
    expect(home.imagined).toBe(false);
    expect(nearestText(home)).toBe('nearest galaxy 100,000 light-years');
  }, 60000);
});
