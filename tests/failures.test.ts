import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asksForAnything, readOptions } from '../src/debug/options';
import { shots, viewFromShot } from '../src/debug/shots';
import { Jump } from '../src/game/Jump';
import { Voyage } from '../src/game/Voyage';
import { PlayerError } from '../src/PlayerError';
import { watchForLoss } from '../src/render/deviceLoss';
import { Message } from '../src/ui/Message';
import { CellStream, fillCells, STRIDE, type Cell, type MakeCells } from '../src/world/cells';
import { cook, type Recipe } from '../src/world/cells.worker';
import { boötesVoid, earth } from '../src/world/handcrafted';
import { loadStars } from '../src/world/loadStars';
import { cellWorkers, galaxyRecipe, Space } from '../src/world/space';
import { askable, TRIES, WAIT, type Thread } from '../src/world/worker';

/** Stands in for a worker. It records what it is told, and the test answers. */
class Fake implements Thread {
  static made: Fake[] = [];
  readonly told: any[] = [];
  ended = false;
  onmessage: Thread['onmessage'] = null;
  onerror: Thread['onerror'] = null;
  onmessageerror: Thread['onmessageerror'] = null;
  /** Kept, as a late answer may already be on the way when the worker is ended. */
  private listener: Thread['onmessage'] = null;
  constructor() { Fake.made.push(this); }
  postMessage(message: unknown): void { this.told.push(message); this.listener ??= this.onmessage; }
  terminate(): void { this.ended = true; }
  answer(made: unknown, ticket = this.told.at(-1).ticket): void { this.listener?.({ data: { ticket, made } } as MessageEvent); }
  fail(): void { this.onerror?.({ message: 'broken' } as ErrorEvent); }
}
const spawn = () => new Fake();
beforeEach(() => { Fake.made = []; });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('a worker that is asked', () => {
  it('is replaced after failing, told its recipe again, and its late answer does nothing', async () => {
    const worker = askable<string>(spawn, 'hello');
    const first = worker.ask({});
    const old = Fake.made[0];
    old.fail();
    await expect(first).rejects.toThrow('broken');
    expect(old.ended).toBe(true);
    const second = worker.ask({}), next = Fake.made[1];
    expect(next.told[0]).toBe('hello');
    const settled = vi.fn();
    void second.then(settled);
    old.answer('stale', next.told.at(-1).ticket);
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
    next.answer('fresh');
    expect(await second).toBe('fresh');
  });

  it('is given up on when it does not answer, or cannot be read', async () => {
    vi.useFakeTimers();
    const worker = askable<string>(spawn);
    const silent = expect(Promise.all([worker.ask({}), worker.ask({})])).rejects.toThrow('did not answer');
    await vi.advanceTimersByTimeAsync(WAIT);
    await silent;
    expect(Fake.made[0].ended).toBe(true);
    const garbled = worker.ask({});
    Fake.made[1].onmessageerror!({} as MessageEvent);
    await expect(garbled).rejects.toThrow('could not be read');
  });

  it('serves the cells', async () => {
    const make = cellWorkers(spawn)(galaxyRecipe);
    const made = make([{ level: 0, x: 0, y: 0, z: 0 }]);
    expect(Fake.made[0].told[0]).toMatchObject({ recipe: galaxyRecipe, cells: [{ level: 0 }] });
    Fake.made[0].answer(new Float32Array(1));
    expect(await made).toEqual(new Float32Array(1));
  });
});

const source = cook(galaxyRecipe);
/** A maker that fails as often as told to, then works. */
const flaky = (failures: number) => {
  const make = vi.fn<MakeCells>(async (cells) => {
    if (failures-- > 0) throw new Error('no');
    return fillCells(source, cells);
  });
  return make;
};
const stream = (make: MakeCells) => new CellStream(source.sizes, source.capacity, make);
const filled = (cells: CellStream) => cells.data.some((value) => value !== 0);

