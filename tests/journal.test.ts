// @ts-expect-error the game has no Node types; only this test reads files
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import { Voyage } from '../src/game/Voyage';
import { join, newestFirst, readEntry, readJournal, writeJournal } from '../src/journal/entries';
import { Journal } from '../src/journal/journal';
import { pages } from '../src/journal/pages';
import { crop, shrink } from '../src/journal/picture';
import { arrivals, isOf, reached, Watch, within } from '../src/journal/reach';
import type { Store } from '../src/journal/store';
import type { Entry } from '../src/journal/types';
import { cross, normalize, type Vec3 } from '../src/space/vec3';
import { readGalaxies, readStars } from '../src/world/catalogue/read';
import { earth, handcrafted, milkyWay } from '../src/world/handcrafted';
import { Space } from '../src/world/space';
import { cachedCells } from './cachedCells';

const file = (name: string) => readFileSync(new URL(`../public/catalogue/${name}`, import.meta.url));
const json = (name: string) => JSON.parse(String(file(name))) as unknown;
const catalogues = {
  stars: readStars(new Uint8Array(file('stars.bin')).buffer, json('star-names.json')),
  galaxies: readGalaxies(new Uint8Array(file('galaxies.bin')).buffer, json('galaxy-names.json') as never),
};
const cells = cachedCells();
const begin = () => new Voyage(new Space(cells, catalogues), viewFromShot(shots.earth), earth);

describe('the watch', () => {
  const look = (watch: Watch, times: number, seconds = 0.5, near = ['a']) =>
    Array.from({ length: times }, () => watch.look(near, seconds)).flat();

  it('tells once, after 2 seconds without a break', () => {
    const watch = new Watch();
    expect(look(watch, 4)).toEqual([]);
    expect(look(watch, 1)).toEqual(['a']);
    expect(look(watch, 20)).toEqual([]);
    look(watch, 1, 0.5, []);
    expect(look(watch, 4)).toEqual([]);
    expect(look(watch, 1)).toEqual(['a']);
  });

  it('holds back what is due while told to wait, and counts the stay all the same', () => {
    const watch = new Watch();
    expect(Array.from({ length: 8 }, () => watch.look(['a'], 0.5, true)).flat()).toEqual([]);
    expect(watch.look(['a'], 0.5)).toEqual(['a']);
    expect(look(watch, 8)).toEqual([]);
  });

  it('tells at once what a jump arrives at, and only once', () => {
    const watch = new Watch();
    expect(watch.look(['a'], 0.25, false, true)).toEqual(['a']);
    expect(look(watch, 8)).toEqual([]);
  });

  it('starts over after a break, and is not filled by a sleeping tab', () => {
    const watch = new Watch();
    look(watch, 4);
    look(watch, 1, 0.5, []);
    expect(look(watch, 4)).toEqual([]);
    const asleep = new Watch();
    expect(look(asleep, 4, 3600)).toEqual([]);
    expect(look(asleep, 1, 3600)).toEqual(['a']);
  });
});

describe('the places reached at the start', () => {
  it('count only after they have once been out of reach', () => {
    const arrived = arrivals();
    expect(arrived(['earth'], ['earth'])).toEqual([]);
    expect(arrived(['earth', 'moon'], ['earth', 'moon'])).toEqual(['moon']);
    expect(arrived(['moon'], ['moon'])).toEqual(['moon']);
    expect(arrived(['earth', 'moon'], ['earth', 'moon'])).toEqual(['earth', 'moon']);
  });

  it('are not let go by looking away', () => {
    const voyage = begin(), page = pages.find((one) => one.id === 'earth')!, arrived = arrivals();
    const [x, y, z] = voyage.flight.forward;
    const away = { ...voyage.flight, forward: [-x, -y, -z] as Vec3 };
    const look = (camera: typeof away) => arrived(
      within(page, earth, camera) ? [page.id] : [], reached(page, earth, camera, 16 / 9) ? [page.id] : [],
    );
    expect(reached(page, earth, voyage.flight, 16 / 9)).toBe(true);
    expect(reached(page, earth, away, 16 / 9)).toBe(false);
    for (const camera of [voyage.flight, away, voyage.flight]) expect(look(camera)).toEqual([]);
  });

  it('do not take the Milky Way for reached from inside it', () => {
    const voyage = begin(), page = pages.find((one) => isOf(one, milkyWay))!;
    expect(within(page, milkyWay, voyage.flight)).toBe(false);
  });
});

