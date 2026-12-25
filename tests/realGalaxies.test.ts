// @ts-expect-error the game has no Node types; only this test reads files
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error the tool is plain JavaScript, with no types
import { NEAR_SIDES } from '../tools/catalogue/distances.mjs';
import { readOptions } from '../src/debug/options';
import { HeartOffer } from '../src/game/heart';
import { shots, viewFromShot } from '../src/debug/shots';
import type { FlightInput } from '../src/flight/flight';
import { readSpot, writeSpot } from '../src/game/spot';
import { Voyage } from '../src/game/Voyage';
import { placeGalaxy } from '../src/render/cells/web.wgsl';
import { VOID_SKY } from '../src/render/cells/voidSky';
import { VolumeChoice } from '../src/render/galaxy/VolumeChoice';
import { displacement, move, rebase, type Position } from '../src/space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../src/space/units';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../src/space/vec3';
import { clearOf, GALAXIES_KNOWN, GALAXY_FAINT, GALAXY_SKY, galaxyLuminosityOf, knownShare, magnitudeOf, seenOf } from '../src/world/brightness';
import { BLOCK } from '../src/world/catalogue/blocks';
import { kindOfStage, ownOf, realShape, tintSuits } from '../src/world/catalogue/galaxies';
import { readGalaxies, readStars } from '../src/world/catalogue/read';
import { CELL_STRIDE, fillCells, STRIDE, type Cell, type CellSource } from '../src/world/cells';
import { cook, type Recipe } from '../src/world/cells.worker';
import { celestial, GALACTIC_POLE } from '../src/world/directions';
import { GALAXY_SIZES } from '../src/world/galaxyCells';
import { VOLUME_FROM } from '../src/world/galaxyShape';
import { boötesVoid, earth, handcrafted, milkyWay, milkyWayFrame, moon, sunInUniverse, surveys, universe } from '../src/world/handcrafted';
import { galaxyAxis, galaxyKind } from '../src/world/imagined';
import { orbitTo } from '../src/world/orbiting';
import { galaxyRecipe, Space, starRecipe } from '../src/world/space';
import { isPlace, type Place } from '../src/world/types';
import { nearestGalaxy, whereabouts } from '../src/world/whereabouts';
import { listed, searchAll } from '../src/ui/search';
import { cachedCells } from './cachedCells';
import { groupPlaces } from '../src/ui/groups';

const file = (name: string) => readFileSync(new URL(`../public/catalogue/${name}`, import.meta.url));
const read = <T>(name: string, take: (bytes: ArrayBuffer, names: unknown) => T) =>
  take(new Uint8Array(file(`${name}s.bin`.replace('galaxys', 'galaxies'))).buffer, JSON.parse(String(file(`${name}-names.json`))) as unknown);
const catalogue = read('galaxy', readGalaxies), stars = read('star', readStars);

const cells = cachedCells();
/** Stars are left empty: nothing here is about them, and they take long to make. */
const make = (recipe: Recipe) => (recipe.kind === 'stars'
  ? (asked: readonly Cell[]) => Promise.resolve(new Float32Array(asked.length * cook(starRecipe).capacity * STRIDE))
  : cells(recipe));
const newSpace = (real = true) => new Space(make, real ? { stars, galaxies: catalogue } : {});
const space = newSpace(), real = space.realGalaxies!, blocks = real.blocks, names = space.catalogue!;

const step = 1 / 60;
const still: FlightInput = { move: [0, 0, 0], turn: [0, 0, 0], boost: false };
const tangent = Math.tan((25 * Math.PI) / 180);
const view: [number, number] = [(tangent * 16) / 9, tangent];
const pixelAngle = (2 * tangent) / 1080;

const rowOf = (name: string) => catalogue.keys.indexOf(real.byName(name)!.catalogue.key as string);
const vector = (values: Float32Array, i: number): Vec3 => [values[3 * i], values[3 * i + 1], values[3 * i + 2]];
/** Megaparsecs, in the frame of the universe. */
const placeOf = (i: number): Vec3 => add(sunInUniverse, vector(catalogue.at, i));
const numberOf = (i: number) => blocks.objectAt({ from: 'catalogue', key: catalogue.keys[i] });
const valuesOf = (i: number) => blocks.data.slice(numberOf(i) * STRIDE, (numberOf(i) + 1) * STRIDE);

const begin = async (space = newSpace()) => {
  // A shot is measured with the planets at time 0, and an earlier test may have left them elsewhere.
  for (const { orbit } of handcrafted.places()) if (orbit) orbitTo(orbit, 0);
  const voyage = new Voyage(space, viewFromShot(shots.earth), earth);
  await voyage.settle();
  return voyage;
};
const keyOf = (place: Place) => place.catalogue?.key;

/** The text of a shader function, and of its file. */
const code = (shader: unknown) => ((shader as { functionNode?: { code: string } }).functionNode ?? (shader as { code: string })).code;
const shaderFile = ['cells/web', 'galaxy/spiral'].map((name) => String(readFileSync(new URL(`../src/render/${name}.wgsl.ts`, import.meta.url)))).join('');

