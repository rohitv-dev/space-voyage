import type { Vec3 } from '../space/vec3';

/** Numbers per object: place in its cell (0..1, three numbers), brightness, then four that depend on the kind. */
export const STRIDE = 8;
/** Numbers per cell: its corner measured from the camera, its size, how strongly it shows, then three spare. */
export const CELL_STRIDE = 8;
/** Cells kept to each side of the camera's own, on every level. */
export const REACH = 2;
const ACROSS = 2 * REACH + 1;
export const PER_LEVEL = ACROSS ** 3;

/**
 * Fills space with objects, one cell at a time. The contents depend only on the cell, so a place is always the
 * same when you return. Each level has larger cells with fewer, brighter objects, seen from further away.
 */
export interface CellSource {
  /** Cell sizes, smallest first, in units of the frame that holds the cells. */
  readonly sizes: readonly number[];
  /** Most objects in one cell. */
  readonly capacity: number;
  /** Writes the objects of a cell. into starts out empty: brightness 0 means nothing there. */
  fill(cell: Cell, into: Float32Array): void;
}
export interface Cell { readonly level: number; readonly x: number; readonly y: number; readonly z: number }

/** Makes the contents of several cells, one after the other in a single array. */
export type MakeCells = (cells: readonly Cell[]) => Promise<Float32Array>;

/** Makes cells right here. The game uses a worker instead. */
export function fillCells(source: CellSource, cells: readonly Cell[]): Float32Array<ArrayBuffer> {
  const each = source.capacity * STRIDE;
  const result = new Float32Array(cells.length * each);
  cells.forEach((cell, i) => source.fill(cell, result.subarray(i * each, (i + 1) * each)));
  return result;
}

const BATCH = 16; // cells per request
const REQUESTS = 2; // under way at once
const APPEAR = 0.6; // seconds for a new cell to fade in
/** Crossing more cells than this per second, a level fades out: nobody could follow its objects. */
const TOO_FAST = 5;

interface Slot { readonly level: number; x: number; y: number; z: number; state: 'empty' | 'wanted' | 'making' | 'full'; age: number }

/** An object found near the camera or in some direction. */
export interface Found { readonly offset: Vec3; readonly distance: number; readonly values: Float32Array; readonly cell: Cell; readonly index: number }

/**
 * Keeps the cells around the camera filled as it travels. Every level is a cube of cells centred on the camera. A cell
 * always goes to the same slot of the cube, wrapping round, so moving on replaces only the cells left behind.
 */
export class CellStream {
  readonly count: number;
  /** All objects, slot after slot. */
  readonly data: Float32Array<ArrayBuffer>;
  /** All cells, as the shaders need them. Changes every frame. */
  readonly cells: Float32Array<ArrayBuffer>;
  /** Slots whose objects changed since the renderer last looked. The renderer empties it. */
  readonly changed: number[] = [];
  private readonly slots: Slot[] = [];
  private readonly corner: Vec3[];
  private readonly strength: number[];
  private under = 0;
  /** Counts updates, so that a settle still waiting can tell that it was overtaken. */
  private updates = 0;

  constructor(readonly sizes: readonly number[], readonly capacity: number, private readonly make: MakeCells) {
    this.count = sizes.length * PER_LEVEL;
    this.data = new Float32Array(this.count * capacity * STRIDE);
    this.cells = new Float32Array(this.count * CELL_STRIDE);
    for (let level = 0; level < sizes.length; level++) for (let i = 0; i < PER_LEVEL; i++) {
      this.slots.push({ level, x: NaN, y: NaN, z: NaN, state: 'empty', age: 0 });
    }
    this.corner = sizes.map(() => [NaN, NaN, NaN]);
    this.strength = sizes.map(() => 0);
  }

  /** at: the camera in frame units. speed: units per second. seconds: since the last frame, or negative after a jump. */
  update(at: Vec3, speed: number, seconds: number): void {
    this.updates++;
    this.sizes.forEach((size, level) => {
      const goal = Math.min(1, Math.max(0, 2 - (2 * speed) / size / TOO_FAST));
      const before = this.strength[level];
      this.strength[level] = seconds < 0 ? goal : before + Math.max(-seconds * 4, Math.min(seconds * 2, goal - before));
      if (goal > 0) this.follow(level, size, at);
    });
    this.slots.forEach((slot, i) => {
      if (slot.state === 'full') slot.age = seconds < 0 ? APPEAR : Math.min(APPEAR, slot.age + seconds);
      const size = this.sizes[slot.level], t = slot.age / APPEAR;
      const shows = slot.state === 'full' ? this.strength[slot.level] * t * t * (3 - 2 * t) : 0;
      const o = i * CELL_STRIDE;
      this.cells[o + 4] = shows;
      if (!shows) return;
      // Subtracted in 64 bits. Only the small result is rounded, so nothing jitters.
      this.cells[o] = slot.x * size - at[0];
      this.cells[o + 1] = slot.y * size - at[1];
      this.cells[o + 2] = slot.z * size - at[2];
      this.cells[o + 3] = size;
    });
    this.request();
  }

