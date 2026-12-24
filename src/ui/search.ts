import type { CatalogueEntry, Destination } from '../world/types';

/** Lower case, without accents, punctuation or a leading "the", so that small differences do not matter. */
export function plain(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ').trim().replace(/^the( |$)/, '');
}

/** Fewer letters than this are in the middle of too many names to mean anything there. */
const INSIDE = 3;
/** Scores from this on are for names matched only by forgiving typos: this plus the edits needed. */
export const TYPO = 10;

/** How well a name matches as typed, from 0 for the whole name. Infinity: not at all. */
function ranker(query: string): (name: string) => number {
  const parts = query.split(' '), close = query.replaceAll(' ', '');
  return (name) => {
    if (name === query) return 0;
    if (name.startsWith(query)) return 1;
    if (parts.every((part) => name.startsWith(part) || name.includes(` ${part}`))) return 2;
    if (query.length >= INSIDE && name.includes(query)) return 3;
    const joined = name.includes(' ') ? name.replaceAll(' ', '') : name;
    if (joined === close) return 4;
    if (joined.startsWith(close)) return 5;
    return close.length >= INSIDE && joined.includes(close) ? 6 : Infinity;
  };
}

/** A bit for a letter. Letters that share one only make the rejection below less sharp. */
const bit = (text: string, i: number) => 1 << (text.charCodeAt(i) & 31);

/**
 * Edits from a typed word to a word of a name, from start to end, or to the beginning of that word. Two swapped
 * neighbours count as one. Infinity if more than are allowed: none up to 3 letters, 1 up to 7, then 2.
 */
function editor(typed: string): (name: string, start: number, end: number) => number {
  const n = typed.length, allowed = n <= 3 ? 0 : n <= 7 ? 1 : 2;
  let letters = 0;
  for (let i = 0; i < n; i++) letters |= bit(typed, i);
  // Three rows of the table, used again for every word.
  let before = new Int32Array(n + allowed + 1), last = before.slice(), row = before.slice();
  return (name, start, end) => {
    if (!allowed) return end - start >= n && name.startsWith(typed, start) ? 0 : Infinity;
    // A longer beginning than this is too many edits away.
    const width = Math.min(end - start, n + allowed);
    if (width < n - allowed) return Infinity;
    // Each letter that is typed but not there costs an edit.
    let missing = letters;
    for (let j = 0; j < width; j++) missing &= ~bit(name, start + j);
    for (let count = 0; missing; missing &= missing - 1) if (++count > allowed) return Infinity;
    for (let j = 0; j <= width; j++) last[j] = j;
    let lastLeast = 0, least = 0;
    for (let i = 1; i <= n; i++) {
      row[0] = least = i;
      for (let j = 1; j <= width; j++) {
        const letter = name.charCodeAt(start + j - 1);
        let edits = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + Number(typed.charCodeAt(i - 1) !== letter));
        if (i > 1 && j > 1 && typed.charCodeAt(i - 2) === letter && typed.charCodeAt(i - 1) === name.charCodeAt(start + j - 2)) {
          edits = Math.min(edits, before[j - 2] + 1);
        }
        row[j] = edits;
        if (edits < least) least = edits;
      }
      if (least > allowed && lastLeast > allowed) return Infinity;
      lastLeast = least;
      [before, last, row] = [last, row, before];
    }
    return least > allowed ? Infinity : least; // the last row holds every beginning of the word
  };
}

/** Edits needed for a name to hold every typed word, or Infinity if a word is too far from all of them. */
function typos(query: string): (name: string) => number {
  const editors = query.split(' ').map(editor);
  return (name) => {
    let total = 0;
    for (const edits of editors) {
      let least = Infinity;
      for (let start = 0, end = 0; least > 0 && end < name.length; start = end + 1) {
        end = name.indexOf(' ', start);
        if (end < 0) end = name.length;
        least = Math.min(least, edits(name, start, end));
      }
      if (least === Infinity) return Infinity;
      total += least;
    }
    return TYPO + total;
  };
}

export interface Match { readonly index: number; readonly score: number }

