import { matchNames, plain, type Match } from '../../ui/search';
import type { StarCatalogue } from './read';

/** A catalogue number, as typed: HD, HIP or the source's own. */
const NUMBER = /^(hd|hip|hyg) ?(\d+)$/;

/** Finds real stars by name or number. */
export class NameIndex {
  private readonly rows: number[] = [];
  /** The names of each of those, made plain once. */
  private readonly names: string[][] = [];

  /** brightness: as seen from the Sun. Of equally good matches, the brighter come first. */
  constructor(private readonly stars: StarCatalogue, brightness: (row: number) => number) {
    const named: number[] = [];
    for (let row = 0; row < stars.count; row++) if (stars.names.has(stars.id[row])) named.push(row);
    for (const row of named.sort((a, b) => brightness(b) - brightness(a))) {
      this.rows.push(row);
      this.names.push(stars.names.get(stars.id[row])!.map(plain));
    }
  }

  /** The stars that a plain query may mean, best first, at most `most`. index: in the catalogue. */
  find(query: string, most: number): Match[] {
    const number = NUMBER.exec(query);
    if (number) {
      const list = { hd: this.stars.hd, hip: this.stars.hip, hyg: this.stars.id }[number[1] as 'hd' | 'hip' | 'hyg'];
      const value = Number(number[2]), row = value > 0 ? list.indexOf(value) : -1;
      return row < 0 ? [] : [{ index: row, score: 0 }];
    }
    return matchNames(query, this.names, most).map(({ index, score }) => ({ index: this.rows[index], score }));
  }
}