describe('the pages', () => {
  it('are well made', () => {
    expect(new Set(pages.map((page) => page.id)).size).toBe(pages.length);
    for (const { id, title, facts, hint } of pages) {
      expect([2, 3], id).toContain(facts.length);
      expect(hint.toLowerCase(), id).not.toContain(title.toLowerCase());
    }
  });

  it('are each reached by a jump to their place', () => {
    const voyage = begin(), { catalogue } = voyage.space;
    const missed = pages.filter((page) => {
      const { of } = page;
      const goal = typeof of === 'string' ? voyage.places.find((place) => place.name === of)
        : catalogue!.byName(of.kind === 'star' ? `HYG ${of.key}` : page.title);
      if (!goal || !isOf(page, goal)) return true;
      voyage.jumpTo(goal);
      const place = voyage.places.find((one) => isOf(page, one));
      return !place || !reached(page, place, voyage.flight, 16 / 9);
    });
    expect(missed.map((page) => page.id)).toEqual([]);
  }, 60000);

  it('are there for every place placed by hand, and filled by reaching it', () => {
    const voyage = begin(), missed: string[] = [];
    for (const goal of handcrafted.places()) {
      voyage.jumpTo(goal);
      const place = voyage.places.find((one) => one.name === goal.name)!;
      const own = pages.filter((page) => isOf(page, place));
      if (own.length !== 1 || !reached(own[0], place, voyage.flight, 16 / 9)) missed.push(goal.name);
    }
    expect(missed).toEqual([]);
  }, 60000);

  it('of a galaxy are filled by reaching the hole inside it', () => {
    const voyage = begin(), { catalogue } = voyage.space, missed: string[] = [];
    let holes = 0;
    for (const page of pages) {
      if (typeof page.of === 'string' || page.of.kind !== 'galaxy') continue;
      voyage.jumpTo(catalogue!.byName(page.title)!);
      const hole = voyage.visited.find((visit) => isOf(page, visit.place))?.hole;
      if (!hole) continue;
      holes++;
      voyage.jumpTo(hole);
      const galaxy = voyage.places.find((one) => isOf(page, one));
      if (!galaxy || !reached(page, galaxy, voyage.flight, 16 / 9)) missed.push(page.id);
    }
    expect(holes).toBeGreaterThan(3);
    expect(missed).toEqual([]);
  }, 60000);

  it('need their place on the screen, and in the picture for one taken unasked', () => {
    const voyage = begin(), page = pages.find((one) => one.id === 'earth')!;
    const { position, radius, arrival } = earth, far = arrival.distance * radius;
    // Looking along -z, with the Earth turned so many degrees to the right of the middle, or above it.
    const seen = (right: number, up: number, aspect: number, pictured = false, forward: Vec3 = [0, 0, -1]) => {
      const x = Math.tan((right * Math.PI) / 180) * far, y = Math.tan((up * Math.PI) / 180) * far;
      return reached(page, earth, {
        ...voyage.flight, fov: 60, forward, right: [1, 0, 0], up: [0, 1, 0],
        position: { frame: position.frame, offset: [0, 0, 0].map((_, i) => position.offset[i] + [-x, -y, far][i] / position.frame.unit) as unknown as Vec3 },
      }, aspect, pictured);
    };
    const edge = (Math.asin(1 / arrival.distance) * 180) / Math.PI;
    // A tall screen is narrow: what would be on a wide one is off it.
    expect(seen(edge + 22, 0, 16 / 9)).toBe(true);
    expect(seen(edge + 22, 0, 9 / 19)).toBe(false);
    // High on a tall screen: on it, but outside the middle band a picture keeps.
    expect(seen(0, edge + 15, 9 / 19)).toBe(true);
    expect(seen(0, edge + 15, 9 / 19, true)).toBe(false);
    expect(seen(0, 0, 9 / 19, true)).toBe(true);
    expect(seen(0, 0, 16 / 9, false, [0, 0, 1])).toBe(false); // behind
  });

  it('count a tiny far place in the middle of a tilted view', () => {
    const page = pages.find((one) => one.id === 'earth')!, far = 3e12;
    const speck = { ...earth, radius: 1, arrival: { distance: far, elevation: 0 } };
    const missed = ([[1, 2, 3], [-3, 1, 2], [2, -5, 1], [1, 1, -4], [5, 3, -2], [-1, -2, -7]] as Vec3[]).filter((way) => {
      const forward = normalize(way), right = normalize(cross(forward, [0, 1, 0])), up = cross(right, forward);
      const offset = speck.position.offset.map((value, i) => value - (forward[i] * far) / speck.position.frame.unit) as unknown as Vec3;
      return !reached(page, speck, { fov: 60, forward, right, up, position: { frame: speck.position.frame, offset } }, 16 / 9);
    });
    expect(missed).toEqual([]);
  });

  it('do not give the Milky Way away at the start', () => {
    const voyage = begin(), page = pages.find((one) => isOf(one, milkyWay))!;
    const ways: Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], normalize([1, 1, 1])];
    for (const forward of ways) expect(reached(page, milkyWay, { ...voyage.flight, forward }, 16 / 9)).toBe(false);
  });
});