/**
 * The entries that a typed name may mean, at most `most`, best first: lowest score, then the given order. Typos are
 * only forgiven when nothing matches as typed. query, and the names of each entry, must have been through `plain`.
 */
export function matchNames(query: string, entries: readonly (readonly string[])[], most: number): Match[] {
  if (!query) return [];
  for (const scorer of [ranker, typos]) {
    const score = scorer(query), found: Match[][] = []; // by score
    for (let index = 0; index < entries.length; index++) {
      let best = Infinity;
      for (const name of entries[index]) best = Math.min(best, score(name));
      if (best === Infinity) continue;
      const same = (found[best] ??= []);
      if (same.length < most) same.push({ index, score: best });
      if (best === 0 && same.length >= most) break; // nothing later can come before these
    }
    if (found.length) return found.flat().slice(0, most);
  }
  return [];
}

/** What a catalogue offers the list. */
export interface Searchable {
  /** Ones that are always listed. */
  readonly featured: readonly CatalogueEntry[];
  /** The objects that a plain query may mean, best first, at most `most`, scored as by matchNames. */
  find(query: string, most: number): readonly { readonly entry: CatalogueEntry; readonly score: number }[];
}

type Named = { readonly name: string; readonly aliases?: readonly string[] };
const namesOf = (places: readonly Named[]) => places.map((place) => [place.name, ...(place.aliases ?? [])].map(plain));

/** The places that a typed name may mean, best first, at most `most`. With nothing typed, all of them. */
export function searchPlaces<T extends Named>(query: string, places: readonly T[], most = 30): T[] {
  const wanted = plain(query);
  if (!wanted) return [...places];
  return matchNames(wanted, namesOf(places), most).map(({ index }) => places[index]);
}

/** A catalogue that also gives an object by just its name. */
export interface Catalogue extends Searchable {
  byName(name: string): CatalogueEntry | undefined;
}

/**
 * Several catalogues as one, in one ranking. Of equally good matches those of the earlier one come first. As within one
 * catalogue, typos are only forgiven when nothing matches as typed.
 */
export function together(...parts: readonly Catalogue[]): Catalogue {
  return {
    get featured() { return parts.flatMap((part) => part.featured); },
    byName: (name) => parts.map((part) => part.byName(name)).find((entry) => entry),
    find(query, most) {
      const all = parts.flatMap((part) => part.find(query, most)).sort((a, b) => a.score - b.score);
      const typed = all.filter(({ score }) => score < TYPO);
      return (typed.length ? typed : all).slice(0, most);
    },
  };
}

const keyOf = ({ catalogue }: Destination) => catalogue && `${catalogue.kind}:${catalogue.key}`;

/** The list as it stands before anything is typed: the places, and the featured objects not among them. */
export function listed(places: readonly Destination[], catalogue?: Searchable): Destination[] {
  const there = new Set(places.map(keyOf));
  return [...places, ...(catalogue?.featured.filter((one) => !there.has(keyOf(one))) ?? [])];
}

/**
 * As searchPlaces, over the listed places and the whole catalogue. Of equally good matches the listed come first. None
 * is given twice.
 */
export function searchAll(query: string, places: readonly Destination[], catalogue?: Searchable, most = 30): Destination[] {
  const wanted = plain(query);
  if (!wanted) return listed(places, catalogue);
  const short = listed(places, catalogue);
  const all = matchNames(wanted, namesOf(short), most).map(({ index, score }) => ({ entry: short[index], score }));
  // One that is listed is given as it is listed, even where the catalogue matched it better.
  const known = new Map(short.map((one) => [keyOf(one), one]));
  known.delete(undefined);
  all.push(...(catalogue?.find(wanted, most) ?? []).map(({ entry, score }) => ({ entry: known.get(keyOf(entry)) ?? entry, score })));
  all.sort((a, b) => a.score - b.score); // stable, so the listed stay first
  const given = new Set<string>();
  return all.map(({ entry }) => entry).filter((entry) => {
    const key = keyOf(entry);
    if (!key) return true;
    const first = !given.has(key);
    given.add(key);
    return first;
  }).slice(0, most);
}
