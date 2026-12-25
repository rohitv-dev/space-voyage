import { displacement, type Position } from '../space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../space/units';
import { length, sub, type Vec3 } from '../space/vec3';
import { GALAXIES_KNOWN } from './brightness';
import { RealGalaxies } from './catalogue/galaxies';
import type { RealObjects } from './catalogue/real';
import { RealStars } from './catalogue/stars';
import type { GalaxyCatalogue, StarCatalogue } from './catalogue/read';
import { CellStream, eased, type Cell, type MakeCells, type ObjectStream } from './cells';
import { cook, type Recipe } from './cells.worker';
import { milkyWay, sunInUniverse, surveys, universe } from './handcrafted';
import { milkyWayHome, WORLD_SEED, type Home } from './home';
import { together, type Catalogue } from './matching';
import { gapsFor } from './surveys';
import type { Place } from './types';
import { askable, type Thread } from './worker';

export { WORLD_SEED };
/** Goes up when the rules for imagined stars or galaxies change, which changes them as a new seed would. */
export const RULES = 2;

const centre = milkyWay.position;
export const starRecipe = milkyWayHome.recipe;
export const galaxyRecipe: Recipe = {
  kind: 'galaxies', key: '',
  settings: [WORLD_SEED, gapsFor(surveys, 'galaxies', { frame: universe, offset: [0, 0, 0] }), { sun: sunInUniverse, known: GALAXIES_KNOWN }],
};

const cellsThread = (): Thread => new Worker(new URL('./cells.worker.ts', import.meta.url), { type: 'module' });

/** Workers to each kind of cells, which share out every request, so that a start or a jump is filled sooner. */
const THREADS = 3;

/** Makes cells in workers, so the game never stalls. THREADS for each kind, which every recipe of that kind shares. */
export function cellWorkers(spawn = cellsThread): (recipe: Recipe) => MakeCells {
  const workers = new Map<Recipe['kind'], ReturnType<typeof askable<Float32Array>>[]>();
  return (recipe) => {
    const own = workers.get(recipe.kind) ?? Array.from({ length: THREADS }, () => askable<Float32Array>(spawn));
    workers.set(recipe.kind, own);
    return async (cells: readonly Cell[]) => {
      const each = Math.ceil(cells.length / THREADS);
      const parts = await Promise.all(own.slice(0, Math.ceil(cells.length / each))
        .map((worker, i) => worker.ask({ recipe, cells: cells.slice(i * each, (i + 1) * each) })));
      if (parts.length === 1) return parts[0];
      const made = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
      parts.reduce((at, part) => { made.set(part, at); return at + part.length; }, 0);
      return made;
    };
  };
}

/** Where objects come from, and where the camera is in its units, from its origin. */
export interface Source { readonly stream: ObjectStream; readonly at: Vec3 }

/** The camera's distance, in radii of the Milky Way's size, within which its glow gives way to stars. Squared. */
const GIVES_WAY = 0.004, MILKY_WAY_YEARS = 52000, MOST_GIVEN = 0.25;
/** What another galaxy's glow gives way by once all its stars have come. */
export const fullGivesWay = (place: Place): number => Math.min(MOST_GIVEN, GIVES_WAY * ((MILKY_WAY_YEARS * LIGHT_YEAR) / place.radius) ** 2);

/** The stars and galaxies around the camera, wherever it goes: imagined ones, and real ones if their catalogues are given. */
export class Space {
  readonly stars: CellStream;
  readonly galaxies: CellStream;
  readonly realStars?: RealStars;
  readonly realGalaxies?: RealGalaxies;
  /** Both catalogues, to search as one. */
  readonly catalogue?: Catalogue;
  /** The galaxies visited, whose stars can be made as the fixed homes' can. Visits keeps it. */
  readonly visited: Home[] = [];
  /** Whose imagined stars are made now. */
  home: Home = milkyWayHome;
  /** Whether any of them could be seen. */
  starsInReach = true;
  /**
   * The camera, in light-years from the home's centre, the same from the Milky Way's, where the real stars are
   * measured from, and in megaparsecs.
   */
  starsAt: Vec3 = [0, 0, 0];
  realStarsAt: Vec3 = [0, 0, 0];
  galaxiesAt: Vec3 = [0, 0, 0];
  /** How far it moved since the last frame, in the same units. */
  starsMoved: Vec3 = [0, 0, 0];
  realStarsMoved: Vec3 = [0, 0, 0];
  galaxiesMoved: Vec3 = [0, 0, 0];
  /** Counts updates, as CellStream does. */
  private updates = 0;
  /** Whether the home's cells have come, and how far the glow has made way for them since. */
  private arrived = false;
  private there = 0;
  private readonly sources: Record<'star' | 'galaxy', readonly Source[]>;

