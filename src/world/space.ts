import { displacement, type Position } from '../space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../space/units';
import { length, sub, type Vec3 } from '../space/vec3';
import { together, type Catalogue } from '../ui/search';
import { GALAXIES_KNOWN, STARS_KNOWN } from './brightness';
import { RealGalaxies } from './catalogue/galaxies';
import type { RealObjects } from './catalogue/real';
import { RealStars } from './catalogue/stars';
import type { GalaxyCatalogue, StarCatalogue } from './catalogue/read';
import { CellStream, type Cell, type MakeCells, type ObjectStream } from './cells';
import { cook, type Recipe } from './cells.worker';
import { crowdNearSun, milkyWay, milkyWayAxes, sunInUniverse, sunPosition, surveys, universe } from './handcrafted';
import { gapsFor } from './surveys';
import { askable, type Thread } from './worker';

/** Change this, and every imagined thing changes. */
export const WORLD_SEED = 20261223;
/** Goes up when the rules for imagined stars or galaxies change, which changes them as a new seed would. */
export const RULES = 2;

const centre = milkyWay.position;
export const starRecipe: Recipe = {
  kind: 'stars',
  settings: [WORLD_SEED, milkyWay.galaxy, milkyWayAxes, crowdNearSun, gapsFor(surveys, 'stars', centre), sunPosition.offset, STARS_KNOWN],
};
export const galaxyRecipe: Recipe = {
  kind: 'galaxies',
  settings: [WORLD_SEED, gapsFor(surveys, 'galaxies', { frame: universe, offset: [0, 0, 0] }), { sun: sunInUniverse, known: GALAXIES_KNOWN }],
};

const cellsThread = (): Thread => new Worker(new URL('./cells.worker.ts', import.meta.url), { type: 'module' });

/** Makes cells in a worker, so the game never stalls. */
export function cellWorker(recipe: Recipe, spawn = cellsThread): MakeCells {
  const worker = askable<Float32Array>(spawn, { recipe });
  return (cells: readonly Cell[]) => worker.ask({ cells });
}

/** The stars and galaxies around the camera, wherever it goes: imagined ones, and real ones if their catalogues are given. */
export class Space {
  readonly stars: CellStream;
  readonly galaxies: CellStream;
  readonly realStars?: RealStars;
  readonly realGalaxies?: RealGalaxies;
  /** Both catalogues, to search as one. */
  readonly catalogue?: Catalogue;
  /** The camera, in light-years from the galaxy's centre and in megaparsecs. */
  starsAt: Vec3 = [0, 0, 0];
  galaxiesAt: Vec3 = [0, 0, 0];
  /** How far it moved since the last frame, in the same units. */
  starsMoved: Vec3 = [0, 0, 0];
  galaxiesMoved: Vec3 = [0, 0, 0];
  /** Counts updates, as CellStream does. */
  private updates = 0;

  constructor(make: (recipe: Recipe) => MakeCells = cellWorker, catalogues?: { readonly stars?: StarCatalogue; readonly galaxies?: GalaxyCatalogue }) {
    if (catalogues?.stars) this.realStars = new RealStars(catalogues.stars);
    if (catalogues?.galaxies) this.realGalaxies = new RealGalaxies(catalogues.galaxies);
    const real = [this.realStars, this.realGalaxies].filter((one) => !!one);
    if (real.length) this.catalogue = together(...real);
    const stars = cook(starRecipe), galaxies = cook(galaxyRecipe);
    this.stars = new CellStream(stars.sizes, stars.capacity, make(starRecipe));
    this.galaxies = new CellStream(galaxies.sizes, galaxies.capacity, make(galaxyRecipe));
  }

  /** The catalogue of a kind, if it was given. */
  realOf(kind: 'star' | 'galaxy'): RealObjects | undefined { return kind === 'star' ? this.realStars : this.realGalaxies; }

  /** Where objects of a kind come from: the imagined cells, and the real ones' blocks. */
  streamsOf(kind: 'star' | 'galaxy'): ObjectStream[] {
    const cells = kind === 'star' ? this.stars : this.galaxies, real = this.realOf(kind);
    return real ? [cells, real.blocks] : [cells];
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
    this.realStars?.blocks.update(stars, pace(this.starsMoved), seconds);
    this.realGalaxies?.blocks.update(galaxies, pace(this.galaxiesMoved), seconds);
  }

  async full(): Promise<void> { await Promise.all([this.stars.full(), this.galaxies.full()]); }

  /** New stars or galaxies cannot be made. */
  get stuck(): boolean { return this.stars.stuck || this.galaxies.stuck; }

  /**
   * Fills everything around a position, and shows it at once. The camera is there from the start, so that a game that
   * goes on while it waits sees no movement. False if something else moved on meanwhile, and then it did nothing more.
   */
  async settle(at: Position): Promise<boolean> {
    this.stars.retry(); this.galaxies.retry();
    this.update(at, -1);
    const mine = this.updates;
    try { await this.full(); } catch (error) { if (this.updates === mine) throw error; }
    if (this.updates !== mine) return false;
    this.update(at, -1);
    return true;
  }
}

const measure = (at: Position, unit: number): Vec3 => {
  const [x, y, z] = displacement(centre, at);
  return [x / unit, y / unit, z / unit];
};
