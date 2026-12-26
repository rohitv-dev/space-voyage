import { dot, length, type Vec3 } from '../space/vec3';
import { RULES, WORLD_SEED } from '../world/space';
import type { CatalogueKey } from '../world/types';

/** Where the player is, as it is saved: beside the nearest place, so that it stays exact deep inside a small frame. */
export interface Spot {
  readonly near: string;
  /** Metres from that place to the camera. */
  readonly offset: Vec3;
  readonly forward: Vec3;
  readonly up: Vec3;
  /** Vertical, degrees. */
  readonly fov: number;
  /** Of the world's clock, so that the planets and their daylight are as they were. */
  readonly time: number;
  /** The planet or moon that was taking the camera along, if any. */
  readonly held?: string;
  /** If that place is imagined: what it was made from, so that it can be visited again without a search. */
  readonly imagined?: {
    readonly kind: 'star' | 'galaxy';
    /** Level, then x, y, z. */
    readonly cell: readonly [number, number, number, number];
    readonly index: number;
    readonly values: readonly number[];
  };
  /** If that place is from a catalogue: its key there. */
  readonly real?: CatalogueKey;
  /** If that place is an imagined star of another galaxy than the Milky Way: what that was made from. */
  readonly galaxy?: Pick<Spot, 'imagined' | 'real'>;
  /** If that place is a lone black hole: its cell (imaginedHoles.ts), with galaxy or home for whose space that is of. */
  readonly lone?: readonly [number, number, number];
  /** If that place is an imagined nebula: its cell (imaginedNebulae.ts). */
  readonly nebula?: readonly [number, number, number];
  /** If that place is an imagined star of a home that is always there, other than the Milky Way: its key. */
  readonly home?: string;
}

/** Goes up whenever the saved form changes, and then old ones are left alone. */
const VERSION = 5;
/** Metres: nothing in the game is further from anything. */
const FURTHEST = 1e27;

export const writeSpot = (spot: Spot): string => JSON.stringify({ version: VERSION, seed: WORLD_SEED, rules: RULES, ...spot });

const numbers = (value: unknown, count: number): value is number[] =>
  Array.isArray(value) && value.length === count && value.every((n) => Number.isFinite(n));
const unit = (value: unknown): value is [number, number, number] => numbers(value, 3) && Math.abs(length(value as unknown as Vec3) - 1) < 1e-6;
const whole = (n: number) => Number.isInteger(n) && Math.abs(n) < 1e9;
const share = (n: number) => n >= 0 && n <= 1;

/** The numbers must be ones that a cell could hold, as a shape is made from them. */
function madeFrom(value: unknown): Spot['imagined'] | false {
  if (typeof value !== 'object' || !value) return false;
  const { kind, cell, index, values } = value as Record<string, unknown>;
  if ((kind !== 'star' && kind !== 'galaxy') || !numbers(cell, 4) || !cell.every(whole) || cell[0] < 0) return false;
  if (!Number.isInteger(index) || (index as number) < 0 || !numbers(values, 8)) return false;
  const [x, y, z, brightness, four, five, , own] = values;
  if (![x, y, z].every(share) || !(brightness > 0)) return false;
  // A galaxy: radius in megaparsecs, height of its axis, turn, its own number. A star: heat, its own number.
  if (kind === 'galaxy' ? !(four > 0 && four < 1 && Math.abs(five) <= 1 && share(own)) : !(share(four) && share(five))) return false;
  return { kind, cell: cell as [number, number, number, number], index: index as number, values };
}

function fromCatalogue(value: unknown): CatalogueKey | false {
  if (typeof value !== 'object' || !value) return false;
  const { kind, key } = value as Record<string, unknown>;
  if (kind === 'star' ? !(Number.isInteger(key) && (key as number) >= 0) : !(kind === 'galaxy' && typeof key === 'string')) return false;
  return { kind: kind as CatalogueKey['kind'], key: key as number | string };
}

