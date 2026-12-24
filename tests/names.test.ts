import { describe, expect, it } from 'vitest';
import { matchNames, plain, searchPlaces, TYPO } from '../src/ui/search';
import { seededRandom } from '../src/world/random';
import type { Place } from '../src/world/types';

/** Edits from a typed word to a word or a beginning of one, over the whole table: what the quick search must agree with. */
function slowEdits(typed: string, word: string): number {
  const table = Array.from({ length: typed.length + 1 }, (_, i) => Array.from({ length: word.length + 1 }, (_, j) => (i ? (j ? 0 : i) : j)));
  for (let i = 1; i <= typed.length; i++) {
    for (let j = 1; j <= word.length; j++) {
      let edits = Math.min(table[i - 1][j] + 1, table[i][j - 1] + 1, table[i - 1][j - 1] + Number(typed[i - 1] !== word[j - 1]));
      if (i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1]) edits = Math.min(edits, table[i - 2][j - 2] + 1);
      table[i][j] = edits;
    }
  }
  return Math.min(...table[typed.length]);
}
function slowTypos(query: string, name: string): number {
  let total = 0;
  for (const typed of query.split(' ')) {
    const least = Math.min(...name.split(' ').map((word) => slowEdits(typed, word)));
    if (least > (typed.length <= 3 ? 0 : typed.length <= 7 ? 1 : 2)) return Infinity;
    total += least;
  }
  return TYPO + total;
}

const random = seededRandom(3);
const upTo = (most: number) => Math.floor(random() * most);
const word = (letters: string, shortest: number, longest: number) =>
  Array.from({ length: shortest + upTo(longest - shortest + 1) }, () => letters[upTo(letters.length)]).join('');

describe('matching plain names', () => {
  it('gives the best first, ties in the given order, and no more than asked', () => {
    const names = [['beta hydri'], ['alpha beta'], ['betel'], ['zeta', 'beta'], ['abetab'], ['beta pictoris']];
    const all = matchNames('beta', names, 30);
    expect(all.map((one) => one.index)).toEqual([3, 0, 5, 1, 4]);
    expect(matchNames('beta', names, 3)).toEqual(all.slice(0, 3));
    expect(matchNames('beta', names, 1)).toEqual([{ index: 3, score: 0 }]);
    expect(matchNames('', names, 30)).toEqual([]);
  });

  it('gives 30 places unless asked for another number', () => {
    const places = Array.from({ length: 50 }, (_, i) => ({ name: `Star ${i}` }) as Place);
    expect(searchPlaces('star', places)).toHaveLength(30);
    expect(searchPlaces('star', places, 5)).toEqual(places.slice(0, 5));
    expect(searchPlaces('', places)).toHaveLength(50);
  });

  it('forgives exactly the typos that the whole table allows', () => {
    // Few letters, so that near misses are common.
    const names = Array.from({ length: 400 }, () => [Array.from({ length: 1 + upTo(2) }, () => word('abcde1', 1, 12)).join(' ')]);
    let forgiven = 0;
    for (let i = 0; i < 1500; i++) {
      const query = Array.from({ length: 1 + upTo(2) }, () => word('abcde1', 1, 11)).join(' ');
      const found = matchNames(query, names, names.length);
      if (found.length && found[0].score < TYPO) continue;
      const expected = names.map(([name], index) => ({ index, score: slowTypos(query, name) }))
        .filter((one) => one.score < Infinity).sort((a, b) => a.score - b.score);
      expect(found, query).toEqual(expected);
      forgiven += found.length;
    }
    expect(forgiven).toBeGreaterThan(200);
  });

  it('says how long a search of 25,000 names takes', () => {
    const catalogues = ['HD', 'HIP', 'Gliese', 'Kepler'], letters = 'abcdefghijklmnopqrstuvwxyz';
    const names = Array.from({ length: 25000 }, (_, i) => [
      plain(i % 2 ? `${catalogues[upTo(4)]} ${upTo(100000)}` : `${word(letters, 3, 9)} ${word(letters, 4, 11)}`),
    ]);
    const times = ['gliese 12', 'gleise', 'keplar 4421', 'betelguese', 'andromrda galaxy', 'xqzvwk'].map((query) => {
      matchNames(query, names, 30); // warm up
      const before = performance.now(), found = matchNames(query, names, 30);
      return `"${query}" ${(performance.now() - before).toFixed(1)} ms, ${found.length} found${found[0]?.score >= TYPO ? ' with typos' : ''}`;
    });
    console.log(`25,000 names:\n${times.join('\n')}`);
  });
});