  /** Waits until every cell asked for is there. */
  async full(): Promise<void> {
    while (this.slots.some(({ state }) => state === 'wanted' || state === 'making')) await new Promise((next) => setTimeout(next, 2));
  }

  /**
   * Fills everything around a position, and shows it at once. For starting up and for jumps. Once anything else has
   * updated the stream meanwhile, it does nothing more: that position is old.
   */
  async settle(at: Vec3): Promise<void> {
    this.update(at, 0, -1);
    const mine = this.updates;
    await this.full();
    if (this.updates === mine) this.update(at, 0, -1);
  }

  /** The number of an object among all of them, as the shaders count, or -1 unless its cell is in its slot and full. */
  objectAt({ level, x, y, z }: Cell, index: number): number {
    const at = slotOf(level, x, y, z), slot = this.slots[at];
    return slot.state === 'full' && slot.x === x && slot.y === y && slot.z === z ? at * this.capacity + index : -1;
  }

  /** Points the slots of a level at the cells now around the camera. */
  private follow(level: number, size: number, at: Vec3): void {
    const x0 = Math.floor(at[0] / size), y0 = Math.floor(at[1] / size), z0 = Math.floor(at[2] / size);
    const [x1, y1, z1] = this.corner[level];
    if (x0 === x1 && y0 === y1 && z0 === z1) return;
    this.corner[level] = [x0, y0, z0];
    for (let z = z0 - REACH; z <= z0 + REACH; z++) for (let y = y0 - REACH; y <= y0 + REACH; y++) for (let x = x0 - REACH; x <= x0 + REACH; x++) {
      const slot = this.slots[slotOf(level, x, y, z)];
      if (slot.x === x && slot.y === y && slot.z === z) continue;
      slot.x = x; slot.y = y; slot.z = z; slot.age = 0; slot.state = 'wanted';
    }
  }

  private request(): void {
    while (this.under < REQUESTS) {
      // Large cells first: their objects are the ones seen from far away.
      const picked: number[] = [];
      for (let i = this.slots.length - 1; i >= 0 && picked.length < BATCH; i--) if (this.slots[i].state === 'wanted') picked.push(i);
      if (!picked.length) return;
      const cells = picked.map((i) => { const { level, x, y, z } = this.slots[i]; this.slots[i].state = 'making'; return { level, x, y, z }; });
      this.under++;
      void this.make(cells).then((made) => {
        const each = this.capacity * STRIDE;
        cells.forEach((cell, n) => {
          const slot = this.slots[picked[n]];
          // The camera may have moved on meanwhile.
          if (slot.state !== 'making' || slot.x !== cell.x || slot.y !== cell.y || slot.z !== cell.z) return;
          this.data.set(made.subarray(n * each, (n + 1) * each), picked[n] * each);
          slot.state = 'full';
          this.changed.push(picked[n]);
        });
      }).finally(() => { this.under--; this.request(); });
    }
  }

  /**
   * The object with the lowest score, among those that show. score gets the way from the camera, its length and the
   * object's numbers, and returns Infinity to pass one over. near: look only in the camera's own cells and those beside them.
   */
  find(at: Vec3, near: boolean, score: (x: number, y: number, z: number, distance: number, data: Float32Array, start: number) => number): Found | undefined {
    let best = Infinity, found = -1, slotFound = -1;
    this.slots.forEach((slot, i) => {
      if (slot.state !== 'full' || !this.cells[i * CELL_STRIDE + 4]) return;
      const size = this.sizes[slot.level];
      if (near && Math.max(Math.abs(slot.x - Math.floor(at[0] / size)), Math.abs(slot.y - Math.floor(at[1] / size)), Math.abs(slot.z - Math.floor(at[2] / size))) > 1) return;
      const cx = slot.x * size - at[0], cy = slot.y * size - at[1], cz = slot.z * size - at[2];
      for (let n = 0; n < this.capacity; n++) {
        const start = (i * this.capacity + n) * STRIDE;
        if (!this.data[start + 3]) break; // objects come first, then empty room
        const x = cx + this.data[start] * size, y = cy + this.data[start + 1] * size, z = cz + this.data[start + 2] * size;
        const value = score(x, y, z, Math.sqrt(x * x + y * y + z * z), this.data, start);
        if (value < best) { best = value; found = start; slotFound = i; }
      }
    });
    if (found < 0) return undefined;
    const { level, x, y, z } = this.slots[slotFound], size = this.sizes[level], d = this.data;
    const offset: Vec3 = [(x + d[found]) * size - at[0], (y + d[found + 1]) * size - at[1], (z + d[found + 2]) * size - at[2]];
    return {
      offset, distance: Math.hypot(...offset), values: d.slice(found, found + STRIDE),
      cell: { level, x, y, z }, index: (found / STRIDE) % this.capacity,
    };
  }
}

const wrap = (n: number) => ((n % ACROSS) + ACROSS) % ACROSS;
const slotOf = (level: number, x: number, y: number, z: number) => level * PER_LEVEL + (wrap(z) * ACROSS + wrap(y)) * ACROSS + wrap(x);