describe('the blocks of real galaxies', () => {
  beforeAll(() => blocks.update(sunInUniverse, 0, -1));

  it('hold every galaxy once, its place and axis exact', () => {
    const taken = new Set<number>();
    let worst = 0, turned = 1;
    for (let i = 0; i < catalogue.count; i++) {
      const number = numberOf(i), values = valuesOf(i);
      taken.add(number);
      const o = Math.floor(number / BLOCK) * CELL_STRIDE;
      const way = [0, 1, 2].map((k) => Math.fround(blocks.cells[o + k] + Math.fround(values[k] * blocks.cells[o + 3]))) as unknown as Vec3;
      const true_ = vector(catalogue.at, i);
      worst = Math.max(worst, length(sub(way, true_)) / length(true_));
      turned = Math.min(turned, dot(galaxyAxis(values[5], values[6]), vector(catalogue.axis, i)));
      expect(values[3]).toBe(Math.fround(galaxyLuminosityOf(catalogue.magnitude[i])));
      expect(values[4]).toBe(catalogue.radius[i]);
      expect(GALAXY_SIZES).toContain(blocks.cells[o + 5]);
    }
    expect(taken.size).toBe(catalogue.count);
    expect(Math.min(...taken)).toBeGreaterThanOrEqual(0);
    let filled = 0;
    for (let slot = 0; slot < blocks.count * BLOCK; slot++) if (blocks.data[slot * STRIDE + 3]) filled++;
    expect(filled).toBe(catalogue.count);
    expect(worst).toBeLessThan(1e-4);
    expect(turned).toBeGreaterThan(0.99999);
    console.log(`${catalogue.count} real galaxies in ${blocks.count} blocks`);
  });

  it('put each sprite within half a pixel of its volume at 40 pixels radius', () => {
    let worst = 0;
    for (let i = 0; i < catalogue.count; i++) {
      const away = catalogue.radius[i] / (40 * pixelAngle), at = add(placeOf(i), [away * 0.6, away * 0.8, 0]);
      blocks.update(at, 0, -1);
      const number = numberOf(i), o = Math.floor(number / BLOCK) * CELL_STRIDE, start = number * STRIDE;
      const way = [0, 1, 2].map((k) => Math.fround(blocks.cells[o + k] + Math.fround(blocks.data[start + k] * blocks.cells[o + 3]))) as unknown as Vec3;
      worst = Math.max(worst, length(sub(way, sub(placeOf(i), at))) / away / pixelAngle);
    }
    console.log(`sprite from volume at most ${worst.toFixed(3)} px`);
    expect(worst).toBeLessThan(0.5);
  });
});

describe('what a real galaxy looks like', () => {
  it('is as bright as its blue magnitude says', () => {
    expect(valuesOf(rowOf('M31'))[3]).toBeGreaterThan(5700);
    expect(valuesOf(rowOf('M31'))[3]).toBeLessThan(5950);
    expect(galaxyLuminosityOf(-10)).toBeCloseTo(seenOf(15, GALAXY_FAINT), 12);
    expect(magnitudeOf(galaxyLuminosityOf(-20) / 10 ** 2, GALAXY_FAINT)).toBeCloseTo(10, 9);
  });

  it('leans its pole away from the side known to be nearer', () => {
    for (const [key, { degrees }] of Object.entries(NEAR_SIDES as Record<string, { degrees: number }>)) {
      const i = catalogue.keys.indexOf(key), from = normalize(vector(catalogue.at, i));
      const east = normalize(cross(celestial(0, 90), from)), north = cross(from, east), angle = (degrees * Math.PI) / 180;
      expect(dot(vector(catalogue.axis, i), add(scale(north, Math.cos(angle)), scale(east, Math.sin(angle)))), key).toBeLessThan(0);
    }
  });

  it('has the kind of its stage, and a colour that suits it', () => {
    for (const [name, kind] of [['M31', 'spiral'], ['M87', 'round'], ['LMC', 'small']] as const) expect(galaxyKind(valuesOf(rowOf(name))[7]), name).toBe(kind);
    for (let i = 0; i < catalogue.count; i++) {
      const own = valuesOf(i)[7], stage = catalogue.stage[i];
      expect(galaxyKind(own)).toBe(kindOfStage(stage));
      expect(tintSuits(own, stage)).toBe(true);
      expect(own * 256 % 1).toBe(0.5); // the middle of a step of the shader's
    }
    expect([-5, -1, 0, 7, 8, 10].map(kindOfStage)).toEqual(['round', 'round', 'spiral', 'spiral', 'small', 'small']);
  });

  it('judges colours by the same hash and tints as the shader', () => {
    for (const text of [
      'var h = (q.x * 0x8da6b343u) ^ (q.y * 0xd8163841u) ^ (u32(seed * 256.0) * 0xcb1ab31fu);', 'h = (h ^ (h >> 15u)) * 0x85ebca6bu;',
      'h = (h ^ (h >> 13u)) * 0xc2b2ae35u;', 'return f32((h ^ (h >> 16u)) & 65535u) / 65535.0;', 'let pick = galaxyHash(vec2f(3.0, 7.0), own);',
      'if (own >= 0.85) { return mix(pale, vec3f(0.46, 0.68, 1.0), 0.8); }', 'if (pick < 0.22) { return vec3f(1.0, 0.45, 0.18); }',
      'if (pick > 0.86 && own < 0.6) { return vec3f(0.48, 0.68, 1.0); }', 'let count = 2.0 + floor(galaxyHash(vec2f(1.0, 5.0), own) * 2.999);',
    ]) expect(shaderFile).toContain(text);
  });

  it('has a volume shaped by its stage and bar', () => {
    const shapes = (stage: number) => Array.from({ length: 200 }, (_, n) => realShape(`X${n}`, stage, 0));
    const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
    expect(mean(shapes(1).map((s) => s.bulge))).toBeGreaterThan(1.5 * mean(shapes(6).map((s) => s.bulge)));
    expect(shapes(10).every((s) => s.arms === 1)).toBe(true);
    expect(shapes(-5).every((s) => s.arms === 0)).toBe(true);
    expect(realShape('NGC0224', 3, 0)).toEqual(realShape('NGC0224', 3, 0));
    expect(ownOf('NGC0224', 3)).toBe(valuesOf(rowOf('M31'))[7]);
  });

  it('carries its key, radius, axis and shape as a place', () => {
    const i = rowOf('M31'), place = real.place('NGC0224');
    expect(place.catalogue).toEqual({ kind: 'galaxy', key: 'NGC0224' });
    expect(place.radius).toBeCloseTo(catalogue.radius[i] * MEGAPARSEC, -10);
    expect(place.axis).toEqual(vector(catalogue.axis, i));
    expect(place.galaxy).toEqual(realShape('NGC0224', 3, 0));
    expect(length(sub(displacement({ frame: universe, offset: [0, 0, 0] }, place.position), scale(placeOf(i), MEGAPARSEC)))).toBeLessThan(1e-9 * MEGAPARSEC);
    for (let n = 0; n < catalogue.count && n < 3000; n++) {
      if (catalogue.uncertain[n]) expect(real.place(catalogue.keys[n]).about).toContain('Its distance is uncertain.');
      else if (!catalogue.measured[n]) expect(real.place(catalogue.keys[n]).about).toContain('estimated from its redshift');
    }
  });
});

