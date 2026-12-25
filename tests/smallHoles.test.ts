// @ts-expect-error the game has no Node types; only this test reads files
import { readFileSync } from 'node:fs';
import { Texture } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import type { FlightInput } from '../src/flight/flight';
import { Voyage } from '../src/game/Voyage';
import { BareHoleLayer } from '../src/render/bare/BareHoleLayer';
import { BlackHoleLayer } from '../src/render/blackhole/BlackHoleLayer';
import { nucleusUniforms } from '../src/render/galaxy/nucleus';
import { sitesOf } from '../src/render/bare/site';
import { imagineStars } from '../src/world/stars';
import { axesAlong } from '../src/world/holes';
import { createNoise } from '../src/render/blackhole/noise';
import { BodiesLayer } from '../src/render/bodies/BodiesLayer';
import { Camera } from '../src/render/Camera';
import { displacement, move } from '../src/space/frames';
import { AU, MEGAPARSEC } from '../src/space/units';
import { add, cross, dot, length, normalize, scale } from '../src/space/vec3';
import { searchAll } from '../src/ui/search';
import { RealStars } from '../src/world/catalogue/stars';
import { readStars } from '../src/world/catalogue/read';
import { FASTER, shareAt } from '../src/world/clock';
import { cygnusX1, earth, gaiaBH1, handcrafted, sagittariusA, sun } from '../src/world/handcrafted';
import { orbitTo } from '../src/world/orbiting';
import { separation } from '../src/world/smallHoles';
import { Space } from '../src/world/space';
import type { Place } from '../src/world/types';
import { cachedCells } from './cachedCells';

const file = (name: string) => readFileSync(new URL(`../public/catalogue/${name}`, import.meta.url));
const holes = [cygnusX1, gaiaBH1];
const still: FlightInput = { move: [0, 0, 0], turn: [0, 0, 0], boost: false };
const companion = (hole: Place) => hole.companion!;
const at = (hole: Place, time: number) => {
  orbitTo(companion(hole).orbit!, time);
  return displacement(hole.position, companion(hole).position);
};
/** Seconds of the clock for one orbit of so many days. */
const period = (days: number) => (days * 86400) / FASTER;
/** Degrees between where the camera looks and a place, from its middle. */
const off = (voyage: Voyage, place: Place) =>
  (Math.acos(dot(voyage.flight.forward, normalize(displacement(voyage.flight.position, place.position)))) * 180) / Math.PI;

