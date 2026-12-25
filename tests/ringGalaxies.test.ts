import { describe, expect, it } from 'vitest';
import { shots } from '../src/debug/shots';
import { displacement } from '../src/space/frames';
import { MEGAPARSEC } from '../src/space/units';
import { add, dot, length, scale, type Vec3 } from '../src/space/vec3';
import { searchAll } from '../src/ui/search';
import { celestial } from '../src/world/directions';
import { densityParts } from '../src/world/galaxyShape';
import { axesOf, ringHomes } from '../src/world/home';
import { earth, handcrafted, sun, sunInUniverse, surveys } from '../src/world/handcrafted';
import { cartwheel, hoag } from '../src/world/ringGalaxies';
import { starCells } from '../src/world/starCells';
import { inGap, gapsFor } from '../src/world/surveys';
import { universe } from '../src/world/universe';
import { loadGalaxies, still } from './setup';
import { trace } from './volumeModel';
import { distance, go, starless } from './voyageSetup';

/** The mean over all ways round, at a radius in galaxy radii. */
const round = (read: (x: number, z: number) => number, r: number) =>
  Array.from({ length: 72 }, (_, i) => read(r * Math.cos((i * Math.PI) / 36), r * Math.sin((i * Math.PI) / 36))).reduce((a, b) => a + b) / 72;
const luma = ([r, g, b]: Vec3) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
/** Brightness seen face on. */
const faceOn = (shape: typeof hoag.galaxy) => (x: number, z: number) => luma(trace(shape, [x, 3, z], [0, -1, 0]));
const crowd = (shape: typeof hoag.galaxy) => (x: number, z: number) => densityParts(shape, x, 0, z)[0];

describe('the ring galaxies', () => {
  it('stand where they are measured, and are found by name', () => {
    const way = displacement(sun.position, hoag.position);
    expect(length(way) / MEGAPARSEC).toBeCloseTo(182, 1);
    expect(dot(way, celestial(229.31, 21.5856)) / length(way)).toBeGreaterThan(0.999999);
    expect(searchAll('hoag', handcrafted.places())[0]).toBe(hoag);
    const far = displacement(sun.position, cartwheel.position);
    expect(length(far) / MEGAPARSEC).toBeCloseTo(150, 1);
    expect(dot(far, celestial(9.4214, -33.7163)) / length(far)).toBeGreaterThan(0.999999);
    expect(searchAll('cartwheel', handcrafted.places())[0]).toBe(cartwheel);
    expect(ringHomes.map((home) => home.place)).toEqual([hoag, cartwheel]);
  });

  it('have no imagined or catalogue galaxy on top of them', () => {
    const { count, at } = loadGalaxies();
    for (const place of [hoag, cartwheel]) {
      const way = scale(displacement(sun.position, place.position), 1 / MEGAPARSEC);
      for (let i = 0; i < count; i++) expect(length(add([at[3 * i], at[3 * i + 1], at[3 * i + 2]], scale(way, -1)))).toBeGreaterThan(0.5);
      const gaps = gapsFor(surveys, 'galaxies', { frame: universe, offset: sunInUniverse });
      expect(inGap(gaps, way[0] + 0.2, way[1], way[2])).toBe(true);
    }
  });

  it('show Hoag\'s Object as a core, a nearly black gap and a ring', () => {
    const seen = faceOn(hoag.galaxy), stars = crowd(hoag.galaxy);
    const core = seen(0, 0), gap = round(seen, 0.42), ring = round(seen, 0.7), outside = round(seen, 1.08);
    expect(core / ring).toBeGreaterThan(3);
    expect(ring / gap).toBeGreaterThan(6);
    // Thick: half as bright already at 0.61 and still at 0.85, as in the picture, and nothing much inside 0.53.
    expect(round(seen, 0.61)).toBeGreaterThan(ring / 2);
    expect(round(seen, 0.85)).toBeGreaterThan(ring / 2);
    expect(round(seen, 0.53)).toBeLessThan(ring / 20);
    expect(round(seen, 0.8)).toBeGreaterThan(round(seen, 0.93));
    expect(outside).toBeLessThan(ring / 20);
    expect(round(stars, 0.7) / round(stars, 0.42)).toBeGreaterThan(100);
  });

  it('show the Cartwheel as two rings, the inner a quarter as wide and off the middle of the outer, with dark between', () => {
    const [outer, inner] = cartwheel.galaxy.wheel!.hoops, seen = faceOn(cartwheel.galaxy), stars = crowd(cartwheel.galaxy);
    const about = (read: (x: number, z: number) => number, [cx, cz]: readonly [number, number], r: number) => round((x, z) => read(cx + x, cz + z), r);
    expect(inner!.radius / outer.radius).toBeCloseTo(0.25, 2);
    expect(Math.hypot(...outer.at!) / outer.radius).toBeGreaterThan(0.15);
    expect(Math.hypot(...outer.at!) + outer.radius + outer.outer).toBeLessThan(1.2); // as far as the shader follows a ray
    const rim = about(seen, outer.at!, outer.radius - 0.02), between = about(seen, outer.at!, 0.48), heart = about(seen, inner!.at!, inner!.radius);
    expect(rim / between).toBeGreaterThan(3);
    expect(heart / rim).toBeGreaterThan(1);
    expect(about(seen, outer.at!, 1)).toBeLessThan(rim / 10);
    expect(about(stars, outer.at!, outer.radius) / about(stars, outer.at!, 0.48)).toBeGreaterThan(8);
  });

  it('have their stars in their rings, and blue ones', () => {
    const axes = axesOf(hoag), source = starCells(1, hoag.galaxy, axes, { crowding: 0.06, colours: 'byPlace' });
    const level = 10, size = source.sizes[level], cells = Math.ceil(axes.radius / size);
    let ring = 0, gap = 0, blue = 0;
    const into = new Float32Array(source.capacity * 8);
    for (let x = -cells; x < cells; x++) for (let y = -1; y < 1; y++) for (let z = -cells; z < cells; z++) {
      into.fill(0);
      source.fill({ level, x, y, z }, into);
      for (let i = 0; i < source.capacity && into[8 * i + 3]; i++) {
        const p: Vec3 = [(x + into[8 * i]) * size, (y + into[8 * i + 1]) * size, (z + into[8 * i + 2]) * size];
        const r = Math.hypot(dot(p, axes.x), dot(p, axes.z)) / axes.radius;
        if (r > 0.6 && r < 0.95) { ring++; blue += into[8 * i + 4]; }
        if (r > 0.4 && r < 0.52) gap++;
      }
    }
    expect(ring).toBeGreaterThan(200);
    expect(gap).toBeLessThan(ring / 20);
    expect(blue / ring).toBeGreaterThan(0.5);
  });

  it('are reached by a flight', async () => {
    const voyage = await starless(shots.earth, earth);
    voyage.flyTo(hoag);
    for (let i = 0; i < 150 * 60 && voyage.trip; i++) await go(voyage, still);
    expect(voyage.trip).toBeUndefined();
    expect(voyage.near).toBe(hoag);
    expect(distance(voyage, hoag) / hoag.radius).toBeCloseTo(hoag.arrival.distance, 0);
  }, 30000);
});