if (galaxyRecipe.kind !== 'galaxies') throw new Error('Not galaxies');
const [seed, gaps, known] = galaxyRecipe.settings;
const thinned = cook(galaxyRecipe), whole = cook({ kind: 'galaxies', key: 'bare', settings: [seed, gaps] });

/** The galaxies of a cell: their numbers as made, and where they are. */
function galaxiesIn(source: CellSource, cell: Cell) {
  const data = fillCells(source, [cell]), size = source.sizes[cell.level], found: { numbers: string; at: Vec3; brightness: number }[] = [];
  for (let o = 0; o < data.length && data[o + 3]; o += STRIDE) {
    const at: Vec3 = [(cell.x + data[o]) * size, (cell.y + data[o + 1]) * size, (cell.z + data[o + 2]) * size];
    found.push({ numbers: data.slice(o, o + STRIDE).join(), at, brightness: data[o + 3] });
  }
  return found;
}
/** Degrees from the plane of the Milky Way, seen from the Sun. */
const latitude = (way: Vec3) => (Math.asin(Math.abs(dot(normalize(way), GALACTIC_POLE))) * 180) / Math.PI;

describe('imagined galaxies make way for real ones', () => {
  it('outside the plane of the Milky Way, so that both are about as many as wanted', () => {
    expect(known).toEqual({ sun: sunInUniverse, known: GALAXIES_KNOWN });
    expect(knownShare(seenOf(GALAXIES_KNOWN.all - 0.1, GALAXY_FAINT), GALAXIES_KNOWN)).toBe(1);
    expect(knownShare(seenOf(GALAXIES_KNOWN.none + 0.1, GALAXY_FAINT), GALAXIES_KNOWN)).toBe(0);
    const rows = Array.from({ length: 8 }, () => [0, 0, 0]); // real, imagined, imagined without the rule
    const count = (way: Vec3, brightness: number, which: number) => {
      const bin = Math.floor((magnitudeOf(brightness / dot(way, way), GALAXY_FAINT) - 11) * 2);
      if (bin >= 0 && bin < rows.length && latitude(way) > 20) rows[bin][which]++;
    };
    for (let i = 0; i < catalogue.count; i++) count(vector(catalogue.at, i), galaxyLuminosityOf(catalogue.magnitude[i]), 0);
    let inPlane = 0;
    // Three cells to every side hold everything brighter than magnitude 15.
    for (let level = 0; level < GALAXY_SIZES.length; level++) for (let x = -3; x < 3; x++) for (let y = -3; y < 3; y++) for (let z = -3; z < 3; z++) {
      const made = galaxiesIn(whole, { level, x, y, z }), left = galaxiesIn(thinned, { level, x, y, z });
      const all = new Set(made.map((one) => one.numbers)), there = new Set(left.map((one) => one.numbers));
      expect(left.every((one) => all.has(one.numbers))).toBe(true);
      for (const { at, brightness } of left) count(sub(at, sunInUniverse), brightness, 1);
      for (const { numbers, at, brightness } of made) {
        count(sub(at, sunInUniverse), brightness, 2);
        if (latitude(sub(at, sunInUniverse)) < 5) { expect(there.has(numbers)).toBe(true); inPlane++; }
      }
    }
    expect(inPlane).toBeGreaterThan(1000);
    console.log('blue magnitude  real  imagined  both  (imagined without the rule)\n'
      + rows.map(([r, i, w], n) => `${(11 + n / 2).toFixed(1).padStart(5)}  ${r}  ${i}  ${r + i}  (${w})`).join('\n'));
    rows.forEach(([r, i, w], n) => {
      const magnitude = 11 + n / 2;
      if (magnitude + 0.5 <= GALAXIES_KNOWN.all) expect(i).toBe(0);
      // Brighter ones are more in the catalogue than the imagined universe wants: the Sun has real neighbours.
      if (magnitude >= 13) expect(Math.abs((r + i) / w - 1), `total at ${magnitude}`).toBeLessThan(0.15);
    });
  });

  it('not far away', () => {
    for (let level = 0; level < 5; level++) for (let n = 0; n < 8; n++) {
      const size = GALAXY_SIZES[level], cell = { level, x: Math.floor(600 / size) + (n & 1), y: (n >> 1) & 1, z: (n >> 2) & 1 };
      expect(fillCells(thinned, [cell])).toEqual(fillCells(whole, [cell]));
    }
  });

  it('and none of them in the Local Group, where the real ones are', () => {
    const group = surveys.find((survey) => survey.name === 'The Local Group')!;
    const middle = displacement({ frame: universe, offset: [0, 0, 0] }, group.centre).map((v) => v / MEGAPARSEC) as unknown as Vec3;
    for (const x of [-1, 0]) for (const y of [-1, 0]) for (const z of [-1, 0]) {
      for (const { at } of galaxiesIn(thinned, { level: 0, x, y, z })) expect(length(sub(at, middle))).toBeGreaterThan(1.19999);
    }
    let inside = 0;
    for (let i = 0; i < catalogue.count; i++) if (length(sub(placeOf(i), middle)) < group.radius / MEGAPARSEC) inside++;
    expect(inside).toBeGreaterThan(10);
  });
});

