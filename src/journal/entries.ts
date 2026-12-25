import type { Entry, Page } from './types';

/** The journal's own, apart from the spot's, the seed and the rules: a spot is kept as it is, understood or not. */
const VERSION = 1;
/** Far more than there will ever be pages. */
const MOST = 10000;
/** The last millisecond a Date can hold. */
export const LATEST = 8.64e15;
/** The most characters a picture may have. */
export const LONGEST_PICTURE = 400000;
/** Base64 only, so that nothing but a WebP or JPEG picture can ever be shown. */
const PICTURE = /^data:image\/(?:webp;base64,UklGR|jpeg;base64,\/9j\/)[A-Za-z0-9+/]*={0,2}$/;

// The clock is not judged: a wrong one must not make the journal refuse its own entries.
const isTime = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= LATEST;

function readPicture(value: unknown): Entry['picture'] {
  if (typeof value !== 'object' || !value) return undefined;
  const { image, taken } = value as Record<string, unknown>;
  if (typeof image !== 'string' || image.length > LONGEST_PICTURE || !PICTURE.test(image) || !isTime(taken)) return undefined;
  return { image, taken };
}

/** Reads one saved entry, with its known fields only. undefined if anything is wrong with it. */
export function readEntry(value: unknown): Entry | undefined {
  if (typeof value !== 'object' || !value) return undefined;
  const { page, found, spot, picture } = value as Record<string, unknown>;
  if (typeof page !== 'string' || !page || page.length > 100) return undefined;
  if (!isTime(found)) return undefined;
  if (typeof spot !== 'string' || spot.length > 4000) return undefined;
  if (picture === undefined) return { page, found, spot };
  const read = readPicture(picture);
  return read && { page, found, spot, picture: read };
}

/**
 * Two entries of a page as one: the day of the first visit, and the later picture with its view. Without pictures,
 * the view of the first visit. A tie keeps before, which is returned itself if nothing changes.
 */
export function join(before: Entry | undefined, after: Entry): Entry {
  if (!before) return after;
  const newer = after.picture && !(before.picture && before.picture.taken >= after.picture.taken);
  const view = newer || (!before.picture && after.found < before.found) ? after : before;
  const found = Math.min(before.found, after.found);
  return view.found === found ? view : { ...view, found };
}

/** The pages that are filled, the newest first. Those of one time keep their order. */
export function newestFirst(pages: readonly Page[], entries: ReadonlyMap<string, Entry>): Page[] {
  const found = (page: Page) => entries.get(page.id)!.found;
  return pages.filter((page) => entries.has(page.id)).sort((a, b) => found(b) - found(a));
}

export const writeJournal = (entries: readonly Entry[]): string => JSON.stringify({ journal: VERSION, entries });

/** Reads what writeJournal wrote. undefined if anything is wrong with it: half a journal is not taken. */
export function readJournal(text: string): Entry[] | undefined {
  let saved: unknown;
  try { saved = JSON.parse(text); } catch { return undefined; }
  if (typeof saved !== 'object' || !saved) return undefined;
  const { journal, entries } = saved as Record<string, unknown>;
  if (journal !== VERSION || !Array.isArray(entries) || entries.length > MOST) return undefined;
  const pages = new Map<string, Entry>();
  for (const value of entries) {
    const entry = readEntry(value);
    if (!entry) return undefined;
    pages.set(entry.page, join(pages.get(entry.page), entry));
  }
  return [...pages.values()];
}