/** The galaxy of a star: imagined or real, and only one of the two. */
function ofGalaxy(value: unknown): Spot['galaxy'] | false {
  if (typeof value !== 'object' || !value) return false;
  const { imagined, real } = value as Record<string, unknown>;
  if ((imagined === undefined) === (real === undefined)) return false;
  const made = imagined !== undefined && madeFrom(imagined), key = real !== undefined && fromCatalogue(real);
  if (made && made.kind === 'galaxy') return { imagined: made };
  return key && key.kind === 'galaxy' ? { real: key } : false;
}

/** Reads what writeSpot wrote. undefined if anything is wrong with it. */
export function readSpot(text: string): Spot | undefined {
  let saved: Record<string, unknown>;
  try { saved = JSON.parse(text) as Record<string, unknown>; } catch { return undefined; }
  if (typeof saved !== 'object' || !saved) return undefined;
  const { version, seed, rules, near, offset, forward, up, fov, time, held, imagined, real, galaxy, home, lone, nebula } = saved;
  if (version !== VERSION || seed !== WORLD_SEED || rules !== RULES || typeof near !== 'string') return undefined;
  if (!numbers(offset, 3) || !(length(offset as unknown as Vec3) < FURTHEST)) return undefined;
  if (!unit(forward) || !unit(up) || Math.abs(dot(forward, up)) > 1e-6) return undefined;
  if (typeof fov !== 'number' || !(fov >= 1 && fov <= 170)) return undefined;
  if (typeof time !== 'number' || !(time >= 0 && time < 1e9)) return undefined;
  const spot = { near, offset: offset as unknown as Vec3, forward, up, fov, time, ...(typeof held === 'string' && { held }) };
  if (nebula !== undefined) {
    const alone = [imagined, real, galaxy, home, lone].every((one) => one === undefined);
    return alone && numbers(nebula, 3) && nebula.every(whole) ? { ...spot, nebula: nebula as [number, number, number] } : undefined;
  }
  if (lone !== undefined) {
    if (!numbers(lone, 3) || !lone.every(whole) || imagined !== undefined || real !== undefined) return undefined;
    const cell = lone as [number, number, number];
    if (galaxy === undefined) {
      if (home === undefined) return { ...spot, lone: cell };
      return typeof home === 'string' && home ? { ...spot, lone: cell, home } : undefined;
    }
    const from = home === undefined && ofGalaxy(galaxy);
    return from ? { ...spot, lone: cell, galaxy: from } : undefined;
  }
  if (galaxy !== undefined || home !== undefined) {
    const star = real === undefined && madeFrom(imagined);
    if (!star || star.kind !== 'star') return undefined;
    if (galaxy === undefined) return typeof home === 'string' && home ? { ...spot, imagined: star, home } : undefined;
    const from = home === undefined && ofGalaxy(galaxy);
    return from ? { ...spot, imagined: star, galaxy: from } : undefined;
  }
  if (real !== undefined) {
    const key = imagined === undefined && fromCatalogue(real);
    return key ? { ...spot, real: key } : undefined;
  }
  if (imagined === undefined) return spot;
  const made = madeFrom(imagined);
  return made ? { ...spot, imagined: made } : undefined;
}

const KEY = 'space-voyage-spot';

/** Keeps the spot for this tab only, so that a new one starts above Earth. Storage can be blocked: then nothing is kept. */
export function spotStore(storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
  const forget = () => { try { storage().removeItem(KEY); } catch { /* nothing was kept */ } };
  return {
    forget,
    /** Whatever cannot be read is forgotten. */
    load(): Spot | undefined {
      let text: string | null = null;
      try { text = storage().getItem(KEY); } catch { return undefined; }
      const spot = text === null ? undefined : readSpot(text);
      if (text !== null && !spot) forget();
      return spot;
    },
    save(spot: Spot): void {
      try { storage().setItem(KEY, writeSpot(spot)); } catch { /* it just is not remembered */ }
    },
  };
}