describe('the Boötes Void', () => {
  const centre = displacement({ frame: universe, offset: [0, 0, 0] }, boötesVoid.position).map((v) => v / MEGAPARSEC) as unknown as Vec3;
  const radius = boötesVoid.radius / MEGAPARSEC;
  const radiiFromCentre = (at: Vec3) => length(sub(at, centre)) / radius;
  /** As placeCellGalaxy has it: 1 for what lies inside. */
  const within = (radii: number) => {
    const [from, to] = VOID_SKY.within, t = Math.min(1, Math.max(0, (radii - from) / (to - from)));
    return 1 - t * t * (3 - 2 * t);
  };

  it('holds no imagined galaxy, and the real ones in it are not dimmed', () => {
    const [x0, y0, z0] = centre.map((v) => Math.floor(v / 32));
    for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) for (let z = -2; z <= 2; z++) {
      for (const { at } of galaxiesIn(thinned, { level: 3, x: x0 + x, y: y0 + y, z: z0 + z })) expect(radiiFromCentre(at)).toBeGreaterThan(0.99999);
    }
    const inside = catalogue.keys.filter((_, i) => radiiFromCentre(placeOf(i)) < 1);
    expect(inside).toEqual(['NGC5753', 'NGC5889']);
    for (const key of inside) expect(within(radiiFromCentre(placeOf(catalogue.keys.indexOf(key))))).toBe(1);
    expect(within(1)).toBe(0);
    expect(within(1.2)).toBe(0);
    expect(code(placeGalaxy)).toContain(`1.0 - smoothstep(${VOID_SKY.within[0].toFixed(4)} * voidRadius, ${VOID_SKY.within[1].toFixed(4)} * voidRadius, length(way - voidWay))`);
    expect(code(placeGalaxy)).toContain('let hush = mix(mix(1.0, wall, voidDepth), 1.0, within);');
  });

  it('names them as the nearest, and as real', async () => {
    const space = newSpace(), i = catalogue.keys.indexOf('NGC5753');
    // Half a megaparsec inwards, where there is nothing imagined.
    const inwards = normalize(sub(displacement({ frame: universe, offset: [0, 0, 0] }, boötesVoid.position).map((v) => v / MEGAPARSEC) as unknown as Vec3, placeOf(i)));
    const at: Position = { frame: universe, offset: add(placeOf(i), scale(inwards, 0.5)) };
    await space.settle(at);
    const found = nearestGalaxy(space, [], at);
    expect(found.imagined).toBe(false);
    expect(found.metres / MEGAPARSEC).toBeCloseTo(0.5, 3);
  });
});

describe('seen from inside the Milky Way', () => {
  it('keeps the large ones near by faint and as sprites', async () => {
    expect([0, 0.8, 2.5, 10].map((radii) => clearOf(GALAXY_SKY.shapes, radii))).toEqual([0.25, 0.25, 1, 1]);
    expect(code(placeGalaxy)).toContain('mix(point, surface * veil, galaxyShows(radius))');
    const voyage = await begin(), choice = new VolumeChoice();
    for (let i = 0; i < 90; i++) voyage.step(still, step);
    const lmc = voyage.visited.find((one) => keyOf(one.place) === 'ESO056-115')!;
    const forward = normalize(displacement(voyage.flight.position, lmc.place.position));
    const right = normalize([forward[1], -forward[0], 0]), up: Vec3 = [
      right[1] * forward[2] - right[2] * forward[1], right[2] * forward[0] - right[0] * forward[2], right[0] * forward[1] - right[1] * forward[0],
    ];
    const chosen = choice.choose(voyage.places, voyage.visited, { ...voyage.flight, forward, right, up }, view, pixelAngle, -1)!;
    expect(chosen.galaxy).toBe(milkyWay);
    expect(chosen.standIn).toEqual([]);
    const pixels = lmc.place.radius / length(displacement(voyage.flight.position, lmc.place.position)) / pixelAngle;
    expect(pixels).toBeGreaterThan(90);
    expect(pixels / 1080).toBeLessThan(0.35); // where the sprite starts to fade
  });
});

