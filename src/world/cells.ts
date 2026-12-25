import type { Vec3 } from '../space/vec3';
import { FADE_OUT, FADE_PACE, FAST_FADE } from './brightness';
import { TRIES } from './worker';

/** Numbers per object: place in its cell (0..1, three numbers), brightness, then four that depend on the kind. */
export const STRIDE = 8;
/**
 * Numbers per cell: its corner measured from the camera, what the places of its objects are shares of, how strongly it
 * shows, how far its objects are seen, where their fade out begins (as a multiple of that; it ends at 2), then one spare.
 */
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
/** Braking, a level is filled from this many cells a second on, so that it is there by the time it shows. */
const AHEAD = 2 * TOO_FAST;
/** The share of the speed lost in a second from which the camera counts as braking. */
const BRAKING = 0.2;
/** A level comes back this much more slowly than it goes, over 1.5 seconds. */
const RETURN = 3;
/** How fast the start of the distance fade moves, in reaches a second: out for speed, and more gently back. */
const WIDEN = 1, NARROW = 1 / 3;

interface Slot { readonly level: number; x: number; y: number; z: number; state: 'empty' | 'wanted' | 'making' | 'full'; age: number }

/** What an object is for good: its cell and number there, or its key in a catalogue. */
export type Identity =
  /** of: the home whose stars these are (home.ts). Absent for galaxies and for the Milky Way's stars. */
  | { readonly from: 'cells'; readonly level: number; readonly x: number; readonly y: number; readonly z: number; readonly index: number; readonly of?: string }
  | { readonly from: 'catalogue'; readonly key: number | string };

export const sameObject = (a: Identity, b: Identity): boolean => (a.from === 'catalogue'
  ? b.from === 'catalogue' && a.key === b.key
  : b.from === 'cells' && a.of === b.of && a.index === b.index && a.level === b.level && a.x === b.x && a.y === b.y && a.z === b.z);

/** An object found near the camera or in some direction. */
export interface Found {
  /** From the camera, in frame units. */
  readonly offset: Vec3;
  readonly distance: number;
  /** Its STRIDE numbers. */
  readonly values: Float32Array;
  readonly id: Identity;
  /** How far it is seen: at rest they fade out at 1.5 to 2 times this, in fast flight from nearer (fadeFrom). */
  readonly reach: number;
  /** From the origin of the frame, in its units, in 64 bits. */
  readonly at: Vec3;
}

/** The way from the camera, its length and the object's numbers. Infinity passes one over. */
export type Score = (x: number, y: number, z: number, distance: number, data: Float32Array, start: number) => number;

/** How strongly objects seen this far show at a speed: not at all once nobody could follow them. */
export const speedGoal = (reach: number, speed: number): number => Math.min(1, Math.max(0, 2 - (2 * speed) / reach / TOO_FAST));
/** Moves a strength towards its goal, faster out than in. seconds: negative after a jump, and then it is there at once. */
export const eased = (before: number, goal: number, seconds: number): number =>
  (seconds < 0 ? goal : before + Math.max(-seconds * 4, Math.min(seconds * 2, goal - before)));
/** The strength of a level or of the blocks of a reach: as eased, but it comes back gently. */
export const strengthOf = (before: number, reach: number, speed: number, seconds: number): number => {
  const goal = speedGoal(reach, speed);
  return eased(before, goal, goal > before && seconds > 0 ? seconds / RETURN : seconds);
};
/** Where the distance fade of objects seen this far begins, on its way from where it was: nearer the faster the camera. */
export const fadeFrom = (before: number, reach: number, speed: number, seconds: number): number => {
  const fast = Math.min(1, Math.max(0, (speed / reach - FADE_PACE[0]) / (FADE_PACE[1] - FADE_PACE[0])));
  const goal = FADE_OUT[0] + (FAST_FADE - FADE_OUT[0]) * fast;
  return seconds < 0 ? goal : before + Math.max(-seconds * WIDEN, Math.min(seconds * NARROW, goal - before));
};

/**
 * Objects in boxes, as the sprites draw them and find searches them: the cells of imagined objects, and the blocks of
 * catalogues.
 */
export abstract class ObjectStream {
  /** All objects, slot after slot. */
  readonly data: Float32Array<ArrayBuffer>;
  /** All slots, as the shaders need them. Changes every frame. */
  readonly cells: Float32Array<ArrayBuffer>;
  /** Slots whose objects changed since the renderer last looked. The renderer empties it. */
  readonly changed: number[] = [];
  /** Of every slot: the corner of its box and the box's sides, in 64 bits, and what places in data are shares of. */
  protected readonly corners: Float64Array;
  protected readonly spans: Float64Array;
  protected readonly widths: Float64Array;
  /** Room for find: the slots to search, and the lowest score each could hold. */
  private readonly order: Int32Array;
  private readonly bounds: Float64Array;

