// @ts-expect-error the game has no Node types; only this test reads files
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RealGalaxies } from '../src/world/catalogue/galaxies';
import { readGalaxies } from '../src/world/catalogue/read';
import { fillCells, STRIDE, type Found } from '../src/world/cells';
import { cook } from '../src/world/cells.worker';
import type { GalaxyShape } from '../src/world/galaxyShape';
import { milkyWay, universe } from '../src/world/handcrafted';
import { coreMass, holeOf } from '../src/world/holes';
import { homeOf } from '../src/world/home';
import { galaxyPlace } from '../src/world/imagined';
import { galaxyRecipe } from '../src/world/space';
import type { Place } from '../src/world/types';

type Galaxy = Place & { readonly galaxy: GalaxyShape };

/** Imagined galaxies of the two smallest sizes of cell, which are by far the most, made as the game makes them. */
function imagined(): [string, Galaxy][] {
  const source = cook(galaxyRecipe), made: [string, Galaxy][] = [];
  for (const level of [0, 1]) {
    for (let x = 0; x < 30; x++) {
      const cell = { level, x: 40 + 3 * x, y: 7, z: -11 }, data = fillCells(source, [cell]);
      for (let index = 0; index < source.capacity; index++) {
        const values = data.subarray(index * STRIDE, (index + 1) * STRIDE);
        if (!values[3]) continue;
        const id = { from: 'cells', ...cell, index } as const;
        const place = galaxyPlace({ frame: universe, offset: [0, 0, 0] }, { id, values } as unknown as Found) as Galaxy;
        made.push([homeOf(place, id).key, place]);
      }
    }
  }
  return made;
}

describe('the black hole maker', () => {
  it('has the real ones, and none of its own for the homes placed by hand', () => {
    const of = (key: string) => holeOf(key, milkyWay);
    const seen = (key: string) => {
      const hole = of(key)!;
      expect(hole.measured).toBe(true);
      return [hole.kind, hole.blackHole.solarMasses, hole.blackHole.bare ?? false];
    };
    expect(seen('g:NGC0224')).toEqual(['quiet', 1.4e8, true]);
    expect(seen('g:NGC4486')).toEqual(['jet', 6.5e9, false]);
    expect(seen('g:NGC5128')).toEqual(['jet', 5.5e7, false]);
    expect(seen('g:NGC4594')).toEqual(['feeding', 6.6e8, false]);
    for (const key of ['g:NGC0598', '', 'g:3c273', 'g:rbh1-galaxy']) expect(of(key)).toBeUndefined();
    const file = (name: string) => readFileSync(new URL(`../public/catalogue/${name}`, import.meta.url));
    const real = new RealGalaxies(readGalaxies(new Uint8Array(file('galaxies.bin')).buffer, JSON.parse(String(file('galaxy-names.json')))));
    expect(real.place('NGC0598').about).toContain('No black hole has been found');
  });

  it('gathers stars round it, the same every time, and changes no others', () => {
    const file = (name: string) => readFileSync(new URL(`../public/catalogue/${name}`, import.meta.url));
    const real = new RealGalaxies(readGalaxies(new Uint8Array(file('galaxies.bin')).buffer, JSON.parse(String(file('galaxy-names.json')))));
    const andromeda = real.place('NGC0224') as Galaxy, id = { from: 'catalogue', key: 'NGC0224' } as const;
    const plain = cook(homeOf(andromeda, id).recipe), crowded = cook(homeOf(andromeda, id, true).recipe);
    /** The stars of a cell, and how near the centre each is, in light-years. */
    const stars = (source: typeof plain, x: number) => {
      const data = fillCells(source, [{ level: 1, x, y: 0, z: 0 }]), size = source.sizes[1];
      const all = Array.from({ length: source.capacity }, (_, i) => data.subarray(i * STRIDE, (i + 1) * STRIDE)).filter((star) => star[3]);
      return { data, count: all.length, near: all.filter((s) => Math.hypot((x + s[0]) * size, s[1] * size, s[2] * size) < 2).length };
    };
    const before = stars(plain, 0), after = stars(crowded, 0);
    expect(after.count).toBeGreaterThan(before.count);
    expect(after.near).toBeGreaterThan(before.near + 10);
    expect(after.data.slice(0, before.count * STRIDE)).toEqual(before.data.slice(0, before.count * STRIDE));
    expect(stars(crowded, 0).data).toEqual(after.data);
    expect(stars(crowded, 1).data).toEqual(stars(plain, 1).data);
  });

  it('gives imagined galaxies the same hole every time, in the shares planned', () => {
    const galaxies = imagined();
    expect(galaxies.length).toBeGreaterThan(3000);
    const count = { quiet: 0, feeding: 0, jet: 0 };
    let tiny = 0, without = 0;
    for (const [key, place] of galaxies) {
      const hole = holeOf(key, place);
      if (coreMass(place) < 5e8) {
        tiny++;
        if (!hole) without++;
      }
      if (!hole) continue;
      count[hole.kind]++;
      if (hole.kind === 'jet') expect(place.galaxy.arms).toBe(0);
      expect(hole.blackHole.solarMasses).toBeGreaterThan(1e4);
      expect(hole.blackHole.solarMasses).toBeLessThan(2e10);
    }
    const all = count.quiet + count.feeding + count.jet;
    expect(count.quiet / all).toBeGreaterThan(0.85);
    expect(count.quiet / all).toBeLessThan(0.95);
    expect(count.jet / all).toBeGreaterThan(0.003);
    expect(count.jet / all).toBeLessThan(0.03);
    expect(without / tiny).toBeGreaterThan(0.7);
    const [key, place] = galaxies.find(([k, p]) => holeOf(k, p))!;
    expect(holeOf(key, place)).toEqual(holeOf(key, place));
  });
});
