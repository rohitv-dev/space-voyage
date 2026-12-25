import { join, LATEST, readJournal, writeJournal } from './entries';
import type { Store } from './store';
import type { Entry, Page } from './types';

/** The pages filled so far: held here, and kept in a store as far as that works. */
export class Journal {
  private readonly filled = new Map<string, Entry>();
  /** Entries by page that the store has not taken yet. */
  private readonly pending = new Map<string, Entry>();
  /** The loads and keeps, one after another, so that each keep takes along what the one before could not. */
  private keeping: Promise<void> = Promise.resolve();
  private everLoaded = false;
  private loadFailed = false;
  private keepFailed = false;

  constructor(private readonly store: Store, readonly pages: readonly Page[]) {}

  /** By page id. */
  get entries(): ReadonlyMap<string, Entry> { return this.filled; }

  /** False while something may be lost with the tab. A keep still under way does not count. */
  get saved(): boolean { return !this.loadFailed && !this.keepFailed; }

  load(): Promise<void> {
    return (this.keeping = this.keeping.then(() => this.read()));
  }

  /** Loads again, for what another tab filled or a failed load missed, and keeps what still waits. */
  sync(): Promise<void> {
    void this.load();
    return this.keep();
  }

  /** Fills a page, unless it is filled already: then false. */
  find(page: string, spot: string, now = Date.now()): boolean {
    if (this.filled.has(page)) return false;
    this.add({ page, found: now, spot });
    void this.keep();
    return true;
  }

  /**
   * Sets the picture of a filled page, with the view it shows. taken is when the player took it: it then replaces
   * any other. Without it, the game took it by itself, and it only fills a page that has none.
   */
  illustrate(page: string, spot: string, image: string, taken?: number): void {
    const entry = this.filled.get(page);
    if (!entry || (taken === undefined && entry.picture)) return;
    // The player's must win the join, even if the clock went back, and still be one that can be read.
    const when = taken === undefined ? 0 : Math.min(Math.max(taken, (entry.picture?.taken ?? 0) + 1), LATEST);
    this.add({ ...entry, spot, picture: { image, taken: when } });
    void this.keep();
  }

  /** Takes in a saved file. undefined if it is refused, or else how many pages it filled. */
  async take(text: string): Promise<number | undefined> {
    const read = readJournal(text);
    if (!read) return undefined;
    let filled = 0;
    for (const entry of read) {
      const before = this.filled.get(entry.page);
      const joined = join(before, entry);
      if (joined === before) continue;
      // A page of a newer game is kept, but is none that shows here.
      if (!before && this.pages.some((page) => page.id === entry.page)) filled++;
      this.add(joined);
    }
    await this.keep();
    return filled;
  }

  /** To save to a file. */
  text(): string { return writeJournal([...this.filled.values()]); }

  private add(entry: Entry): void {
    this.filled.set(entry.page, entry);
    this.pending.set(entry.page, entry);
  }

  private async read(): Promise<void> {
    try {
      // Something may have been found while it loaded.
      for (const entry of await this.store.load()) this.filled.set(entry.page, join(entry, this.filled.get(entry.page) ?? entry));
      this.everLoaded = true;
      this.loadFailed = false;
    } catch { this.loadFailed = true; }
  }

  private keep(): Promise<void> {
    return (this.keeping = this.keeping.then(async () => {
      const entries = [...this.pending.values()];
      if (!entries.length) return;
      try {
        await this.store.keep(entries);
        // An earlier visit may have been taken in meanwhile: that one still waits.
        for (const entry of entries) if (this.pending.get(entry.page) === entry) this.pending.delete(entry.page);
        this.keepFailed = false;
        // The store works after all: fetch the pages that never came.
        if (!this.everLoaded) await this.read();
      } catch {
        this.keepFailed = true;
        await this.keepBare(entries);
      }
    }));
  }

  /** Pages are not lost for a picture's sake, as when storage is full. They all still wait. */
  private async keepBare(entries: readonly Entry[]): Promise<void> {
    if (!entries.some((entry) => entry.picture)) return;
    try {
      await this.store.keep(entries.map(({ page, found, spot }) => ({ page, found, spot })));
    } catch { /* told already, by saved */ }
  }
}
