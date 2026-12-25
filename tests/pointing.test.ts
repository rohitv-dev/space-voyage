// @ts-expect-error the game has no Node types; only this test reads files
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import { startFlight, stepFlight, type FlightInput } from '../src/flight/flight';
import { lookedAt, type Sight } from '../src/game/lookedAt';
import { Voyage } from '../src/game/Voyage';
import { onScreen, rayThrough } from '../src/render/view';
import { displacement, move, rebase } from '../src/space/frames';
import { LIGHT_YEAR } from '../src/space/units';
import { add, cross, length, normalize, scale, type Vec3 } from '../src/space/vec3';
import { readStars } from '../src/world/catalogue/read';
import { earth, milkyWayFrame, moon, sagittariusA, sunPosition, universe } from '../src/world/handcrafted';
import { Space } from '../src/world/space';
import { cachedCells } from './cachedCells';

const file = (name: string) => readFileSync(new URL(`../public/catalogue/${name}`, import.meta.url));
const stars = readStars(new Uint8Array(file('stars.bin')).buffer, JSON.parse(String(file('star-names.json'))) as unknown);
const cells = cachedCells();
const REACH = 0.02;

async function begin(catalogues: { stars?: typeof stars } = { stars }): Promise<Voyage> {
  const voyage = new Voyage(new Space(cells, catalogues), viewFromShot(shots.earth), earth);
  await voyage.settle();
  return voyage;
}
const wayTo = (voyage: Voyage, to: Pick<Sight, 'position'>): Vec3 => normalize(displacement(voyage.flight.position, to.position));
/** A direction an angle aside of another. */
const aside = (way: Vec3, angle: number): Vec3 =>
  normalize(add(way, scale(normalize(cross(way, [0, 1, 0])), Math.tan(angle))));

describe('pointing', () => {
  for (const [kind, catalogues, name] of [['a catalogue star', { stars }, /^Sirius$/], ['an imagined star', {}, /^Star /]] as const) {
    it(`makes nothing of ${kind} until it is made a place, with the same name, direction and key`, async () => {
      const voyage = await begin(catalogues);
      // Imagined stars bright enough to point at are far from the Sun, near which the real ones are known.
      if (!voyage.space.realStars) {
        voyage.flight = { ...voyage.flight, position: rebase(move(sunPosition, [5000 * LIGHT_YEAR, 0, 0])) };
        await voyage.settle();
      }
      const frames = () => [milkyWayFrame.children.length, universe.children.length];
      const before = frames();
      // Sweeps the sky until the pointer is on one.
      let sight = voyage.space.realStars && voyage.pointedAt(wayTo(voyage, voyage.space.realStars.byName('Sirius')!), REACH);
      for (let i = 0; i < 4000 && !name.test(sight?.name ?? ''); i++) {
        sight = voyage.pointedAt(normalize([Math.cos(i), Math.sin(i * 0.37), Math.sin(i)]), REACH);
      }
      expect(sight!.name).toMatch(name);
      expect(voyage.visited.length).toBe(0);
      expect(frames()).toEqual(before);
      const way = wayTo(voyage, sight!), place = sight!.place();
      expect(voyage.visited.length).toBe(1);
      expect(place.name).toBe(sight!.name);
      expect(length(add(wayTo(voyage, place), scale(way, -1)))).toBeLessThan(1e-6);
      const again = voyage.pointedAt(way, REACH)!;
      expect([again.name, again.key]).toEqual([sight!.name, sight!.key]);
    });
  }

  it('misses what is further off than it reaches', async () => {
    const voyage = await begin();
    const way = wayTo(voyage, voyage.space.realStars!.byName('Sirius')!);
    expect(voyage.pointedAt(aside(way, REACH * 0.9), REACH)?.name).toBe('Sirius');
    expect(voyage.pointedAt(aside(way, REACH * 1.1), REACH)?.name).not.toBe('Sirius');
  });

  it('picks the nearer of two places that cover the spot', async () => {
    const voyage = await begin();
    const { position, forward } = voyage.flight;
    const at = (name: string, radii: number) => ({ ...moon, name, position: rebase(move(position, scale(forward, radii * moon.radius))) });
    const near = at('near', 5), far = at('far', 50);
    for (const places of [[near, far], [far, near]]) {
      // @ts-expect-error private: the shared search takes any places
      expect(lookedAt(voyage.flight, places, voyage.space, voyage.visits, REACH)?.name).toBe('near');
    }
    // @ts-expect-error private, as above
    expect(lookedAt(voyage.flight, [{ ...near, body: { ...moon.body!, rings: [1, 2] } }], voyage.space, voyage.visits, REACH)?.radius).toBe(2 * moon.radius);
  });
});

describe('the pointer on screen', () => {
  it('goes to a direction and back, off the middle of a wide window', () => {
    const aim = viewFromShot(shots.earth);
    const way = rayThrough(aim, 2900, 130, 3440, 1440);
    expect(length(way)).toBeCloseTo(1);
    const back = onScreen(aim, way, 3440, 1440)!;
    expect(back.x).toBeCloseTo(2900);
    expect(back.y).toBeCloseTo(130);
    expect(onScreen(aim, scale(way, -1), 3440, 1440)).toBeUndefined();
  });
});

describe('the pace the player wants', () => {
  it('scales the speed, but never past that of boost', () => {
    const start = startFlight(viewFromShot(shots.earth), sagittariusA);
    const speed = (input: Partial<FlightInput>) =>
      length(stepFlight(start, { move: [0, 0, 1], turn: [0, 0, 0], boost: false, ...input }, 1, sagittariusA).velocity);
    expect(speed({ pace: 0.5 })).toBeCloseTo(speed({}) / 2, -3);
    expect(speed({ pace: 2 })).toBeCloseTo(speed({}) * 2, -3);
    expect(speed({ pace: 10 })).toBeCloseTo(speed({ boost: true }), -3);
    expect(speed({ pace: 2, boost: true })).toBeCloseTo(speed({ boost: true }), -3);
  });
});