describe('being near the Magellanic Clouds, as from Earth', () => {
  it('visits one of them, and changes nothing else', async () => {
    const voyage = await begin(), plain = await begin(newSpace(false));
    const seen = new Set<Place>();
    // The two games share the planets, so each first puts its own world back.
    const own = (one: Voyage) => { one.setTime(one.clock.time); one.step(still, step); };
    for (let i = 0; i < 300; i++) {
      own(voyage);
      own(plain);
      for (const visit of voyage.visited) seen.add(visit.place);
    }
    expect([...seen].map((place) => place.name)).toEqual(['Large Magellanic Cloud']);
    expect(voyage.visited[0].share).toBe(1);
    expect(voyage.near).toBe(earth);
    expect(whereabouts(voyage.places, voyage.flight.position).name).toBe('Earth');
    const room = (one: Voyage) => (one as unknown as { pace: { room: number } }).pace.room;
    expect(room(voyage)).toBe(room(plain));
    // It is listed once, with the galaxies.
    const far = groupPlaces(listed(voyage.places, names)).find((group) => group.title === 'Far away')!.places.map((one) => one.name);
    expect(far.filter((name) => name === 'Large Magellanic Cloud')).toHaveLength(1);
    for (const goal of [moon, milkyWay]) {
      voyage.flyTo(goal);
      plain.flyTo(goal);
      for (let i = 0; i < 90 * 60 && (voyage.trip || plain.trip); i++) {
        own(voyage);
        own(plain);
        await Promise.resolve();
        expect(voyage.visited.length).toBeLessThanOrEqual(4);
        expect(length(displacement(voyage.flight.position, plain.flight.position))).toBeLessThanOrEqual(1e-6 * length(voyage.flight.velocity) * step + 1);
      }
      expect(voyage.trip).toBeUndefined();
    }
  });
});

describe('searching both catalogues', () => {
  it('lists the featured galaxies and stars without visiting any', async () => {
    const voyage = await begin();
    const all = listed(voyage.places, names).map((one) => one.name);
    for (const name of ['Sirius', 'Betelgeuse', 'Rigel', 'Polaris', 'Alcyone', 'Andromeda Galaxy', 'Triangulum Galaxy', 'Large Magellanic Cloud', 'Whirlpool Galaxy', 'Sombrero Galaxy', 'M87']) {
      expect(all.filter((one) => one === name), name).toHaveLength(1);
    }
    expect(groupPlaces(listed(voyage.places, names)).at(-1)!.places.map((one) => one.name)).toContain('Andromeda Galaxy');
    expect(voyage.visited).toEqual([]);
  });

  it('finds them by name, number and despite a typo, and never twice', async () => {
    const voyage = await begin();
    const find = (query: string) => searchAll(query, voyage.places, names);
    for (const [query, name] of [
      ['Andromeda', 'Andromeda Galaxy'], ['M31', 'Andromeda Galaxy'], ['m 31', 'Andromeda Galaxy'], ['messier 31', 'Andromeda Galaxy'],
      ['ngc 224', 'Andromeda Galaxy'], ['ngc0224', 'Andromeda Galaxy'], ['NGC224', 'Andromeda Galaxy'], ['andromeda galxy', 'Andromeda Galaxy'],
      ['IC 10', 'IC 10'], ['ic10', 'IC 10'], ['M87', 'M87'], ['Virgo A', 'M87'], ['Virgo Galaxy', 'M87'], ['Sculptor Galaxy', 'Sculptor Galaxy'], ['Sombrero', 'Sombrero Galaxy'], ['Whirlpool', 'Whirlpool Galaxy'],
      ['whirpool', 'Whirlpool Galaxy'], ['Sirius', 'Sirius'], ['betelguese', 'Betelgeuse'],
      ['hd 48915', 'Sirius'], ['HIP 32349', 'Sirius'], ['alcyone', 'Alcyone'], ['Vega', 'Vega'], ['proxima', 'Proxima Centauri'],
    ]) expect(find(query)[0]?.name, query).toBe(name);
    expect(find('galaxy').length).toBeLessThanOrEqual(30);
    expect(names.byName('Andromeda')!.catalogue).toEqual({ kind: 'galaxy', key: 'NGC0224' });
    expect(isPlace(find('M31')[0])).toBe(false);
    expect(voyage.visited).toEqual([]);
    voyage.jumpTo(find('M31')[0]);
    await voyage.settle();
    for (const query of ['Andromeda', 'm 31', 'ngc0224']) {
      const found = find(query).filter((one) => one.name === 'Andromeda Galaxy');
      expect(found).toHaveLength(1);
      expect(isPlace(found[0])).toBe(true);
    }
    voyage.jumpTo(find('sirius')[0]);
    await voyage.settle();
    for (const query of ['Sirius', 'hd 48915', 'dog star']) {
      const found = find(query).filter((one) => one.name === 'Sirius');
      expect(found).toHaveLength(1);
      expect(isPlace(found[0])).toBe(true);
    }
    expect(listed(voyage.places, names).filter((one) => one.name === 'Sirius')).toHaveLength(1);
  });
});