  /** fixed: the homes that are always there to choose. */
  constructor(
    private readonly make: (recipe: Recipe) => MakeCells = cellWorkers(),
    catalogues?: { readonly stars?: StarCatalogue; readonly galaxies?: GalaxyCatalogue },
    readonly fixed: readonly Home[] = [milkyWayHome],
  ) {
    if (catalogues?.stars) this.realStars = new RealStars(catalogues.stars);
    if (catalogues?.galaxies) this.realGalaxies = new RealGalaxies(catalogues.galaxies);
    const real = [this.realStars, this.realGalaxies].filter((one) => !!one);
    if (real.length) this.catalogue = together(...real);
    const stars = cook(starRecipe), galaxies = cook(galaxyRecipe);
    this.stars = new CellStream(stars.sizes, stars.capacity, make(starRecipe));
    this.galaxies = new CellStream(galaxies.sizes, galaxies.capacity, make(galaxyRecipe));
    // Made once, as they are asked for every frame.
    const source = (stream: ObjectStream, at: () => Vec3): Source => ({ stream, get at() { return at(); } });
    const sources = (imagined: Source, blocks: ObjectStream | undefined, at: () => Vec3) => (blocks ? [imagined, source(blocks, at)] : [imagined]);
    this.sources = {
      star: sources(source(this.stars, () => this.starsAt), this.realStars?.blocks, () => this.realStarsAt),
      galaxy: sources(source(this.galaxies, () => this.galaxiesAt), this.realGalaxies?.blocks, () => this.galaxiesAt),
    };
  }

  /** The catalogue of a kind, if it was given. */
  realOf(kind: 'star' | 'galaxy'): RealObjects | undefined { return kind === 'star' ? this.realStars : this.realGalaxies; }

  /** Where objects of a kind come from: the imagined cells, and the real ones' blocks. */
  streamsOf(kind: 'star' | 'galaxy'): readonly Source[] { return this.sources[kind]; }

  /** For merged in galaxy.wgsl.ts: how near the camera a galaxy's glow gives way to stars. 0 keeps it all. */
  givesWay(place: Place): number {
    if (place === milkyWay) return GIVES_WAY;
    if (place !== this.home.place) return 0;
    return fullGivesWay(place) * this.there * this.stars.overall;
  }

  /** seconds: since the last frame, or negative after a jump. */
  update(at: Position, seconds: number): void {
    this.updates++;
    const real = measure(centre, at, LIGHT_YEAR), galaxies = measure(centre, at, MEGAPARSEC);
    const jumped = seconds < 0;
    this.realStarsMoved = jumped ? [0, 0, 0] : sub(real, this.realStarsAt);
    this.galaxiesMoved = jumped ? [0, 0, 0] : sub(galaxies, this.galaxiesAt);
    this.realStarsAt = real; this.galaxiesAt = galaxies;
    const pace = (moved: Vec3) => (seconds > 0 ? length(moved) / seconds : 0);
    const changed = this.moveHome(at, seconds);
    const stars = measure(this.home.place.position, at, LIGHT_YEAR);
    // From a new home's centre nothing has moved: the leap between the two is no movement.
    this.starsMoved = jumped || changed ? [0, 0, 0] : sub(stars, this.starsAt);
    this.starsAt = stars;
    this.starsInReach = this.home.inReach(at);
    // The camera's own speed, so that passing by a new home at speed asks for no cells.
    const speed = pace(this.realStarsMoved);
    this.stars.update(stars, speed, seconds);
    this.galaxies.update(galaxies, pace(this.galaxiesMoved), seconds);
    this.realStars?.blocks.update(real, speed, seconds);
    this.realGalaxies?.blocks.update(galaxies, pace(this.galaxiesMoved), seconds);
    this.arrived ||= this.stars.filled;
    this.there = eased(this.there, this.arrived ? 1 : 0, seconds);
  }

  /** Changes the home if another should be, and says whether it did. Stars that show fade out first. */
  private moveHome(at: Position, seconds: number): boolean {
    const next = this.choose(at);
    if (next.key === this.stars.of) {
      this.home = next; // it may have been forgotten and made again
      this.stars.fadeIn();
      return false;
    }
    if (seconds >= 0 && this.stars.overall > 0 && this.home.inReach(at)) {
      this.stars.fadeOut();
      return false;
    }
    this.home = next;
    this.stars.refill(next.key, this.make(next.recipe));
    this.stars.fadeIn();
    this.arrived = false;
    this.there = 0;
    return true;
  }

  /**
   * One that holds the camera, or else the nearest home for its size among those in reach. The present one holds until
   * another is clearly nearer, so that two cannot take turns, and stays while none is in reach.
   */
  private choose(at: Position): Home {
    let present: Home | undefined, best: Home | undefined, own = Infinity, least = Infinity;
    for (let i = 0; i < this.fixed.length + this.visited.length; i++) {
      const home = i < this.fixed.length ? this.fixed[i] : this.visited[i - this.fixed.length];
      if (!home.inReach(at)) continue;
      if (home.holds?.(at, home.key === this.home.key)) return home;
      const nearness = home.nearness(at);
      if (home.key === this.home.key) { present = home; own = nearness; } else if (nearness < least) { best = home; least = nearness; }
    }
    if (!best) return present ?? this.home;
    return present && own <= CLEARLY * least ? present : best;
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

/** How much nearer for its size another home must be to take over. */
const CLEARLY = 1.3;

const measure = (from: Position, at: Position, unit: number): Vec3 => {
  const [x, y, z] = displacement(from, at);
  return [x / unit, y / unit, z / unit];
};