  constructor(readonly count: number, readonly capacity: number) {
    this.data = new Float32Array(count * capacity * STRIDE);
    this.cells = new Float32Array(count * CELL_STRIDE);
    this.corners = new Float64Array(count * 3);
    this.spans = new Float64Array(count * 3);
    this.widths = new Float64Array(count);
    this.order = new Int32Array(count);
    this.bounds = new Float64Array(count);
  }

  /** at: the camera in frame units. speed: units per second. seconds: since the last frame, or negative after a jump. */
  abstract update(at: Vec3, speed: number, seconds: number): void;
  /** The number of an object among all of them, as the shaders count, or -1 if it is not here. */
  abstract objectAt(id: Identity): number;
  /** How far the objects of a slot that find searches may be. 0 to leave the slot out. */
  protected abstract searched(slot: number, at: Vec3, near: boolean): number;
  /** What the object with this number in a slot is. */
  protected abstract identify(slot: number, index: number): Pick<Found, 'id' | 'reach' | 'at'>;

  /** How far the object whose numbers start there is seen. */
  reachAt(start: number): number { return this.cells[Math.floor(start / (this.capacity * STRIDE)) * CELL_STRIDE + 5]; }

  /**
   * Lists the slots that find has to search in order, and returns how many. With atLeast, the lowest bound comes first;
   * without, they stay in their own order.
   */
  private line(at: Vec3, near: boolean, atLeast?: (distance: number) => number): number {
    const { order, bounds, corners, spans } = this;
    let count = 0;
    for (let i = 0; i < this.count; i++) {
      if (!this.searched(i, at, near)) continue;
      let bound = -Infinity;
      if (atLeast) {
        const x = corners[3 * i] - at[0], y = corners[3 * i + 1] - at[1], z = corners[3 * i + 2] - at[2];
        const dx = Math.max(x, -(x + spans[3 * i]), 0), dy = Math.max(y, -(y + spans[3 * i + 1]), 0), dz = Math.max(z, -(z + spans[3 * i + 2]), 0);
        bound = atLeast(Math.sqrt(dx * dx + dy * dy + dz * dz));
      }
      // Sorted in as they come: there are few, and nothing new is made.
      let k = count++;
      for (; k > 0 && bounds[k - 1] > bound; k--) { bounds[k] = bounds[k - 1]; order[k] = order[k - 1]; }
      bounds[k] = bound;
      order[k] = i;
    }
    return count;
  }

  /**
   * The object with the lowest score, among those that show and score under beat. near: look only in the camera's own
   * slots and those beside them. atLeast: the lowest score that any object this far away or further can have. With it,
   * slots that cannot win are left unread. Of equal scores, the object in the earliest slot wins either way. wanted: whether
   * to read a slot at all, by the ball about its box, the middle measured from the camera.
   */
  find(
    at: Vec3, near: boolean, score: Score, atLeast?: (distance: number) => number, beat = Infinity,
    wanted?: (x: number, y: number, z: number, radius: number) => boolean,
  ): Found | undefined {
    let best = beat, found = -1;
    const slots = this.line(at, near, atLeast);
    for (let k = 0; k < slots; k++) {
      if (this.bounds[k] > best) break; // and so are all those after it
      const i = this.order[k], width = this.widths[i], most = this.searched(i, at, near);
      const cx = this.corners[3 * i] - at[0], cy = this.corners[3 * i + 1] - at[1], cz = this.corners[3 * i + 2] - at[2];
      if (wanted) {
        const hx = this.spans[3 * i] / 2, hy = this.spans[3 * i + 1] / 2, hz = this.spans[3 * i + 2] / 2;
        if (!wanted(cx + hx, cy + hy, cz + hz, Math.sqrt(hx * hx + hy * hy + hz * hz))) continue;
      }
      for (let n = 0; n < this.capacity; n++) {
        const start = (i * this.capacity + n) * STRIDE;
        if (!this.data[start + 3]) break; // objects come first, then empty room
        const x = cx + this.data[start] * width, y = cy + this.data[start + 1] * width, z = cz + this.data[start + 2] * width;
        const distance = Math.sqrt(x * x + y * y + z * z);
        if (distance >= most) continue;
        const value = score(x, y, z, distance, this.data, start);
        if (value < best || (value === best && start < found)) { best = value; found = start; }
      }
    }
    if (found < 0) return undefined;
    const what = this.identify(Math.floor(found / STRIDE / this.capacity), (found / STRIDE) % this.capacity);
    const offset: Vec3 = [what.at[0] - at[0], what.at[1] - at[1], what.at[2] - at[2]];
    return { offset, distance: Math.hypot(...offset), values: this.data.slice(found, found + STRIDE), ...what };
  }
}

