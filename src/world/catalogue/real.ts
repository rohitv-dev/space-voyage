import { plain, type Catalogue } from '../matching';
import type { CatalogueEntry, Place } from '../types';
import type { CatalogueBlocks } from './blocks';
import type { NameIndex } from './names';

/** The objects of one catalogue: in blocks to draw and search, with their names, and as places once chosen. */
export abstract class RealObjects implements Catalogue {
  private listed?: readonly CatalogueEntry[];

  /** always: the names of those that are always listed. */
  constructor(readonly blocks: CatalogueBlocks, private readonly names: NameIndex, private readonly always: readonly string[]) {}

  /** A light entry for the list, by its number in the catalogue. */
  protected abstract entry(i: number): CatalogueEntry;
  /** An object as a place to visit, with frames of its own. */
  abstract place(key: number | string): Place;

  /** The light entry of an object, by its key. */
  listing(key: number | string): CatalogueEntry { return this.entry(this.blocks.indexOf(key)); }

  get featured(): readonly CatalogueEntry[] { return (this.listed ??= this.always.map((name) => this.byName(name)).filter((one) => !!one)); }

  /** The object of just this name or number, if any. */
  byName(name: string): CatalogueEntry | undefined {
    const [best] = this.names.find(plain(name), 1);
    return best?.score === 0 ? this.entry(best.index) : undefined;
  }

  find(query: string, most: number) {
    return this.names.find(query, most).map(({ index, score }) => ({ entry: this.entry(index), score }));
  }
}
