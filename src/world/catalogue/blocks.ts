import type { Vec3 } from '../../space/vec3';
import { FADE_OUT } from '../brightness';
import { CELL_STRIDE, fadeFrom, ObjectStream, strengthOf, STRIDE, type Found, type Identity } from '../cells';

/** Most objects in one block. */
export const BLOCK = 256;
/** A block is cut until it is this many reaches across at most, so that places in it stay exact in 32 bits. */
export const TIGHT = 16;

/** What blocks are made from: stars or galaxies. */
export interface Objects {
  readonly count: number;
  /** x, y, z of each, in frame units from origin. */
  readonly at: Float32Array;
  /** Where at is measured from, in the frame, in 64 bits. */
  readonly origin: Vec3;
  /** Brightness of each, as in the cells. Positive. */
  readonly brightness: Float32Array;
  /** Lasting names. */
  readonly keys: ArrayLike<number | string>;
  /** Writes the four numbers of its kind for an object. */
  kind(index: number, into: Float32Array, start: number): void;
}

interface Block { readonly from: number; readonly to: number; readonly level: number }

/** Moves the objects of order[from..to) so that none before nth is further along the axis than any after. */
function select(order: Uint32Array, at: Float32Array, axis: number, from: number, to: number, nth: number): void {
  let low = from, high = to - 1;
  const value = (i: number) => at[3 * order[i] + axis];
  while (low < high) {
    const a = value(low), b = value((low + high) >> 1), c = value(high);
    const pivot = Math.max(Math.min(a, b), Math.min(Math.max(a, b), c)); // the middle one of three
    let i = low, j = high;
    while (i <= j) {
      while (value(i) < pivot) i++;
      while (value(j) > pivot) j--;
      if (i <= j) { const t = order[i]; order[i++] = order[j]; order[j--] = t; }
    }
    if (nth <= j) high = j;
    else if (nth >= i) low = i;
    else return;
  }
}

/** Sorts the objects by level of brightness, then halves the space of each level until every block is small. */
function cut({ count, at, brightness }: Objects, reaches: readonly number[], tight: number) {
  const levels = new Uint8Array(count), starts = new Array<number>(reaches.length + 1).fill(0);
  for (let i = 0; i < count; i++) {
    let level = 0;
    while (level < reaches.length - 1 && brightness[i] >= 4 * reaches[level] ** 2) level++;
    levels[i] = level;
    starts[level + 1]++;
  }
  for (let level = 0; level < reaches.length; level++) starts[level + 1] += starts[level];
  const order = new Uint32Array(count), next = [...starts];
  for (let i = 0; i < count; i++) order[next[levels[i]]++] = i;

  const blocks: Block[] = [];
  const split = (from: number, to: number, level: number) => {
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    for (let i = from; i < to; i++) for (let k = 0; k < 3; k++) {
      const v = at[3 * order[i] + k];
      if (v < low[k]) low[k] = v;
      if (v > high[k]) high[k] = v;
    }
    const sides = high.map((v, k) => v - low[k]), extent = Math.max(...sides), n = to - from;
    if (n <= BLOCK && extent <= tight * reaches[level]) { blocks.push({ from, to, level }); return; }
    // Halves, the first one filled up, so that few blocks have room to spare.
    const middle = from + (n > BLOCK ? Math.ceil(n / (2 * BLOCK)) * BLOCK : n >> 1);
    select(order, at, sides.indexOf(extent), from, to, middle);
    split(from, middle, level);
    split(middle, to, level);
  };
  for (let level = 0; level < reaches.length; level++) if (starts[level + 1] > starts[level]) split(starts[level], starts[level + 1], level);
  return { order, blocks };
}

/**
 * A catalogue in blocks, cut once: each holds objects of one level of brightness that are close together. They are
 * drawn and searched as cells are, and seen as far as imagined objects of the same brightness.
 */
export class CatalogueBlocks extends ObjectStream {
  private readonly sorted: Uint32Array;
  private readonly blocks: readonly Block[];
  private readonly strength: number[];
  private readonly from: number[];
  /** The number of each object, by its key. */
  private readonly numbers = new Map<number | string, number>();
  /** Whether any block shows. */
  showing = false;

