import { describe, expect, it } from 'vitest';
import { bookmarkKey, bookmarkOf, Bookmarks, MOST, positionOf } from '../src/bookmarks/store';
import { shots, viewFromShot } from '../src/debug/shots';
import { Voyage } from '../src/game/Voyage';
import { displacement } from '../src/space/frames';
import { length } from '../src/space/vec3';
import { earth } from '../src/world/handcrafted';
import { loneIn } from '../src/world/imaginedHoles';
import { nebulaIn } from '../src/world/imaginedNebulae';
import { milkyWayHome } from '../src/world/home';
import { Space } from '../src/world/space';
import type { Place } from '../src/world/types';
import { cells, loadGalaxies, loadStars } from './setup';

const catalogues = { stars: loadStars(), galaxies: loadGalaxies() };

async function begin(): Promise<Voyage> {
  const voyage = new Voyage(new Space(cells, catalogues), viewFromShot(shots.earth), earth);
  await voyage.settle();
  return voyage;
}

function memory() {
  const kept = new Map<string, string>();
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => { kept.set(key, value); },
    kept,
  };
}

/** A cell of the Milky Way's space that holds one. */
function firstCell(holds: (cell: [number, number, number]) => unknown): [number, number, number] {
  for (let i = 0; i < 40; i++) {
    for (let j = 0; j < 40; j++) {
      for (let k = -2; k < 3; k++) if (holds([i, k, j])) return [i, k, j];
    }
  }
  throw new Error('None found');
}

/** An imagined star with planets, visited. */
function imaginedSystem(voyage: Voyage): [Place, Place] {
  for (const { stream, at } of voyage.space.streamsOf('star')) {
    if (stream !== voyage.space.stars) continue;
    const skipped = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const found = stream.find(at, false, (x, y, z, distance) => (skipped.has(`${x} ${y} ${z}`) ? Infinity : distance))!;
      skipped.add(found.offset.join(' '));
      const star = voyage.standBesideImagined({ star: found }, viewFromShot.bind(undefined, shots.earth));
      const planet = voyage.places.find((one) => one.origin === 'imagined' && one.orbit && one.name.startsWith(star.name));
      if (planet) return [star, planet];
    }
  }
  throw new Error('No imagined star with planets');
}

const same = (a: Place, b: ReturnType<typeof positionOf>) => length(displacement(a.position, b));

describe('bookmarks', () => {
  it('come back the same after a reload, imagined ones too', async () => {
    const voyage = await begin(), storage = memory(), bookmarks = new Bookmarks(() => storage);
    const keep = (place: Place) => {
      expect(bookmarks.add(bookmarkOf(voyage, place))).toBe(true);
      return place;
    };
    const mars = keep(voyage.places.find((one) => one.name === 'Mars')!);
    const sirius = keep(voyage.standBeside(voyage.space.catalogue!.byName('Sirius')!, viewFromShot.bind(undefined, shots.earth)));
    const [star, planet] = imaginedSystem(voyage);
    keep(star);
    keep(planet);
    const cloud = keep(voyage.standBesideImagined({ nebula: firstCell(nebulaIn) }, viewFromShot.bind(undefined, shots.earth)));
    const lone = firstCell((cell) => loneIn(milkyWayHome, cell));
    const hole = keep(voyage.standBesideImagined({ home: milkyWayHome, cell: lone }, viewFromShot.bind(undefined, shots.earth)));

    // A new page, with the planets where they were.
    const next = await begin(), read = new Bookmarks(() => storage);
    expect(read.list.map(bookmarkKey)).toEqual(bookmarks.list.map(bookmarkKey));
    [mars, sirius, star, planet, cloud, hole].forEach((before, index) => {
      const after = next.placeOf(read.list[index].spot)!;
      expect(after.name).toBe(before.name);
      expect(after.radius).toBe(before.radius);
      expect(same(after, positionOf(read.list[index]))).toBeLessThan(Math.max(1e7, 1e-9 * length(read.list[index].from)));
      expect(bookmarkKey(bookmarkOf(next, after))).toBe(bookmarkKey(read.list[index]));
    });
  });

  it('bring back an imagined galaxy', async () => {
    const voyage = await begin(), storage = memory();
    const { stream, at } = voyage.space.streamsOf('galaxy')[0];
    const galaxy = voyage.standBesideImagined({ galaxy: stream.find(at, false, (_x, _y, _z, distance) => distance)!, itself: true },
      viewFromShot.bind(undefined, shots.earth));
    expect(galaxy.origin).toBe('imagined');
    new Bookmarks(() => storage).add(bookmarkOf(voyage, galaxy));
    expect((await begin()).placeOf(new Bookmarks(() => storage).list[0].spot)?.name).toBe(galaxy.name);
  });

  it(`keep at most ${MOST}, and remove`, async () => {
    const voyage = await begin(), storage = memory(), bookmarks = new Bookmarks(() => storage);
    const all = voyage.places.slice(0, MOST + 1).map((place) => bookmarkOf(voyage, place));
    for (const one of all.slice(0, MOST)) expect(bookmarks.add(one)).toBe(true);
    expect(bookmarks.add(all[0])).toBe(true); // already kept
    expect(bookmarks.add(all[MOST])).toBe(false);
    expect(new Bookmarks(() => storage).list).toHaveLength(MOST);
    bookmarks.remove(bookmarkKey(all[0]));
    expect(bookmarks.add(all[MOST])).toBe(true);
    expect(new Bookmarks(() => storage).list.map(bookmarkKey)).toEqual(all.slice(1).map(bookmarkKey));
  });

  it('are safe with blocked or full storage', async () => {
    const voyage = await begin(), one = bookmarkOf(voyage, earth);
    const blocked = new Bookmarks(() => { throw new Error('blocked'); });
    expect(blocked.add(one)).toBe(true);
    expect([blocked.list.length, blocked.kept]).toEqual([1, false]);
    const full = new Bookmarks(() => ({ getItem: () => null, setItem: () => { throw new Error('full'); } }));
    full.add(one);
    full.load(); // what could not be stored is not lost
    expect([full.list.length, full.kept]).toEqual([1, false]);
  });

  it('are safe with corrupt data, and drop only what is broken', async () => {
    const voyage = await begin(), storage = memory();
    new Bookmarks(() => storage).add(bookmarkOf(voyage, earth));
    const [key, text] = [...storage.kept][0];
    for (const broken of ['{', 'null', '"x"', '{"a":1}', '[null,1,"x",{},{"spot":{}}]']) {
      storage.setItem(key, broken);
      expect(new Bookmarks(() => storage).list).toEqual([]);
    }
    const good = (JSON.parse(text) as { spot: object; from: unknown }[])[0];
    const imagined = { ...good, spot: { ...good.spot, rules: -1, nebula: [1, 2, 3] } };
    // A real place outlasts a change of the rules for imagined ones.
    const old = { ...good, spot: { ...good.spot, rules: -1 } };
    storage.setItem(key, JSON.stringify([{ ...good, from: [1, null, 0] }, imagined, old]));
    expect(new Bookmarks(() => storage).list.map(({ spot }) => spot.near)).toEqual(['Earth']);
    // What names nothing that is here is not made into another place.
    expect(voyage.placeOf({ ...new Bookmarks(() => storage).list[0].spot, near: 'Nowhere' })).toBeUndefined();
  });
});