describe('beside a real galaxy', () => {
  it('saves and restores, and refuses an unknown one', async () => {
    const voyage = await begin();
    voyage.jumpTo(names.byName('Andromeda')!);
    await voyage.settle();
    const spot = readSpot(writeSpot(voyage.spot))!;
    expect(spot.real).toEqual({ kind: 'galaxy', key: 'NGC0224' });
    const next = await begin();
    expect(next.restore(spot)).toBe(true);
    expect(next.near.name).toBe('Andromeda Galaxy');
    expect(length(displacement(voyage.flight.position, next.flight.position))).toBeLessThan(1e-6 * voyage.near.radius);
    expect(next.visited[0].share).toBe(1);
    const fresh = await begin();
    expect(fresh.restore({ ...spot, real: { kind: 'galaxy', key: 'NGC9999999' } })).toBe(false);
    expect(fresh.visited).toEqual([]);
  });

  it('starts there from the address, and the debug shots look where they say', async () => {
    const { named } = readOptions('?beside=M83&distance=2.6'), voyage = await begin();
    const place = voyage.standBeside(names.byName(named!.name)!, named!.view);
    const way = displacement(place.position, voyage.flight.position);
    expect(length(way) / place.radius).toBeCloseTo(2.6, 6);
    expect(dot(normalize(way), place.axis!)).toBeCloseTo(Math.sin(0.6), 6);
    expect(dot(normalize(way), voyage.flight.forward)).toBeCloseTo(-1, 6);

    const sees = (shot: keyof typeof shots, name: string) => {
      const { forward } = viewFromShot(shots[shot]);
      return (Math.acos(dot(forward, normalize(vector(catalogue.at, rowOf(name))))) * 180) / Math.PI;
    };
    expect(sees('andromeda-from-earth', 'M31')).toBeLessThan(0.5);
    expect(sees('magellanic', 'LMC')).toBeLessThan(15);
    expect(sees('magellanic', 'SMC')).toBeLessThan(25);
    const virgo = shots.virgo, eye = add(displacement({ frame: universe, offset: [0, 0, 0] }, virgo.place.position), scale(viewFromShot(virgo).position, virgo.place.radius));
    const toM87 = sub(scale(placeOf(rowOf('M87')), MEGAPARSEC), eye);
    expect(length(toM87) / MEGAPARSEC).toBeCloseTo(15, 0);
    expect(dot(normalize(toM87), viewFromShot(virgo).forward)).toBeGreaterThan(0.999);
  });
});

describe('the black hole of a real galaxy', () => {
  it('is a place at its centre, which is offered, flown to and come back to after a refresh', async () => {
    const voyage = await begin(), heart = new HeartOffer();
    voyage.jumpTo(names.byName('Andromeda')!);
    await voyage.settle();
    voyage.step(still, step);
    const { place: galaxy, hole } = voyage.visited[0];
    expect(voyage.places).toContain(hole);
    expect(hole!.blackHole!.solarMasses).toBe(1.4e8);
    expect(hole!.about).toContain('140 million Suns');
    expect(length(displacement(galaxy.position, hole!.position))).toBe(0);
    expect(length(displacement(hole!.position, move(hole!.position, [500, 0, 0])))).toBeCloseTo(500, 6);
    // From outside, F means the galaxy.
    expect(voyage.lookedAt()).toBe(galaxy);

    expect(heart.offer(voyage)?.hole).toBe(hole); // where a flight ends too
    voyage.flight = { ...voyage.flight, position: rebase(move(hole!.position, [0, 0.5 * galaxy.radius, 0])) };
    voyage.step(still, step);
    expect(heart.offer(voyage)?.hole).toBe(hole);
    voyage.flyTo(hole!);
    for (let i = 0; i < 90 * 60 && voyage.trip; i++) voyage.step(still, step);
    expect(voyage.trip).toBeUndefined();
    expect(length(displacement(hole!.position, voyage.flight.position)) / hole!.radius).toBeCloseTo(hole!.arrival.distance, 0);
    expect(voyage.near).toBe(hole);
    expect(voyage.lookedAt()).toBe(hole);

    const next = await begin();
    expect(next.restore(readSpot(writeSpot(voyage.spot))!)).toBe(true);
    expect(next.near.name).toBe(hole!.name);
    expect(length(sub(displacement(next.near.position, next.flight.position), displacement(hole!.position, voyage.flight.position)))).toBeLessThan(1000);
  }, 30000);

  it('is where the address asks to start, and Triangulum has none', async () => {
    const { named } = readOptions('?beside=Andromeda&hole'), voyage = await begin();
    const place = voyage.standBeside(names.byName(named!.name)!, named!.view, named!.hole);
    expect(place.blackHole).toBeDefined();
    expect(length(displacement(place.position, voyage.flight.position)) / place.radius).toBeCloseTo(16, 6);
    expect(() => voyage.standBeside(names.byName('M33')!, named!.view, true)).toThrow(/no black hole/);
  });
});