/**
 * Keeps the cells around the camera filled as it travels. Every level is a cube of cells centred on the camera. A cell
 * always goes to the same slot of the cube, wrapping round, so moving on replaces only the cells left behind.
 */
export class CellStream extends ObjectStream {
  private readonly slots: Slot[] = [];
  private readonly corner: Vec3[];
  private readonly strength: number[];
  private readonly from: number[];
  /** As of the last update. */
  private speed = 0;
  private under = 0;
  /** Counts updates, so that a settle still waiting can tell that it was overtaken. */
  private updates = 0;
  /** Requests that failed one after another. At TRIES no more are made, until a settle tries afresh. */
  private failures = 0;
  /** Set when it gave up, until cells arrive again. */
  stuck = false;
  /** The home whose cells these are (home.ts), '' for galaxies and the Milky Way. */
  of = '';
  /** Counts refills, so that an answer for what was there before is dropped. */
  private generation = 0;
  /** How strongly all of it shows, and where that is heading. */
  private whole = 1;
  private goal = 1;

  constructor(readonly sizes: readonly number[], capacity: number, private make: MakeCells) {
    super(sizes.length * PER_LEVEL, capacity);
    for (let level = 0; level < sizes.length; level++) for (let i = 0; i < PER_LEVEL; i++) {
      this.slots.push({ level, x: NaN, y: NaN, z: NaN, state: 'empty', age: 0 });
    }
    this.corner = sizes.map(() => [NaN, NaN, NaN]);
    this.strength = sizes.map(() => 0);
    this.from = sizes.map(() => FADE_OUT[0]);
  }

  /** at: the camera in frame units. speed: units per second. seconds: since the last frame, or negative after a jump. */
  update(at: Vec3, speed: number, seconds: number): void {
    this.updates++;
    this.whole = eased(this.whole, this.goal, seconds);
    const braking = seconds > 0 && this.speed - speed > BRAKING * speed * seconds;
    this.speed = speed;
    this.sizes.forEach((size, level) => {
      this.strength[level] = strengthOf(this.strength[level], size, speed, seconds);
      this.from[level] = fadeFrom(this.from[level], size, speed, seconds);
      if (speedGoal(size, speed) > 0 || (braking && speed < size * AHEAD)) this.follow(level, size, at);
    });
    this.slots.forEach((slot, i) => {
      if (slot.state === 'full') slot.age = seconds < 0 ? APPEAR : Math.min(APPEAR, slot.age + seconds);
      const size = this.sizes[slot.level], t = slot.age / APPEAR;
      const shows = slot.state === 'full' ? this.whole * this.strength[slot.level] * t * t * (3 - 2 * t) : 0;
      const o = i * CELL_STRIDE;
      this.cells[o + 4] = shows;
      if (!shows) return;
      // Subtracted in 64 bits. Only the small result is rounded, so nothing jitters.
      this.cells[o] = slot.x * size - at[0];
      this.cells[o + 1] = slot.y * size - at[1];
      this.cells[o + 2] = slot.z * size - at[2];
      this.cells[o + 3] = this.cells[o + 5] = size;
      this.cells[o + 6] = this.from[slot.level];
    });
    this.request();
  }

  /** Ease everything out or back in, so that a refill never pops. overall: how far that has come. */
  fadeOut(): void { this.goal = 0; }
  fadeIn(): void { this.goal = 1; }
  get overall(): number { return this.whole; }

  /** Whether cells are there, and none is still waited for. */
  get filled(): boolean {
    let any = false;
    for (const { state } of this.slots) {
      if (state === 'wanted' || state === 'making') return false;
      any ||= state === 'full';
    }
    return any;
  }

  /** Empties every slot at once, and fills them from now on with the cells of another home. */
  refill(of: string, make: MakeCells): void {
    this.of = of;
    this.make = make;
    this.generation++;
    this.updates++;
    this.failures = 0;
    this.stuck = false;
    this.slots.forEach((slot, i) => {
      slot.x = slot.y = slot.z = NaN;
      slot.state = 'empty';
      slot.age = 0;
      this.cells[i * CELL_STRIDE + 4] = 0;
    });
    this.corner.forEach((_, level) => { this.corner[level] = [NaN, NaN, NaN]; });
  }

  /** Waits until every cell asked for is there. Rejects once it has given up. */
  async full(): Promise<void> {
    while (this.slots.some(({ state }) => state === 'wanted' || state === 'making')) {
      if (this.failures >= TRIES) throw new Error('Cells could not be made');
      await new Promise((next) => setTimeout(next, 2));
    }
  }