describe('cells that cannot be made', () => {
  it('are asked for again after one failure', async () => {
    const cells = stream(flaky(1));
    await cells.settle([0, 0, 0]);
    expect(filled(cells)).toBe(true);
    expect(cells.stuck).toBe(false);
  });

  it('are given up after failing in a row, until a settle tries afresh', async () => {
    let broken = true;
    const make = vi.fn<MakeCells>(async (cells) => { if (broken) throw new Error('no'); return fillCells(source, cells); });
    const cells = stream(make);
    await expect(cells.settle([0, 0, 0])).rejects.toThrow('could not be made');
    await expect(cells.full()).rejects.toThrow();
    expect(cells.stuck).toBe(true);
    const asked = make.mock.calls.length;
    expect(asked).toBeLessThanOrEqual(TRIES + 1); // one more may have been on the way
    cells.update([1e6, 0, 0], 0, 1 / 60);
    expect(make.mock.calls.length).toBe(asked);
    broken = false;
    await cells.settle([1e6, 0, 0]);
    expect(cells.stuck).toBe(false);
    expect(filled(cells)).toBe(true);
  });

  it('leave alone what has moved on', async () => {
    const waiting: { cells: readonly Cell[]; fail(): void }[] = [];
    const cells = stream((asked) => new Promise((_, reject) => waiting.push({ cells: asked, fail: () => reject(new Error('no')) })));
    cells.update([0, 0, 0], 0, -1);
    const size = source.sizes.at(-1)!;
    cells.update([100 * size, 0, 0], 0, -1);
    const old = waiting.splice(0, 1)[0];
    old.fail();
    await new Promise((next) => setTimeout(next));
    // The next request is for cells around the new position only.
    expect(waiting.at(-1)!.cells.every(({ level, x }) => Math.abs(x - Math.floor((100 * size) / source.sizes[level])) <= 2)).toBe(true);
    expect(cells.data.length).toBe(cells.count * source.capacity * STRIDE);
  });

  const space = (broken: () => boolean) => new Space((recipe: Recipe) => {
    const from = cook(recipe);
    return async (cells) => { if (broken()) throw new Error('no'); return fillCells(from, cells); };
  });

  it('make start-up reject instead of waiting', async () => {
    const nothing = space(() => true);
    await expect(nothing.settle(earth.position)).rejects.toThrow();
    expect(nothing.stuck).toBe(true);
  });

  it('make start-up reject within its limits when the worker never answers', async () => {
    vi.useFakeTimers();
    const silent = new Space(cellWorkers(spawn));
    const failed = expect(silent.settle(earth.position)).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(WAIT * TRIES + 100);
    await failed;
  });

  it('do not leave a jump behind the black screen', async () => {
    let broken = false;
    const here = space(() => broken), voyage = new Voyage(here, viewFromShot(shots.earth), earth);
    await voyage.settle();
    broken = true;
    const covered: boolean[] = [], report = vi.fn(), redraw = vi.fn(async () => {});
    const jump = new Jump({
      cover: async (dark) => { covered.push(dark); },
      move: (goal) => voyage.jumpTo(goal),
      load: () => voyage.settle(),
      redraw, resume: () => {}, report,
    });
    await jump.to(boötesVoid);
    expect(report).toHaveBeenCalled();
    expect(redraw).toHaveBeenCalled();
    expect(covered).toEqual([true, false]);
    expect(jump.busy || jump.held).toBe(false);
    expect(here.stuck).toBe(true);
  });
});

describe('stars that cannot be made', () => {
  const stars = { origin: 'imagined', count: 1, data: new Float32Array(4) };

  it('are tried again', async () => {
    const loading = loadStars(1, 1, spawn);
    Fake.made[0].fail();
    await vi.waitFor(() => expect(Fake.made).toHaveLength(2));
    Fake.made[1].answer(stars);
    expect(await loading).toBe(stars);
    expect(Fake.made[1].ended).toBe(true);
  });

  it('are given up when the worker never answers', async () => {
    vi.useFakeTimers();
    const failed = expect(loadStars(1, 1, spawn)).rejects.toThrow('did not answer');
    await vi.advanceTimersByTimeAsync(WAIT * TRIES);
    await failed;
    expect(Fake.made).toHaveLength(TRIES);
    expect(Fake.made.every((worker) => worker.ended)).toBe(true);
  });
});

describe('a lost graphics card', () => {
  const element = () => ({ textContent: 'Preparing the voyage…', hidden: false as boolean });

  it('lets Three.js stop drawing before the game is told', () => {
    const calls: string[] = [];
    const renderer = { onDeviceLost: (_info: unknown) => { calls.push('three'); } };
    watchForLoss(renderer, () => calls.push('game'));
    renderer.onDeviceLost({});
    expect(calls).toEqual(['three', 'game']);
  });

  it('keeps its message while starting, whatever fails or finishes afterwards', () => {
    const shown = element(), message = new Message(shown);
    message.lost();
    message.failed(new PlayerError('something else'));
    message.ready();
    expect(shown).toEqual({ textContent: 'The graphics card stopped. Refresh to go on.', hidden: false });
  });

  it('shows again after the game has started', () => {
    const shown = element(), message = new Message(shown);
    message.ready();
    expect(shown.hidden).toBe(true);
    message.lost();
    expect(shown.hidden).toBe(false);
  });

  it('says what went wrong at start-up in words meant for the player', () => {
    const shown = element(), message = new Message(shown);
    message.failed(new PlayerError('The stars could not be made. Refresh to try again.'));
    expect(shown.textContent).toBe('The stars could not be made. Refresh to try again.');
    message.failed(new Error('shader'));
    expect(shown.textContent).toMatch(/^Something went wrong/);
  });
});

describe('which addresses count as asking for something', () => {
  it('leaves out what links add', () => {
    for (const address of ['', '?', '?utm_source=x', '?fbclid=1&utm_medium=y']) expect(asksForAnything(address), address).toBe(false);
  });

  it('counts every option the game reads, also among others', () => {
    // Those the tools use, and the rest that readOptions knows.
    const used = ['shot=tilted', 'clean', 'frames=40', 'time=20', 'repeat=4', 'move=orbit', 'truth', 'scale=0.5', 'steps=96', 'distance=2',
      'elevation=1', 'fov=60', 'yaw=180', 'pitch=0', 'round=0', 'stars=10', 'width=100', 'height=100', 'clock=100', 'turning'];
    for (const option of used) {
      expect(asksForAnything(`?utm_source=x&${option}`), option).toBe(true);
      expect(() => readOptions(`?${option}`), option).not.toThrow();
    }
  });
});
