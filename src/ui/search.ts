import type { Place } from '../world/types';

/** Lower case, without accents, punctuation or a leading "the", so that small differences do not matter. */
export function plain(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ').trim().replace(/^the( |$)/, '');
}

const squash = (text: string) => text.replaceAll(' ', '');
/** Fewer letters than this are in the middle of too many names to mean anything there. */
const INSIDE = 3;

/** How well a name matches as typed, from 0 for the whole name. Infinity: not at all. */
function rank(query: string, name: string): number {
  const words = name.split(' '), close = squash(query), joined = squash(name);
  const tests = [
    name === query,
    name.startsWith(query),
    query.split(' ').every((part) => words.some((word) => word.startsWith(part))),
    query.length >= INSIDE && name.includes(query),
    joined === close,
    joined.startsWith(close),
    close.length >= INSIDE && joined.includes(close),
  ];
  const first = tests.indexOf(true);
  return first < 0 ? Infinity : first;
}

/** Edits from a typed word to a word or to the beginning of one. Two swapped neighbours count as one. */
function editsTo(typed: string, word: string): number {
  let before: number[] = [], last = Array.from({ length: word.length + 1 }, (_, j) => j);
  for (let i = 1; i <= typed.length; i++) {
    const row = [i];
    for (let j = 1; j <= word.length; j++) {
      let edits = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + Number(typed[i - 1] !== word[j - 1]));
      if (i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1]) edits = Math.min(edits, before[j - 2] + 1);
      row.push(edits);
    }
    before = last;
    last = row;
  }
  return Math.min(...last); // the last row holds every beginning of the word
}

/** Edits needed for a name to hold every typed word, or Infinity if a word is too far from all of them. */
function typos(query: string, name: string): number {
  const words = name.split(' ');
  let total = 0;
  for (const typed of query.split(' ')) {
    const least = Math.min(...words.map((word) => editsTo(typed, word)));
    if (least > (typed.length <= 3 ? 0 : typed.length <= 7 ? 1 : 2)) return Infinity;
    total += least;
  }
  return total;
}

/** The places that a typed name may mean, best first. Typos are only forgiven when nothing matches as typed. */
export function searchPlaces(query: string, places: readonly Place[]): Place[] {
  const wanted = plain(query);
  if (!wanted) return [...places];
  const by = (score: (query: string, name: string) => number) => places
    .map((place) => ({ place, score: Math.min(...[place.name, ...(place.aliases ?? [])].map((name) => score(wanted, plain(name)))) }))
    .filter((found) => found.score < Infinity)
    .sort((a, b) => a.score - b.score) // ties keep the given order
    .map((found) => found.place);
  const found = by(rank);
  return found.length ? found : by(typos);
}