const day = Date.UTC(2026, 0, 1);
const entry = (page: string, found = day, spot = 'here'): Entry => ({ page, found, spot });

const picture = (taken: number, image = 'data:image/webp;base64,UklGRg==') => ({ image, taken });

describe('a saved journal', () => {
  it('shows the newest pages first, and those of one time in the order of the pages', () => {
    const [a, b, c, d] = pages;
    const entries = new Map([entry(c.id, day + 1), entry(a.id), entry(b.id, day + 1), entry('from-a-newer-game')].map((one) => [one.page, one]));
    expect(newestFirst([a, b, c, d], entries)).toEqual([b, c, a]);
  });

  it('joins pictures: the later one with its view, and the earliest day', () => {
    const early = { ...entry('a', day, 'early'), picture: picture(1) };
    const late = { ...entry('a', day + 1, 'late'), picture: picture(2) };
    const later = { ...late, found: day };
    expect(join(early, late)).toEqual(later);
    expect(join(late, early)).toEqual(later);
    expect(join(entry('a', day - 1), late)).toEqual({ ...late, found: day - 1 });
    expect(join(early, entry('a', day - 1))).toEqual({ ...early, found: day - 1 });
    for (const after of [entry('a', day), entry('a', day + 1), { ...early, spot: 'tie' }]) expect(join(early, after)).toBe(early);
  });

  it('never lets an automatic picture win over the player\'s', () => {
    const auto = { ...entry('a', day, 'auto'), picture: picture(0) };
    const chosen = { ...entry('a', day, 'chosen'), picture: picture(day) };
    for (const joined of [join(auto, chosen), join(chosen, auto)]) expect(joined).toEqual(chosen);
    const journal = new Journal(fake(), pages), image = picture(0).image;
    journal.find('a', 'here', day);
    journal.illustrate('a', 'auto', image);
    journal.illustrate('a', 'chosen', image, day);
    journal.illustrate('a', 'auto again', image);
    expect(journal.entries.get('a')).toEqual(chosen);
  });

  it('reads a good picture, and refuses any other', () => {
    const good = { ...entry('a'), picture: picture(day) };
    expect(readEntry(good)).toEqual(good);
    const bad = [
      null, 'x', picture(day, 'data:image/png;base64,UklGRg=='), picture(day, 'data:text/html;base64,UklGRg=='),
      picture(day, 'javascript:alert(1)'), picture(day, 'data:image/webp;base64,UklGR"><script>'),
      picture(day, `data:image/webp;base64,UklGR${'A'.repeat(400000)}`), picture(day, 'data:image/webp;base64,AAAA'),
      picture(-1), picture(0.5), { image: picture(day).image },
      picture(day, 'data:image/jpeg;base64,UklGRg=='), picture(day, 'data:image/jpeg;base64,/9j/"><script>'),
    ];
    const jpeg = { ...entry('a'), picture: picture(day, 'data:image/jpeg;base64,/9j/4AAQ') };
    expect(readEntry(jpeg)).toEqual(jpeg);
    expect(bad.filter((one) => readEntry({ ...entry('a'), picture: one }))).toEqual([]);
  });

  it('makes a JPEG where the browser makes no WebP', async () => {
    vi.stubGlobal('OffscreenCanvas', class {
      getContext = () => ({ drawImage: () => {} });
      convertToBlob = ({ type }: { type: string }) => Promise.resolve({ type: type === 'image/webp' ? 'image/png' : type });
    });
    vi.stubGlobal('FileReader', class {
      result = '';
      onload = () => {};
      readAsDataURL(blob: { type: string }) { this.result = `data:${blob.type};base64,/9j/`; this.onload(); }
    });
    try {
      expect(await shrink({ width: 16, height: 9, close: () => {} })).toBe('data:image/jpeg;base64,/9j/');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('cuts a picture to 16:9 about the middle', () => {
    expect(crop(2560, 1080)).toEqual({ x: 320, y: 0, width: 1920, height: 1080 });
    expect(crop(1600, 1200)).toEqual({ x: 0, y: 150, width: 1600, height: 900 });
    expect(crop(1280, 720)).toEqual({ x: 0, y: 0, width: 1280, height: 720 });
  });

  it('reads back, with old spots and unknown pages, and joins a page told twice', () => {
    const entries = [entry('a', day, '{"version":1}'), entry('from-a-newer-game')];
    expect(readJournal(writeJournal(entries))).toEqual(entries);
    expect(readJournal(writeJournal([entry('a', day + 1), entry('a', day, 'first')]))).toEqual([entry('a', day, 'first')]);
    expect(readEntry({ ...entry('a'), more: 1 })).toEqual(entry('a'));
    const future = entry('a', Date.UTC(9999, 0, 1));
    expect(readEntry(future)).toEqual(future);
    expect(join(entry('a', day, 'before'), entry('a', day, 'after')).spot).toBe('before');
  });

  it('is refused whole if anything is wrong', () => {
    const of = (...entries: unknown[]) => JSON.stringify({ journal: 1, entries });
    const refused = [
      '', 'no', 'null', '[]', '{}', '{"journal":2,"entries":[]}', '{"journal":1,"entries":{}}',
      of(null), of(entry('')), of(entry('a'.repeat(101))), of({ ...entry('a'), page: 1 }),
      of(entry('a', -1)), of(entry('a', day + 0.5)), of(entry('a', 8.64e15 + 1)),
      of({ ...entry('a'), found: String(day) }), of(entry('a', day, 'x'.repeat(4001))), of({ page: 'a', found: day }),
      of(entry('a'), {}), of(...Array.from({ length: 10001 }, () => entry('a'))),
    ];
    expect(refused.filter((text) => readJournal(text))).toEqual([]);
  });
});

/** A store that can be made to fail. */
function fake(stored: Entry[] = []) {
  const kept: string[][] = [];
  const store: Store & { broken: boolean; kept: string[][] } = {
    broken: false,
    kept,
    load: () => (store.broken ? Promise.reject(new Error('no')) : Promise.resolve(stored)),
    keep(entries) {
      if (store.broken) throw new Error('no');
      kept.push(entries.map((one) => one.page));
      return Promise.resolve();
    },
  };
  return store;
}
const turn = () => new Promise((next) => setTimeout(next));

describe('the journal', () => {
  it('loses nothing while the store fails, and repeats it', async () => {
    const store = fake(), journal = new Journal(store, pages);
    store.broken = true;
    await journal.load();
    expect(journal.saved).toBe(false);
    expect(journal.find('a', 'here', day)).toBe(true);
    expect(journal.find('a', 'there', day)).toBe(false);
    await turn();
    expect(journal.entries.get('a')).toEqual(entry('a'));
    store.broken = false;
    journal.find('b', 'here', day);
    await turn();
    expect(store.kept).toEqual([['a', 'b']]);
    expect(journal.saved).toBe(true);
  });

  it('fetches what a failed load missed', async () => {
    for (const again of [(journal: Journal) => journal.sync(), (journal: Journal) => { journal.find('b', 'here', day); }]) {
      const store = fake([entry('a')]), journal = new Journal(store, pages);
      store.broken = true;
      await journal.load();
      store.broken = false;
      await again(journal);
      await turn();
      expect(journal.entries.get('a')).toEqual(entry('a'));
      expect(journal.saved).toBe(true);
    }
  });

  it('joins what a late load brings', async () => {
    const journal = new Journal(fake([entry('a', day - 1, 'first'), entry('b')]), pages), loading = journal.load();
    journal.find('a', 'later', day);
    journal.find('c', 'here', day);
    await loading;
    expect([...journal.entries.values()].map((one) => one.spot).sort()).toEqual(['first', 'here', 'here']);
  });

  it('keeps the pages bare when their pictures cannot be kept', async () => {
    const kept: Entry[] = [];
    const journal = new Journal({
      load: () => Promise.resolve([]),
      keep: (entries) => {
        if (entries.some((one) => one.picture)) return Promise.reject(new Error('full'));
        kept.push(...entries);
        return Promise.resolve();
      },
    }, pages);
    await journal.load();
    journal.find('a', 'here', day);
    journal.illustrate('a', 'there', picture(day).image, day);
    await turn();
    expect(kept.at(-1)).toEqual(entry('a', day, 'there'));
    expect(journal.saved).toBe(false);
    expect(journal.entries.get('a')!.picture).toBeDefined();
  });

  it('takes a file, and counts the pages that are new', async () => {
    const store = fake(), journal = new Journal(store, pages), [one, two] = pages;
    journal.find(one.id, 'here', day);
    expect(await journal.take('no')).toBeUndefined();
    expect(await journal.take(writeJournal([entry(one.id, day - 1), entry(two.id), entry('from-a-newer-game')]))).toBe(1);
    expect(journal.entries.get(one.id)!.found).toBe(day - 1);
    expect(store.kept.at(-1)).toEqual([one.id, two.id, 'from-a-newer-game']);
    expect(readJournal(journal.text())).toHaveLength(3);
  });
});

describe('the borders of the journal', () => {
  const src = new URL('../src/', import.meta.url);
  const inside = new URL('journal/', src).href;
  const imports = (readdirSync(src, { recursive: true }) as string[])
    .filter((name) => name.endsWith('.ts'))
    .flatMap((name) => {
      const at = new URL(name.replaceAll('\\', '/'), src), text = String(readFileSync(at));
      return [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)(['"`])([^'"`\n]+)\1/g)].map((found) => ({
        file: at.href.slice(src.href.length),
        ours: at.href.startsWith(inside),
        relative: found[2].startsWith('.'),
        to: new URL(found[2], at).href,
        typeOnly: /\bimport\s+type\s[^;'"]*$/.test(text.slice(0, found.index)),
      }));
    });

  it('let only main.ts in', () => {
    const into = imports.filter((one) => !one.ours && one.relative && one.to.startsWith(inside));
    expect(into.filter((one) => one.file !== 'main.ts')).toEqual([]);
  });

  it('let the journal use little', () => {
    const words = new URL('ui/words', src).href, types = new URL('world/types', src).href;
    const ours = imports.filter((one) => one.ours);
    expect(ours.length).toBeGreaterThan(5);
    expect(ours.filter((one) => !(one.relative && (one.to.startsWith(inside) || one.to.startsWith(new URL('space/', src).href)
      || one.to === words || (one.to === types && one.typeOnly))))).toEqual([]);
  });
});
