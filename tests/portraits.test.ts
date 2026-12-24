// @ts-expect-error the game has no Node types; only this test reads files
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readOptions } from '../src/debug/options';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../src/space/vec3';
import { kindOfStage, ownOf, realShape, RealGalaxies } from '../src/world/catalogue/galaxies';
import { M51_GLOW, portraitAt, PORTRAITS } from '../src/world/catalogue/portraits';
import { readGalaxies } from '../src/world/catalogue/read';
import { celestial } from '../src/world/directions';
import { axesOf } from '../src/world/home';
import { armStrength, densityParts, looksOf, ringLift } from '../src/world/galaxyShape';
import { ageOf } from '../src/world/starCells';
import { galaxyKind, galaxyShape } from '../src/world/imagined';
import { matter } from './volumeModel';

const file = (name: string) => readFileSync(new URL(`../public/catalogue/${name}`, import.meta.url));
const catalogue = readGalaxies(new Uint8Array(file('galaxies.bin')).buffer, JSON.parse(String(file('galaxy-names.json'))) as string[][]);

describe('portraits of famous galaxies', () => {
  it('leave the stars of every other galaxy where they were', () => {
    for (const own of [0.1, 0.5, 0.7, 0.9]) {
      const shape = galaxyShape(own);
      for (const [x, y, z] of [[0, 0, 0], [0.2, 0.01, -0.1], [-0.5, 0.2, 0.4], [0.9, 0.001, 0]]) {
        const r = Math.hypot(x, z), rim = Math.max(0, Math.min(1, (r - 0.8) / 0.25));
        const [disc, bulge] = densityParts(shape, x, y, z);
        expect(disc).toBeCloseTo(Math.exp(-r / shape.disc - Math.abs(y) / shape.thickness) * (0.45 + 0.9 * armStrength(shape, x, z)) * (1 - rim * rim * (3 - 2 * rim)), 12);
        expect(bulge).toBeCloseTo(1.6 * Math.exp(-Math.hypot(r, y * 1.5) / shape.bulge), 12);
      }
    }
  });

  it('are found by their key, with a number that the shader reads back whole', () => {
    for (const portrait of PORTRAITS) {
      const stage = catalogue.stage[catalogue.keys.indexOf(portrait.key)], own = ownOf(portrait.key, stage);
      expect(realShape(portrait.key, stage, 0)).toBe(portrait.shape);
      expect(portraitAt(own)).toBe(portrait);
      expect(galaxyKind(own)).toBe(kindOfStage(stage));
    }
    // With the numbers in the shader: placeCellGalaxy packs it with the streak's share in thousandths, in 32 bits.
    const shader = String(readFileSync(new URL('../src/render/cells/web.wgsl.ts', import.meta.url)));
    const put = /clamp\(two\.w, 0\.0, ([\d.]+)\) \* ([\d.]+)\) \+ 0\.5\) \/ ([\d.]+),/.exec(shader)!.slice(1).map(Number);
    const read = /let own = \(floor\(fract\(extra\.x\) \* ([\d.]+)\) \+ 0\.5\) \/ ([\d.]+);/.exec(shader)!.slice(1).map(Number);
    for (const own of PORTRAITS.map((portrait) => ownOf(portrait.key, 0)).concat(0.5 / 256, 255.5 / 256)) {
      for (const share of [0, 1, 500, 998]) {
        const packed = Math.fround(share + (Math.floor(Math.min(own, put[0]) * put[1]) + 0.5) / put[2]);
        expect((Math.floor((packed - Math.floor(packed)) * read[0]) + 0.5) / read[1]).toBe(own);
      }
    }
  });

  it('keep the young stars of a ring bluer than those just inside it', () => {
    for (const { shape } of PORTRAITS) {
      const { ring } = shape;
      if (!ring?.young) continue;
      // The power that heat is raised to: less is bluer.
      const age = (r: number) => ageOf(shape, ...densityParts(shape, r, ringLift(ring, r, 0), 0));
      // A torn ring's middle is dark: its young stars are further out.
      expect(age(ring.radius + (ring.torn ? 1.4 : -0.5) * ring.width)).toBeLessThan(age(Math.max(0.01, ring.radius - 4.5 * ring.width)) - 0.1);
    }
  });

  it('keep the middle of a torn ring free of young stars', () => {
    const { shape } = PORTRAITS.find(({ key }) => key === 'NGC5128')!;
    const fresh = (r: number) => densityParts(shape, r, ringLift(shape.ring!, r, 0), 0)[3];
    for (const r of [0.1, 0.18]) expect(fresh(r)).toBe(looksOf(shape).young);
    expect(fresh(0.3)).toBeGreaterThan(looksOf(shape).young);
  });

  it('have the same dust on both sides of the line where the angle round the disc wraps', () => {
    for (const { shape } of PORTRAITS) {
      for (let r = 0.06; r < 1; r += 0.02) {
        const [a, b] = [-1e-10, 1e-10].map((z) => matter([-r, 0.002, z], 1.6, 0.2, shape, 0, 1).dust[1]);
        expect(Math.abs(a - b)).toBeLessThan(1e-3 * (1 + a));
      }
    }
  });

  it('wind Andromeda and the Whirlpool anticlockwise from outside in, and Triangulum clockwise, as seen from the Sun', () => {
    for (const [key, sense] of [['NGC0224', 1], ['NGC5194', 1], ['NGC0598', -1]] as const) {
      const place = new RealGalaxies(catalogue).place(key), { x, z } = axesOf(place), { pitch, turn } = place.galaxy!;
      const sight = scale(place.arrival.way!, -1), pole = celestial(0, 90);
      const north = normalize(sub(pole, scale(sight, dot(pole, sight)))), east = cross(north, sight);
      // The position angle, from north through east, of the middle of an arm at radius r.
      const at = (r: number) => {
        const angle = turn + Math.log(r / 0.1) / Math.tan(pitch), spot = add(scale(x, Math.cos(angle)), scale(z, Math.sin(angle)));
        return Math.atan2(dot(spot, east), dot(spot, north));
      };
      for (const r of [0.2, 0.35, 0.5, 0.65]) expect(sense * Math.sin(at(r - 0.005) - at(r))).toBeGreaterThan(0);
    }
  });

  it('point an arm of the Whirlpool at its companion', () => {
    const place = new RealGalaxies(catalogue).place('NGC5194'), { x, y, z } = axesOf(place), shape = place.galaxy!;
    const i = catalogue.keys.indexOf('NGC5194'), j = catalogue.keys.indexOf('NGC5195');
    const to = [0, 1, 2].map((k) => catalogue.at[3 * j + k] - catalogue.at[3 * i + k]) as unknown as Vec3;
    const along = normalize(sub(to, scale(y, dot(to, y)))), r = 0.6;
    expect(armStrength(shape, r * dot(along, x), r * dot(along, z))).toBeGreaterThan(0.99);
  });

  it('draw the Whirlpool\'s companion where the catalogue has it', () => {
    const real = new RealGalaxies(catalogue), host = real.place('NGC5194'), one = real.place('NGC5195').galaxy!;
    const { x, y, z } = axesOf(host), { at, key, size } = host.galaxy!.companion!;
    const i = catalogue.keys.indexOf('NGC5194'), j = catalogue.keys.indexOf('NGC5195');
    const world = [0, 1, 2].map((k) => (x[k] * at[0] + y[k] * at[1] + z[k] * at[2]) * catalogue.radius[i] + catalogue.at[3 * i + k]);
    world.forEach((v, k) => expect(v).toBeCloseTo(catalogue.at[3 * j + k], 6));
    expect(key).toBe('NGC5195');
    // In its own radii it is M51_GLOW, and it knows whose volume draws it.
    expect(size * catalogue.radius[i]).toBeCloseTo(M51_GLOW.size * catalogue.radius[j], 9);
    expect([one.host, one.companion]).toEqual(['NGC5194', undefined]);
  });

  it('are reached from the side of the Sun, which beside= shows too', () => {
    const real = new RealGalaxies(catalogue);
    for (const { key } of PORTRAITS) {
      const place = real.place(key), i = catalogue.keys.indexOf(key);
      const way = normalize(scale([catalogue.at[3 * i], catalogue.at[3 * i + 1], catalogue.at[3 * i + 2]] as Vec3, -1));
      expect(dot(place.arrival.way!, way)).toBeCloseTo(1, 12);
      expect(Math.sin(place.arrival.elevation)).toBeCloseTo(dot(way, place.axis!), 12);
      const view = readOptions('?beside=x').named!.view(place);
      expect(dot(normalize(view.position), way)).toBeCloseTo(1, 6);
      expect(length(view.position)).toBeCloseTo(place.arrival.distance, 6) // the catalogue is in 32 bits;
      expect(dot(view.forward, way)).toBeCloseTo(-1, 6);
      expect(dot(view.up, place.axis!)).toBeGreaterThan(0.3); // less the more it is seen from above
    }
  });
});
