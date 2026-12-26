/** The bookmarked places: what is kept of each, and keeping them in the browser. */
import type { Voyage } from '../game/Voyage';
import { readSpot, writeSpot, type Spot } from '../game/spot';
import { displacement, move, type Position } from '../space/frames';
import { length, type Vec3 } from '../space/vec3';
import { sun } from '../world/handcrafted';
import type { Place } from '../world/types';

/** How many are kept and marked at once. */
export const MOST = 8;
const KEY = 'space-voyage-bookmarks';

export interface Bookmark {
  /** Its name (near), and what it is made from, as a saved spot has it. */
  readonly spot: Spot;
  /** Metres from the Sun, to mark it while it is not a place. */
  readonly from: Vec3;
  /** As the place has them. */
  readonly radius: number;
  readonly closest: number;
}

export type Made = ReturnType<Voyage['madeFrom']>;

/** The same place always has an equal key. */
export function keyOf(name: string, { real, imagined, galaxy, home, lone, nebula }: Made): string {
  const cells = (made: Spot['imagined']) => made && [made.kind, made.cell, made.index];
  return JSON.stringify([name, real?.kind, real?.key, cells(imagined), galaxy?.real?.key, cells(galaxy?.imagined), home, lone, nebula]);
}
export const bookmarkKey = ({ spot }: Bookmark): string => keyOf(spot.near, spot);

export const bookmarkOf = (voyage: Voyage, place: Place): Bookmark => ({
  // Only the name and what it is made from count: the rest makes a whole spot, so that readSpot can check it.
  spot: { near: place.name, offset: [0, 0, 0], forward: [0, 0, -1], up: [0, 1, 0], fov: 50, time: 0, ...voyage.madeFrom(place) },
  from: displacement(sun.position, place.position),
  radius: place.radius,
  closest: place.closest,
});

export const positionOf = ({ from }: Bookmark): Position => move(sun.position, from);

/** Reads one. undefined if anything is wrong with it, or if it is imagined by other rules than today's. */
function readBookmark(value: unknown): Bookmark | undefined {
  if (typeof value !== 'object' || !value) return undefined;
  const { spot, from, radius, closest } = value as Record<string, unknown>;
  if (typeof spot !== 'object' || !spot) return undefined;
  if (!Array.isArray(from) || from.length !== 3 || !from.every(Number.isFinite) || !(length(from as unknown as Vec3) < 1e27)) return undefined;
  if (typeof radius !== 'number' || !(radius >= 0 && radius < 1e27) || typeof closest !== 'number' || !(closest >= 0)) return undefined;
  const made = spot as Partial<Spot>;
  let saved = spot;
  // A real place is the same whatever the rules for imagined ones: it is read as if written now.
  if (!made.imagined && !made.galaxy && !made.home && !made.lone && !made.nebula) {
    const now = JSON.parse(writeSpot({} as Spot)) as object;
    saved = { ...spot, ...now };
  }
  const read = readSpot(JSON.stringify(saved));
  return read && { spot: read, from: from as unknown as Vec3, radius, closest };
}

type Storing = Pick<Storage, 'getItem' | 'setItem'>;

export class Bookmarks {
  private items: readonly Bookmark[] = [];
  /** Whether the browser took the last change. */
  kept = true;

  /** Storage can be blocked or full: then they last as long as the page does. */
  constructor(private readonly storage: () => Storing) { this.load(); }

  get list(): readonly Bookmark[] { return this.items; }
  has(key: string): boolean { return this.items.some((one) => bookmarkKey(one) === key); }

  /** Reads what is stored, as another tab may have changed it. Not over changes that could not be stored. */
  load(): void {
    if (!this.kept) return;
    let text: string | null;
    try { text = this.storage().getItem(KEY); } catch { return; }
    let saved: unknown;
    try { saved = text === null ? [] : JSON.parse(text); } catch { saved = []; }
    const list: Bookmark[] = [];
    for (const value of Array.isArray(saved) ? saved : []) {
      const one = readBookmark(value);
      if (one && list.length < MOST && !list.some((other) => bookmarkKey(other) === bookmarkKey(one))) list.push(one);
    }
    this.items = list;
  }

  /** False if there is no room. */
  add(bookmark: Bookmark): boolean {
    this.load();
    if (this.has(bookmarkKey(bookmark))) return true;
    if (this.items.length >= MOST) return false;
    this.keep([...this.items, bookmark]);
    return true;
  }

  remove(key: string): void {
    this.load();
    this.keep(this.items.filter((one) => bookmarkKey(one) !== key));
  }

  private keep(list: readonly Bookmark[]): void {
    this.items = list;
    const text = JSON.stringify(list.map(({ spot, ...rest }) => ({ spot: JSON.parse(writeSpot(spot)) as unknown, ...rest })));
    try {
      this.storage().setItem(KEY, text);
      this.kept = true;
    } catch {
      this.kept = false;
    }
  }
}
