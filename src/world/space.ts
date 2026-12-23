import { displacement, type Position } from '../space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../space/units';
import { length, sub, type Vec3 } from '../space/vec3';
import { CellStream, type Cell, type MakeCells } from './cells';
import { cook, type Recipe } from './cells.worker';
import { crowdNearSun, milkyWay, milkyWayAxes, surveys, universe } from './handcrafted';
import { gapsFor } from './surveys';

/** Change this, and every imagined thing changes. */
export const WORLD_SEED = 20261223;

const centre = milkyWay.position;
export const starRecipe: Recipe = {
  kind: 'stars', settings: [WORLD_SEED, milkyWay.galaxy, milkyWayAxes, crowdNearSun, gapsFor(surveys, 'stars', centre)],
};
export const galaxyRecipe: Recipe = { kind: 'galaxies', settings: [WORLD_SEED, gapsFor(surveys, 'galaxies', { frame: universe, offset: [0, 0, 0] })] };

/** Makes cells in a worker, so the game never stalls. */
export function cellWorker(recipe: Recipe): MakeCells {
  const worker = new Worker(new URL('./cells.worker.ts', import.meta.url), { type: 'module' });
  const waiting = new Map<number, (made: Float32Array) => void>();
  let ticket = 0;
  worker.onmessage = ({ data }) => { waiting.get(data.ticket)?.(data.made); waiting.delete(data.ticket); };
  worker.onerror = (event) => { throw new Error(`Could not fill space: ${event.message}`); };
  worker.postMessage({ recipe });
  return (cells: readonly Cell[]) => new Promise((resolve) => {
    waiting.set(++ticket, resolve);
    worker.postMessage({ cells, ticket });
  });
}

/** The imagined stars and galaxies around the camera, wherever it goes. */
export class Space {
  readonly stars: CellStream;
  readonly galaxies: CellStream;
  /** The camera, in light-years from the galaxy's centre and in megaparsecs. */
  starsAt: Vec3 = [0, 0, 0];
  galaxiesAt: Vec3 = [0, 0, 0];
  /** How far it moved since the last frame, in the same units. */
  starsMoved: Vec3 = [0, 0, 0];
  galaxiesMoved: Vec3 = [0, 0, 0];
  /** Counts updates, as CellStream does. */
  private updates = 0;

  constructor(make: (recipe: Recipe) => MakeCells = cellWorker) {
    const stars = cook(starRecipe), galaxies = cook(galaxyRecipe);
    this.stars = new CellStream(stars.sizes, stars.capacity, make(starRecipe));
    this.galaxies = new CellStream(galaxies.sizes, galaxies.capacity, make(galaxyRecipe));
  }

  /** seconds: since the last frame, or negative after a jump. */
  update(at: Position, seconds: number): void {
    this.updates++;
    const stars = measure(at, LIGHT_YEAR), galaxies = measure(at, MEGAPARSEC);
    const jumped = seconds < 0;
    this.starsMoved = jumped ? [0, 0, 0] : sub(stars, this.starsAt);
    this.galaxiesMoved = jumped ? [0, 0, 0] : sub(galaxies, this.galaxiesAt);
    this.starsAt = stars; this.galaxiesAt = galaxies;
    const pace = (moved: Vec3) => (seconds > 0 ? length(moved) / seconds : 0);
    this.stars.update(stars, pace(this.starsMoved), seconds);
    this.galaxies.update(galaxies, pace(this.galaxiesMoved), seconds);
  }

  async full(): Promise<void> { await Promise.all([this.stars.full(), this.galaxies.full()]); }

  /**
   * Fills everything around a position, and shows it at once. The camera is there from the start, so that a game that
   * goes on while it waits sees no movement. False if something else moved on meanwhile, and then it did nothing more.
   */
  async settle(at: Position): Promise<boolean> {
    this.update(at, -1);
    const mine = this.updates;
    await this.full();
    if (this.updates !== mine) return false;
    this.update(at, -1);
    return true;
  }
}

const measure = (at: Position, unit: number): Vec3 => {
  const [x, y, z] = displacement(centre, at);
  return [x / unit, y / unit, z / unit];
};