describe('the small black holes that are real', () => {
  it('are where they were measured, with their masses', () => {
    for (const [hole, solarMasses, parsecs] of [[cygnusX1, 21.2, 2220], [gaiaBH1, 9.62, 477]] as const) {
      expect(hole.blackHole!.solarMasses).toBe(solarMasses);
      expect(length(displacement(sun.position, hole.position)) / (MEGAPARSEC / 1e6)).toBeCloseTo(parsecs, 0);
      expect(hole.radius).toBeCloseTo(2953.25 * solarMasses, -2);
    }
    expect(!!cygnusX1.blackHole!.bare).toBe(false);
    expect(gaiaBH1.blackHole!.bare).toBe(true);
  });

  it('are circled by their stars in their measured periods and distances', () => {
    for (const [hole, days, au, round] of [[cygnusX1, 5.599829, 0.244, 0], [gaiaBH1, 185.59, 1.4, 0.451]] as const) {
      const start = at(hole, 0);
      expect(length(add(at(hole, period(days)), scale(start, -1))) / AU).toBeLessThan(1e-6);
      expect(length(add(at(hole, period(days) / 2), scale(start, -1))) / AU).toBeGreaterThan(0.5 * au);
      const far = Array.from({ length: 2000 }, (_, i) => length(at(hole, (i / 2000) * period(days))) / AU);
      expect(Math.min(...far)).toBeCloseTo(au * (1 - round), 3);
      expect(Math.max(...far)).toBeCloseTo(au * (1 + round), 3);
      at(hole, 0);
    }
  });

  it('are found by name, and the catalogue does not have the blue star too', () => {
    const real = new RealStars(readStars(new Uint8Array(file('stars.bin')).buffer, JSON.parse(String(file('star-names.json'))) as unknown));
    expect([...real.catalogue.hip].includes(98298)).toBe(false);
    for (const name of ['Cygnus X-1', 'HDE 226868', 'HD 226868', 'Gaia BH1']) {
      const found = searchAll(name, handcrafted.places(), real);
      expect(found[0].name, name).toBe(name === 'HD 226868' ? 'HDE 226868' : name);
      expect(found.filter((one) => one.catalogue), name).toEqual([]);
    }
  });

  it('leave a camera beside them where it is, with the star standing', () => {
    for (const hole of holes) {
      orbitTo(companion(hole).orbit!, 0);
      const beside = move(hole.position, [(30 * hole.radius), 0, 0]);
      expect(shareAt(handcrafted.places(), beside)).toBeCloseTo(1 / FASTER, 9);
      expect(shareAt(handcrafted.places(), move(hole.position, [2 * separation(hole), 0, 0]))).toBeGreaterThan(0.5);
    }
  });

  it('are flown to until the hole is in view, and the blue star partly so', async () => {
    const voyage = new Voyage(new Space(cachedCells()), viewFromShot(shots.earth), earth);
    for (const hole of holes) {
      voyage.flyTo(hole);
      for (let i = 0; i < 60 * 200 && voyage.trip; i++) voyage.step(still, 1 / 60);
      expect(voyage.trip, hole.name).toBeUndefined();
      expect(voyage.distance(hole) / hole.arrival.distance, hole.name).toBeCloseTo(1, 1);
      expect(off(voyage, hole), hole.name).toBeLessThan(1);
      // And stays: the star does not take the camera along.
      for (let i = 0; i < 600; i++) voyage.step(still, 1 / 60);
      expect(voyage.distance(hole) / hole.arrival.distance, hole.name).toBeCloseTo(1, 1);
      const star = companion(hole), wide = Math.asin(star.radius / length(displacement(voyage.flight.position, star.position)));
      if (hole === cygnusX1) {
        // Across a 16:9 picture of 50 degrees, half is 40.
        expect(off(voyage, star) - (wide * 180) / Math.PI).toBeLessThan(30);
        expect(off(voyage, star)).toBeGreaterThan(30);
      } else expect(off(voyage, star)).toBeLessThan(20);
    }
  }, 60000);

  it('give Cygnus X-1 a disc alone, over its sky, and neither a galaxy\'s core of light', () => {
    const camera = new Camera();
    camera.size.value.set(1280, 720);
    const lens = { table: new Texture(), noise: createNoise(7) } as never;
    const layer = new BlackHoleLayer({} as never, camera, lens, imagineStars(4, 1), sagittariusA,
      [{ key: 'cygnus-x1', place: cygnusX1 as never, axes: axesAlong(cygnusX1.axis!), over: true }]);
    const from = (radii: number) => {
      const pose = { position: move(cygnusX1.position, [radii * cygnusX1.radius, 0, 0]), right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1], fov: 50 } as const;
      camera.update(pose, false);
      return [layer.update({ pose, visited: [], seconds: 1 } as never), layer.pass.over.value, layer.pass.presence.value];
    };
    expect(from(30)).toEqual(['show', 1, 1]);
    expect(from(1e5)[0]).toBe('rest');
    for (const hole of holes) {
      const nucleus = nucleusUniforms(), site = sitesOf([]).find((one) => one.hole === hole)!;
      nucleus.set(site, move(hole.position, [100 * hole.radius, 0, 0]), [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
      expect(nucleus.core.value.w).toBe(0);
    }
  });

  it('have one drawer for their stars at every distance', async () => {
    const space = new Space(cachedCells());
    const camera = new Camera();
    camera.size.value.set(1920, 1080);
    const lens = { table: new Texture(), noise: createNoise(7) } as never;
    const bare = new BareHoleLayer({} as never, camera, lens, space, {} as never, {} as never, { axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] } as never);
    const bodies = new BodiesLayer({} as never, camera, createNoise(7));
    bodies.lensed = () => bare.lensed;
    for (const hole of holes) {
      orbitTo(companion(hole).orbit!, 0);
      await space.settle(hole.position);
      const star = companion(hole), places = [hole, star];
      const owners: string[] = [];
      for (const radii of [20, 1000, 19000, 21000, 50000, 100000, 1e6, 1e9]) {
        const position = move(hole.position, [(radii * hole.radius), 0, 0]);
        const forward = normalize(displacement(position, star.position));
        const right = normalize([forward[2], 0, -forward[0]]);
        const pose = { position, forward, right, up: cross(right, forward), fov: 50 } as const;
        camera.update(pose, false);
        const moment = { pose, places, visited: [], space, seconds: 1, clock: 0, step: -1, snap: true } as never;
        bare.update(moment);
        bare.update(moment); // the stars are gathered once their cells have been full for a frame
        bodies.update(moment);
        const byBodies = (bodies as unknown as { shown: { place: Place }[] }).shown.some((one) => one.place === star);
        expect([byBodies, bare.lensed === star].filter(Boolean), `${hole.name} at ${radii}`).toHaveLength(1);
        owners.push(byBodies ? 'bodies' : 'sky');
      }
      expect(owners, hole.name).toEqual(['sky', 'sky', 'sky', ...Array(5).fill('bodies')]);
    }
  });

});