  /** Asks again after giving up. */
  retry(): void { this.failures = 0; }

  /**
   * Fills everything around a position, and shows it at once. For starting up and for jumps. Once anything else has
   * updated the stream meanwhile, it does nothing more: that position is old.
   */
  async settle(at: Vec3): Promise<void> {
    this.retry();
    this.update(at, 0, -1);
    const mine = this.updates;
    try { await this.full(); } catch (error) { if (this.updates === mine) throw error; }
    if (this.updates === mine) this.update(at, 0, -1);
  }

  /** -1 unless its cell is in its slot and full. */
  objectAt(id: Identity): number {
    if (id.from !== 'cells' || (id.of ?? '') !== this.of) return -1;
    const { level, x, y, z, index } = id, at = slotOf(level, x, y, z), slot = this.slots[at];
    return slot.state === 'full' && slot.x === x && slot.y === y && slot.z === z ? at * this.capacity + index : -1;
  }

  protected searched(i: number, at: Vec3, near: boolean): number {
    const slot = this.slots[i];
    if (slot.state !== 'full' || !this.cells[i * CELL_STRIDE + 4]) return 0;
    const size = this.sizes[slot.level];
    if (near && Math.max(Math.abs(slot.x - Math.floor(at[0] / size)), Math.abs(slot.y - Math.floor(at[1] / size)), Math.abs(slot.z - Math.floor(at[2] / size))) > 1) return 0;
    return Infinity;
  }

  protected identify(i: number, index: number) {
    const { level, x, y, z } = this.slots[i], size = this.sizes[level], start = (i * this.capacity + index) * STRIDE, d = this.data;
    const at: Vec3 = [(x + d[start]) * size, (y + d[start + 1]) * size, (z + d[start + 2]) * size];
    return { id: { from: 'cells' as const, level, x, y, z, index, ...(this.of && { of: this.of }) }, reach: size, at };
  }

  /** Points the slots of a level at the cells now around the camera. */
  private follow(level: number, size: number, at: Vec3): void {
    const x0 = Math.floor(at[0] / size), y0 = Math.floor(at[1] / size), z0 = Math.floor(at[2] / size);
    const [x1, y1, z1] = this.corner[level];
    if (x0 === x1 && y0 === y1 && z0 === z1) return;
    this.corner[level] = [x0, y0, z0];
    for (let z = z0 - REACH; z <= z0 + REACH; z++) for (let y = y0 - REACH; y <= y0 + REACH; y++) for (let x = x0 - REACH; x <= x0 + REACH; x++) {
      const at = slotOf(level, x, y, z), slot = this.slots[at];
      if (slot.x === x && slot.y === y && slot.z === z) continue;
      slot.x = x; slot.y = y; slot.z = z; slot.age = 0; slot.state = 'wanted';
      this.widths[at] = size;
      this.corners.set([x * size, y * size, z * size], 3 * at);
      this.spans.fill(size, 3 * at, 3 * at + 3);
    }
  }

  private request(): void {
    while (this.under < REQUESTS && this.failures < TRIES) {
      // Large cells first: their objects are the ones seen from far away.
      const picked: number[] = [];
      for (let i = this.slots.length - 1; i >= 0 && picked.length < BATCH; i--) if (this.slots[i].state === 'wanted') picked.push(i);
      if (!picked.length) return;
      const cells = picked.map((i) => { const { level, x, y, z } = this.slots[i]; this.slots[i].state = 'making'; return { level, x, y, z }; });
      this.under++;
      const generation = this.generation;
      // The camera may have moved on meanwhile.
      const still = (n: number) => {
        const slot = this.slots[picked[n]], cell = cells[n];
        return slot.state === 'making' && slot.x === cell.x && slot.y === cell.y && slot.z === cell.z ? slot : undefined;
      };
      void this.make(cells).then((made) => {
        if (generation !== this.generation) return;
        this.failures = 0;
        this.stuck = false;
        const each = this.capacity * STRIDE;
        cells.forEach((_, n) => {
          const slot = still(n);
          if (!slot) return;
          this.data.set(made.subarray(n * each, (n + 1) * each), picked[n] * each);
          slot.state = 'full';
          this.changed.push(picked[n]);
        });
      }, () => {
        if (generation !== this.generation) return;
        cells.forEach((_, n) => { const slot = still(n); if (slot) slot.state = 'wanted'; });
        if (++this.failures >= TRIES) this.stuck = true;
      }).finally(() => { this.under--; this.request(); });
    }
  }
}

const wrap = (n: number) => ((n % ACROSS) + ACROSS) % ACROSS;
const slotOf = (level: number, x: number, y: number, z: number) => level * PER_LEVEL + (wrap(z) * ACROSS + wrap(y)) * ACROSS + wrap(x);
