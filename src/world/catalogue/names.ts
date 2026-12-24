import { matchNames, plain, TYPO, type Match } from '../../ui/search';

/** What a plain query asks for: the rows of a catalogue number, or words to look for in the names. */
export type Reading = (query: string) => Match[] | { readonly words: string; readonly exactly?: boolean };

/** Finds the objects of a catalogue by name or number. */
export class NameIndex {
  private readonly rows: number[] = [];
  /** The names of each of those, made plain once. */
  private readonly names: string[][] = [];

  /**
   * namesOf: of a row, if it has any. brightness: as seen from the Sun. Of equally good matches, the brighter come first.
   * read: says what a query means. exactly: typos are not forgiven, as in a number.
   */
  constructor(
    count: number, namesOf: (row: number) => readonly string[] | undefined, brightness: (row: number) => number,
    private readonly read: Reading,
  ) {
    const named: number[] = [];
    for (let row = 0; row < count; row++) if (namesOf(row)) named.push(row);
    for (const row of named.sort((a, b) => brightness(b) - brightness(a))) {
      this.rows.push(row);
      this.names.push(namesOf(row)!.map(plain));
    }
  }

  /** The objects that a plain query may mean, best first, at most `most`. index: in the catalogue. */
  find(query: string, most: number): Match[] {
    const asked = this.read(query);
    if (Array.isArray(asked)) return asked;
    const found = matchNames(asked.words, this.names, most).map(({ index, score }) => ({ index: this.rows[index], score }));
    return asked.exactly ? found.filter(({ score }) => score < TYPO) : found;
  }
}