describe('the black hole offered by galaxies close together', () => {
  /** Flies there, asking every frame as the game does, and returns whose hole is offered at the end. */
  const flown = async (voyage: Voyage, heart: HeartOffer, name: string | Place) => {
    voyage.flyTo(typeof name === 'string' ? names.byName(name)! : name);
    for (let i = 0; i < 200 * 60 && voyage.trip; i++) {
      voyage.step(still, step);
      await Promise.resolve();
      heart.offer(voyage);
    }
    expect(voyage.trip).toBeUndefined();
    voyage.step(still, step);
    return heart.offer(voyage)?.galaxy.name;
  };

  it('is that of the one flown to, and none for one without', async () => {
    const voyage = await begin(), heart = new HeartOffer();
    expect(await flown(voyage, heart, 'NGC 5195')).toBe('NGC 5195');
    expect(await flown(voyage, heart, 'Whirlpool')).toBe('Whirlpool Galaxy');
    expect(await flown(voyage, heart, 'Andromeda')).toBe('Andromeda Galaxy');
    // M32 has none, and a flight to it ends inside Andromeda.
    expect(await flown(voyage, heart, 'M32')).toBeUndefined();
    const andromeda = real.place('NGC0224');
    expect(length(displacement(andromeda.position, voyage.flight.position))).toBeLessThan(andromeda.radius);
    expect(await flown(voyage, heart, milkyWay)).toBe(milkyWay.name);
  }, 60000);
});

describe('looking towards the Large Magellanic Cloud from Earth', () => {
  it('picks the stars beside it, and the Cloud at its middle', async () => {
    const voyage = await begin();
    for (let i = 0; i < 60; i++) voyage.step(still, step);
    const cloud = voyage.visited.find((one) => keyOf(one.place) === 'ESO056-115')!.place;
    const { position } = voyage.flight;
    const towards = (goal: Position) => normalize(displacement(position, goal));
    const look = (forward: Vec3) => {
      voyage.flight = { ...voyage.flight, forward };
      return voyage.lookedAt()!;
    };
    expect(look(towards(cloud.position))).toBe(cloud);
    const middle = towards(cloud.position);
    for (const degrees of [3, 8]) {
      // The brightest real star about this far from the middle.
      let best = -1, brightest = Infinity;
      for (let i = 0; i < stars.count; i++) {
        const way = vector(stars.at, i), from = (Math.acos(Math.min(1, dot(normalize(way), middle))) * 180) / Math.PI;
        const seen = stars.magnitude[i] + 5 * Math.log10(length(way));
        if (Math.abs(from - degrees) < 0.7 && seen < brightest) { brightest = seen; best = i; }
      }
      const key = stars.id[best], star = space.realStars!.blocks.found(key)!;
      const picked = look(towards({ frame: milkyWayFrame, offset: star.at }));
      expect(keyOf(picked), `the star ${degrees} degrees off`).toBe(key);
    }
  });
});

/** Flies there frame by frame, watching the camera, the hand-over to the volume and the visits. */
async function flyAndWatch(voyage: Voyage, goal: Place, swing = 0) {
  const choice = new VolumeChoice(), came = new Map<Place, number>();
  let last = voyage.flight.position, left = length(displacement(last, goal.position)), share = 0, frames = 0, there = new Set<Place>();
  for (; frames < 200 * 60 && voyage.trip; frames++) {
    voyage.step(still, step);
    await Promise.resolve(); // lets new cells arrive
    const moved = length(displacement(last, voyage.flight.position)), now = length(displacement(voyage.flight.position, goal.position));
    expect(moved).toBeLessThanOrEqual(1.5 * length(voyage.flight.velocity) * step + (1e-6 + swing) * now);
    expect(now).toBeLessThan(left * 1.001);
    left = now;
    last = voyage.flight.position;

    expect(voyage.visited.length).toBeLessThanOrEqual(4);
    for (const { place } of voyage.visited) if (!there.has(place)) came.set(place, (came.get(place) ?? 0) + 1);
    there = new Set(voyage.visited.map((one) => one.place));

    const visit = voyage.visited.find((one) => one.place === goal)!;
    expect(visit.share).toBeGreaterThanOrEqual(share);
    share = visit.share;
    // The sprite gives up just what the volume takes, and while the volume is not all there, the sprite can make up the rest.
    const chosen = choice.choose(voyage.places, voyage.visited, voyage.flight, view, pixelAngle, step);
    const volume = chosen?.galaxy === goal ? chosen.presence : 0;
    // The goal's own sprite, and that of a companion drawn with it.
    const companion = goal.galaxy!.companion?.key, own = { found: visit.found, share: volume };
    const others = companion ? [{ found: { id: { from: 'catalogue', key: companion } }, share: volume }] : [];
    if (chosen?.galaxy === goal && volume) expect(chosen.standIn).toEqual([own, ...others]);
    const pixels = goal.radius / now / pixelAngle;
    if (volume < 1) expect(pixels / 1080).toBeLessThan(0.35);
  }
  expect(voyage.trip).toBeUndefined();
  expect(Math.max(...came.values())).toBe(1);
  expect(left / goal.radius).toBeCloseTo(goal.arrival.distance, 1);
  expect(share).toBe(1);
  expect(voyage.near).toBe(goal);
  expect(whereabouts(voyage.places, voyage.flight.position).name).toBe(goal.name);
  const chosen = choice.choose(voyage.places, voyage.visited, voyage.flight, view, pixelAngle, step)!;
  expect(goal.radius / left / pixelAngle).toBeGreaterThan(VOLUME_FROM[1]);
  expect([chosen.galaxy, chosen.presence]).toEqual([goal, 1]);
  return frames * step;
}