  /** reaches: how far each level is seen, each twice the one before. tight: see TIGHT. */
  constructor(private readonly objects: Objects, private readonly reaches: readonly number[], tight = TIGHT) {
    const { order, blocks } = cut(objects, reaches, tight);
    super(blocks.length, BLOCK);
    this.sorted = order;
    this.blocks = blocks;
    this.strength = reaches.map(() => 0);
    this.from = reaches.map(() => FADE_OUT[0]);
    const { at, origin, brightness, keys } = objects;
    blocks.forEach(({ from, to }, b) => {
      const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
      for (let i = from; i < to; i++) for (let k = 0; k < 3; k++) {
        const v = at[3 * order[i] + k];
        if (v < low[k]) low[k] = v;
        if (v > high[k]) high[k] = v;
      }
      const width = Math.max(high[0] - low[0], high[1] - low[1], high[2] - low[2]) || 1;
      this.widths[b] = width;
      for (let k = 0; k < 3; k++) {
        this.corners[3 * b + k] = origin[k] + low[k];
        this.spans[3 * b + k] = high[k] - low[k];
      }
      for (let i = from; i < to; i++) {
        const object = order[i], number = b * BLOCK + i - from, start = number * STRIDE;
        for (let k = 0; k < 3; k++) this.data[start + k] = (at[3 * object + k] - low[k]) / width;
        this.data[start + 3] = brightness[object];
        objects.kind(object, this.data, start + 4);
        this.numbers.set(keys[object], number);
      }
    });
  }

  /** As a level of cells does: the faster the camera, the fewer of the small reaches show. */
  update(at: Vec3, speed: number, seconds: number): void {
    this.reaches.forEach((reach, level) => {
      this.strength[level] = strengthOf(this.strength[level], reach, speed, seconds);
      this.from[level] = fadeFrom(this.from[level], reach, speed, seconds);
    });
    this.showing = false;
    for (let b = 0; b < this.count; b++) {
      const { level } = this.blocks[b], reach = this.reaches[level], o = b * CELL_STRIDE;
      let square = 0;
      for (let k = 0; k < 3; k++) {
        // Subtracted in 64 bits. Only the small result is rounded, so nothing jitters.
        const corner = this.corners[3 * b + k] - at[k], gap = Math.max(corner, -(corner + this.spans[3 * b + k]), 0);
        this.cells[o + k] = corner;
        square += gap * gap;
      }
      const shows = square < (FADE_OUT[1] * reach) ** 2 ? this.strength[level] : 0; // all of it has faded out further away
      this.cells[o + 3] = this.widths[b];
      this.cells[o + 4] = shows;
      this.cells[o + 5] = reach;
      this.cells[o + 6] = this.from[level];
      if (shows) this.showing = true;
    }
  }

  objectAt(id: Identity): number {
    return id.from === 'catalogue' ? this.numbers.get(id.key) ?? -1 : -1;
  }

  /** Which of the catalogue has this key, or -1. */
  indexOf(key: number | string): number {
    const number = this.numbers.get(key);
    return number === undefined ? -1 : this.sorted[this.blocks[Math.floor(number / BLOCK)].from + (number % BLOCK)];
  }

  /** An object by its key, wherever the camera is. */
  found(key: number | string): Found | undefined {
    const number = this.numbers.get(key);
    if (number === undefined) return undefined;
    const values = this.data.slice(number * STRIDE, (number + 1) * STRIDE);
    return { offset: [0, 0, 0], distance: 0, values, ...this.identify(Math.floor(number / BLOCK), number % BLOCK) };
  }

  protected searched(b: number, at: Vec3, near: boolean): number {
    const o = b * CELL_STRIDE;
    if (!this.cells[o + 4]) return 0;
    const reach = this.cells[o + 5];
    if (near) for (let k = 0; k < 3; k++) {
      const corner = this.corners[3 * b + k] - at[k];
      if (Math.max(corner, -(corner + this.spans[3 * b + k])) > reach) return 0;
    }
    return FADE_OUT[1] * reach;
  }

  protected identify(b: number, index: number) {
    const { from, level } = this.blocks[b], object = this.sorted[from + index], { at, origin, keys } = this.objects;
    const where: Vec3 = [origin[0] + at[3 * object], origin[1] + at[3 * object + 1], origin[2] + at[3 * object + 2]];
    return { id: { from: 'catalogue' as const, key: keys[object] }, reach: this.reaches[level], at: where };
  }
}