describe('flying to a real galaxy', () => {
  for (const name of ['Andromeda', 'Whirlpool']) it(`from Earth to ${name}`, async () => {
    const voyage = await begin();
    for (let i = 0; i < 60; i++) voyage.step(still, step);
    voyage.flyTo(names.byName(name)!);
    const goal = voyage.trip!.goal;
    console.log(`${name}: ${(await flyAndWatch(voyage, goal)).toFixed(0)} s`);
  });

  it('by looking at one with only a number', async () => {
    const i = rowOf('NGC 2500'), at = placeOf(i), away = 60 * catalogue.radius[i];
    const space = newSpace(), voyage = await begin(space);
    const position: Position = move({ frame: universe, offset: add(at, [0, 0, away]) }, [0, 0, 0]);
    voyage.flight = { ...voyage.flight, position, forward: [0, 0, -1], right: [1, 0, 0], up: [0, 1, 0] };
    await voyage.settle();
    expect(voyage.visited).toEqual([]);
    const goal = voyage.lookedAt()!;
    expect(goal.name).toBe('NGC 2500');
    expect(goal.origin).toBe('catalogue');
    voyage.flyTo(goal);
    // Leaving no solid place, a flight swings round to its arrival height from the start, which its velocity leaves out.
    await flyAndWatch(voyage, goal, 0.45 * step * (Math.PI / 2));
    expect(length(displacement(position, voyage.flight.position))).toBeGreaterThan(0.9 * away * MEGAPARSEC - 3 * goal.radius);
    expect(LIGHT_YEAR).toBeLessThan(goal.radius);
  });
});

describe('the Whirlpool and its companion', () => {
  const host = () => real.place('NGC5194');
  const goalOf = (voyage: Voyage) => voyage.visited.find((one) => keyOf(one.place) === 'NGC5195')!;
  /** What is drawn now: never the companion's own volume, and both sprites give up just what the host's takes. */
  function watch(voyage: Voyage, choice: VolumeChoice, seconds = step) {
    const chosen = choice.choose(voyage.places, voyage.visited, voyage.flight, view, pixelAngle, seconds);
    if (!chosen || !/NGC519[45]/.test(String(keyOf(chosen.galaxy)))) return 0;
    expect(keyOf(chosen.galaxy)).toBe('NGC5194');
    expect(chosen.standIn.map((one) => [one.found.id, one.share])).toEqual(['NGC5194', 'NGC5195'].map((key) => [{ from: 'catalogue', key }, chosen.presence]));
    return chosen.presence;
  }

  it('are one volume on a flight from Earth straight to the companion', async () => {
    const voyage = await begin(), choice = new VolumeChoice();
    for (let i = 0; i < 60; i++) voyage.step(still, step);
    voyage.flyTo(real.byName('NGC 5195')!);
    const goal = voyage.trip!.goal;
    let shown = 0;
    for (let i = 0; i < 200 * 60 && voyage.trip; i++) {
      voyage.step(still, step);
      await Promise.resolve();
      const presence = watch(voyage, choice);
      expect(presence).toBeGreaterThanOrEqual(shown - 1e-9);
      shown = presence;
    }
    expect(shown).toBe(1);
    for (let i = 0; i < 60; i++) voyage.step(still, step);
    // Its own arrival, name, stars and F, though the camera is inside its neighbour's radius.
    expect(length(displacement(voyage.flight.position, goal.position)) / goal.radius).toBeCloseTo(goal.arrival.distance, 1);
    expect(voyage.near).toBe(goal);
    expect(whereabouts(voyage.places, voyage.flight.position).name).toBe(goal.name);
    expect(voyage.space.home.place).toBe(goal);
    expect(voyage.lookedAt()).toBe(goal);
    expect(voyage.spot.galaxy).toBeUndefined();
  });

  it('are one volume from afar to close by the companion, and both sprites again on leaving', async () => {
    const voyage = await begin(), choice = new VolumeChoice(), from = real.place('NGC5195'), centre = from.position;
    const out = normalize(displacement(centre, host().position));
    const ways: Vec3[] = [scale(out, -1), out, [0, 1, 0], [0, -1, 0], [1, 0, 0], [0, 0, -1]];
    const stand = async (way: Vec3, radii: number) => {
      const position = rebase(move(centre, scale(way, radii * from.radius)));
      const forward = normalize(displacement(position, centre)), right = normalize([forward[1], -forward[0], 0]);
      const up: Vec3 = [right[1] * forward[2] - right[2] * forward[1], right[2] * forward[0] - right[0] * forward[2], right[0] * forward[1] - right[1] * forward[0]];
      voyage.flight = { ...voyage.flight, position, velocity: [0, 0, 0], drive: [0, 0, 0], forward, right, up };
      voyage.step(still, step);
      await Promise.resolve();
    };
    const far = 400;
    await stand(ways[0], far);
    await voyage.settle();
    let shown = 0;
    for (let i = 0; i <= 900; i++) {
      await stand(ways[0], far * (0.3 / far) ** (i / 900));
      const presence = watch(voyage, choice, i ? step : -1);
      expect(presence).toBeGreaterThanOrEqual(shown - 1e-9);
      shown = presence;
    }
    expect(shown).toBe(1);
    expect(goalOf(voyage).share).toBe(1);
    for (const way of ways) {
      for (let i = 0; i <= 300; i++) {
        await stand(way, 0.3 * (far / 0.3) ** (i / 300));
        watch(voyage, choice);
      }
      expect(watch(voyage, choice)).toBeLessThan(0.01);
      for (let i = 300; i >= 0; i--) {
        await stand(way, 0.3 * (far / 0.3) ** (i / 300));
        watch(voyage, choice);
      }
    }
  });
});
