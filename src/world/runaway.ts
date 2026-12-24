/**
 * RBH-1: a black hole thrown out of its galaxy, and the trail of young stars behind it. Measured: the trail's length
 * (200,000 light-years), its place in the sky, its distance (3,300 megaparsecs), the hole's mass (20 million Suns) and
 * that the stars are younger towards the hole. Disputed: it may only be a thin galaxy seen edge-on (arXiv 2602.10682).
 * Imagined: every knot and star.
 */
import { horizonRadiusMetres, INNERMOST_STABLE_ORBIT } from '../physics/orbits';
import { createFrame, displacement, type Position } from '../space/frames';
import { AU, KM, LIGHT_YEAR } from '../space/units';
import { add, cross, dot, scale, type Vec3 } from '../space/vec3';
import type { CellSource } from './cells';
import { celestial, sidesOf } from './directions';
import { smooth, type GalaxyShape } from './galaxyShape';
import type { Home } from './home';
import { mixSeed, seededRandom } from './random';
import { STAR_SIZES } from './starCells';
import type { Place } from './types';
import { sunInUniverse, universe } from './universe';

/** In light-years, from the hole to the galaxy. */
export const TRAIL_LENGTH = 200000;
export const STRETCHES = 64;
const STRETCH = TRAIL_LENGTH / STRETCHES;
/** Rows of the table, of STRETCHES texels of four numbers each, which the shader reads too. */
export const ROWS = 3;
/** Home.key, and what the trail's cells are of. */
const KEY = 'rbh1';
const SEED = mixSeed(20261223, 0x5242);

export interface TrailShape {
  /**
   * Row 0: the middle line's offset along y and z, the half-width and the strength, at the middle of each stretch.
   * Row 1: its knot's place (x, y, z) and size. Row 2: the knot's strength. All lengths in light-years.
   */
  readonly table: Float32Array<ArrayBuffer>;
  /** Directions of x (from the hole to the galaxy), y and z. The hole is at their origin. */
  readonly axes: readonly [Vec3, Vec3, Vec3];
}

/** Catmull-Rom between b and c, so that the line bends without corners. */
const spline = (a: number, b: number, c: number, d: number, t: number) =>
  b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));

/** The middle line at x: offset along y and z, half-width and strength. */
export function trailLine(table: Float32Array, x: number): [y: number, z: number, width: number, strength: number] {
  const at = Math.min(STRETCHES - 1, Math.max(0, x / STRETCH - 0.5)), i = Math.floor(at), t = at - i;
  const get = (n: number, c: number) => table[Math.min(STRETCHES - 1, Math.max(0, n)) * 4 + c];
  const bent = (c: number) => spline(get(i - 1, c), get(i, c), get(i + 1, c), get(i + 2, c), t);
  const straight = (c: number) => get(i, c) + (get(i + 1, c) - get(i, c)) * t * t * (3 - 2 * t);
  return [bent(0), bent(1), straight(2), straight(3)];
}

/** The strength fades in just behind the hole, and out at the galaxy. */
export const trailEnds = (x: number): number => smooth(0, 1800, x) * (1 - smooth(TRAIL_LENGTH - 3000, TRAIL_LENGTH + 2000, x));

/** How crowded the trail is at a point in its axes: its smooth light, and its knots. */
export function trailDensity(table: Float32Array, x: number, y: number, z: number): [smooth: number, knots: number] {
  const [ly, lz, width, strength] = trailLine(table, x);
  const smoothly = strength * trailEnds(x) * Math.exp(-((y - ly) ** 2 + (z - lz) ** 2) / width ** 2);
  let knots = 0;
  const here = Math.floor(x / STRETCH);
  for (let i = Math.max(0, here - 1); i <= Math.min(STRETCHES - 1, here + 1); i++) {
    const k = (STRETCHES + i) * 4, size = table[k + 3];
    knots += table[(2 * STRETCHES + i) * 4]
      * Math.exp(-((x - table[k]) ** 2 + (y - table[k + 1]) ** 2 + (z - table[k + 2]) ** 2) / size ** 2);
  }
  return [smoothly, knots];
}

function trailTable(seed: number): Float32Array<ArrayBuffer> {
  const table = new Float32Array(STRETCHES * ROWS * 4), random = seededRandom(seed);
  for (let i = 0; i < STRETCHES; i++) {
    const s = (i + 0.5) / STRETCHES, wiggle = smooth(0, 0.08, s);
    // Strongest near the tip, then a brighter middle, faint towards the galaxy. Uneven, with gaps.
    const profile = 0.22 + 4.2 * Math.exp(-((s / 0.09) ** 2)) + 0.6 * Math.exp(-(((s - 0.55) / 0.2) ** 2));
    const uneven = 0.3 + 1.4 * random() ** 2, gap = random() < 0.14 && i > 1 ? 0.15 : 1;
    const width = (200 + 900 * smooth(0, 1, s)) * (0.65 + 0.7 * random());
    // Near the hole the line lies to one side, so that looking down it from there the far end shows.
    const x = (i + 0.5) * STRETCH, aside = 450 * (1 - smooth(35000, 80000, x));
    table.set([
      aside + wiggle * (2000 * Math.sin(Math.PI * s) + 500 * (random() - 0.5)),
      wiggle * (700 * Math.sin(2 * Math.PI * s) + 400 * (random() - 0.5)),
      width,
      // As bright in all where it is narrow, so that the thin tip is not the faintest part.
      profile * uneven * gap * (1 - 0.6 * smooth(0.7, 1, s)) * (600 / width),
    ], i * 4);
  }
  for (let i = 0; i < STRETCHES; i++) {
    const x = (i + random()) * STRETCH, [y, z, width, strength] = trailLine(table, x);
    const around = 2 * Math.PI * random(), off = 0.8 * width * random();
    table.set([x, y + off * Math.cos(around), z + off * Math.sin(around), 60 + 440 * random() ** 2], (STRETCHES + i) * 4);
    // Many weak and a few strong, stronger at the tip and none to speak of where the trail has a gap.
    table[(2 * STRETCHES + i) * 4] = (0.3 + 12 * random() ** 5) * Math.min(1, strength * 2) * (i < 2 ? 3 : 1) * trailEnds(x);
  }
  // The bright knot at the tip, as pictures of it show. Behind the hole and aside, so that it does not fill its sky.
  const tip = 3200, [y, z] = trailLine(table, tip);
  table.set([tip, y + 250, z - 200, 170], STRETCHES * 4);
  table[2 * STRETCHES * 4] = 10;
  return table;
}

/**
 * A group of stars: a round or drawn-out cloud about a point of the trail's axes. along and across are its sizes,
 * slant how far y and z drift per light-year of x. halo: the share of its stars that lie loosely about it.
 */
interface Group {
  readonly x: number; readonly y: number; readonly z: number;
  readonly along: number; readonly across: number;
  readonly slant: readonly [number, number];
  readonly halo: number;
  /** Its share of stars: 1 is what 1,000 light-years of a middling stretch hold. */
  readonly weight: number;
  /** Added to the age of its place. */
  readonly older: number;
}

/** How much wider the loose outskirts are, and how far out stars go, in sizes. */
const HALO = 3.5, FAR = 2.5;

/** The groups the trail is made of: star clouds, clusters along it and in its knots, and thin strands. */
function trailGroups(table: Float32Array, seed: number): Group[] {
  const groups: Group[] = [], random = seededRandom(mixSeed(seed, 7));
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const add = (g: Partial<Group> & Pick<Group, 'x' | 'y' | 'z' | 'along' | 'across' | 'weight'>) => {
    const weight = g.weight * trailEnds(g.x);
    if (weight > 1e-3) groups.push({ slant: [0, 0], halo: 0, older: 0.08 * (random() - 0.5), ...g, weight });
  };
  /** A spot about the line: spread in half-widths. */
  const near = (i: number, spread: number) => {
    const x = (i + random()) * STRETCH, [y, z, width] = trailLine(table, x);
    return { x, y: y + spread * width * normal(), z: z + spread * width * normal(), width };
  };
  for (let i = 0; i < STRETCHES; i++) {
    const strength = table[4 * i + 3], whole = (STRETCH / 1000) * strength ** 0.6;
    for (let k = 0; k < 3; k++) {
      const x = (i + (k + 0.5) / 3) * STRETCH, [y, z, width] = trailLine(table, x);
      add({ x, y, z, along: STRETCH / 5, across: 0.65 * width, weight: 0.07 * whole });
    }
    const shares = Array.from({ length: 12 }, () => 0.04 + random() ** 4);
    const all = shares.reduce((sum, share) => sum + share, 0);
    for (const share of shares) {
      const { x, y, z } = near(i, 0.45), radius = 5 + 30 * random() ** 2;
      add({ x, y, z, along: radius, across: radius, halo: 0.4, weight: (0.65 * whole * share) / all });
    }
    for (let k = 0; k < 3; k++) {
      const { x, y, z, width } = near(i, 0.5), lean = () => (0.5 * width * (random() - 0.5)) / 600;
      add({ x, y, z, along: 150 + 350 * random(), across: 6 + 12 * random(), slant: [lean(), lean()], weight: 0.05 * whole });
    }
    const n = (STRETCHES + i) * 4, size = table[n + 3], power = table[(2 * STRETCHES + i) * 4];
    for (let k = 0; k < 6; k++) {
      const radius = 4 + 0.07 * size * random();
      add({
        x: table[n] + 0.45 * size * normal(), y: table[n + 1] + 0.45 * size * normal(), z: table[n + 2] + 0.45 * size * normal(),
        along: radius, across: radius, halo: 0.35, weight: (0.6 * power ** 0.7 * (size / 300) * (0.3 + random())) / 6,
        older: -0.05,
      });
    }
  }
  return groups;
}

/** Cells of the same sizes as the galaxies' stars (starCells.ts). */
const CAPACITY = 192;
/** Stars of one level in a group of weight 1: the larger the cells, the brighter and fewer. */
const starsOf = (size: number) => Math.min(1500, 2800 * (8 / size) ** 0.52);

/** Imagined stars of the trail, in light-years from halfway along it, as from any home's middle. Numbers as starCells.ts has them. */
export function trailCells(seed: number, axes: TrailShape['axes']): CellSource {
  const groups = trailGroups(trailTable(seed), seed);
  return {
    sizes: STAR_SIZES, capacity: CAPACITY,
    fill({ level, x, y, z }, into) {
      const size = STAR_SIZES[level], centre: Vec3 = [(x + 0.5) * size, (y + 0.5) * size, (z + 0.5) * size];
      const [fromMiddle, v, w] = axes.map((axis) => dot(centre, axis)), u = fromMiddle + TRAIL_LENGTH / 2;
      // Most cells are nowhere near: the line stays within 3,000 of the x axis, and its stars within three half-widths.
      const reach = 0.87 * size;
      if (u < -reach - 2000 || u > TRAIL_LENGTH + reach + 4000 || Math.hypot(v, w) > reach + 9000) return;
      const found: number[] = [];
      groups.forEach((group, g) => {
        const wide = FAR * (group.halo ? HALO : 1), long = wide * group.along;
        if (Math.abs(u - group.x) > reach + long) return;
        const drift = long * Math.hypot(...group.slant);
        if (Math.hypot(v - group.y, w - group.z) > reach + wide * group.across + drift) return;
        // Every group has its own numbers on every level, so a star is the same from any cell, and in one cell only.
        const random = seededRandom(mixSeed(seed, level, g));
        const count = group.weight * starsOf(size), room = Math.floor(count) + (random() < count % 1 ? 1 : 0);
        for (let i = 0; i < room; i++) {
          const spread = random() < group.halo ? HALO : 1;
          const r1 = spread * Math.min(FAR, Math.sqrt(-2 * Math.log(1 - random()))), t1 = 2 * Math.PI * random();
          const r2 = spread * Math.min(FAR, Math.sqrt(-2 * Math.log(1 - random()))), t2 = 2 * Math.PI * random();
          const bright = random(), heat = random(), own = random();
          const step = r1 * Math.cos(t1) * group.along;
          const at = group.x + step;
          const py = group.y + group.slant[0] * step + r1 * Math.sin(t1) * group.across;
          const pz = group.z + group.slant[1] * step + r2 * Math.cos(t2) * group.across;
          const along = at - TRAIL_LENGTH / 2;
          const a = (axes[0][0] * along + axes[1][0] * py + axes[2][0] * pz) / size - x;
          const b = (axes[0][1] * along + axes[1][1] * py + axes[2][1] * pz) / size - y;
          const c = (axes[0][2] * along + axes[1][2] * py + axes[2][2] * pz) / size - z;
          if (a < 0 || a >= 1 || b < 0 || b >= 1 || c < 0 || c >= 1) continue;
          // Each level covers a factor of 4 in brightness, so together they form one smooth range.
          const luminosity = size * size * (1 - bright * 0.875) ** (-1 / 1.5);
          // Young and blue near the tip, orange towards the galaxy, and a few red and golden giants among them.
          const age = Math.max(0, at / TRAIL_LENGTH + group.older);
          const colour = heat < 0.09 ? 3 * heat : Math.max(0, Math.min(1, 1.03 - 0.3 * (1 - heat) ** 2 - 1.3 * Math.max(0, age - 0.1)));
          found.push(a, b, c, luminosity, colour, own);
        }
      });
      // A crowded cell is thinned evenly, from every group alike.
      const all = found.length / 6, kept = Math.min(CAPACITY, all);
      for (let i = 0; i < kept; i++) {
        const n = 6 * Math.floor((i * all) / kept);
        for (let k = 0; k < 6; k++) into[8 * i + k] = found[n + k];
      }
    },
  };
}

/** Light-years of room at least, so that a flight along the trail takes a minute or two, not an hour or a second. */
const ROOM = 2000;

/** Light-years to the middle line, and its half-width there. centre: halfway along it. */
function fromLine({ table, axes }: TrailShape, centre: Position, at: Position): [distance: number, width: number] {
  const [x, y, z] = axes.map((axis) => dot(displacement(centre, at), axis) / LIGHT_YEAR);
  const along = x + TRAIL_LENGTH / 2, on = Math.min(TRAIL_LENGTH, Math.max(0, along));
  const [ly, lz, width] = trailLine(table, on);
  return [Math.hypot(along - on, y - ly, z - lz), width];
}

/** Metres of room that set the pace of flight: to the middle line, less its half-width. */
export function trailRoom(trail: TrailShape, centre: Position, at: Position): number {
  const [distance, width] = fromLine(trail, centre, at);
  return Math.max(distance - width, ROOM) * LIGHT_YEAR;
}

// Van Dokkum et al. (2023, ApJ 946, L50): 02h41m45.4s, -08d20m55s, redshift 0.964, which is 3.3 Gpc away now.
const DISTANCE = 3300; // megaparsecs
const sight = celestial((2 + 41 / 60 + 45.4 / 3600) * 15, -(8 + 20 / 60 + 55 / 3600));
const holeAt = add(sunInUniverse, scale(sight, DISTANCE));
// The trail lies mostly across the line of sight, its tip 30 degrees towards us. Which way across is free to choose.
const TOWARDS_US = Math.PI / 6;
/** The way the hole moves. */
const onward = add(scale(sidesOf(sight)[0], Math.cos(TOWARDS_US)), scale(sight, -Math.sin(TOWARDS_US)));
const back = scale(onward, -1);
/** At right angles to the trail and to the line of sight: seen from above this, the trail shows its length. */
const above = scale(cross(sight, onward), 1 / Math.cos(TOWARDS_US));
const axes = [back, above, cross(back, above)] as const;
export const trailShape: TrailShape = { table: trailTable(SEED), axes };

const trailFrame = createFrame('trail', LIGHT_YEAR, 4e5, { frame: universe, offset: holeAt });
const system = createFrame('system', AU, 1e6, { frame: trailFrame, offset: [0, 0, 0] });
const nearHole = createFrame('local', KM, 1e12, { frame: system, offset: [0, 0, 0] });

const SOLAR_MASSES = 2e7;

export const rbh1: Place = {
  name: 'RBH-1', aliases: ['runaway black hole', 'runaway'], origin: 'handcrafted',
  position: { frame: nearHole, offset: [0, 0, 0] }, radius: horizonRadiusMetres(SOLAR_MASSES), closest: 1.6, axis: onward,
  // Ahead of it, looking back past it at its trail, and a little aside, so that its ring is uneven.
  arrival: { distance: 16, elevation: 1.56, above: true },
  about: 'Thought to be a black hole of 20 million Suns leaving its galaxy at 950 km/s. Disputed. The close view is imagined.',
  blackHole: {
    solarMasses: SOLAR_MASSES, discInner: INNERMOST_STABLE_ORBIT, discOuter: INNERMOST_STABLE_ORBIT, discThickness: 0,
    temperature: 0, brightness: 0, dopplerStrength: 0, timeScale: 1, bare: true,
  },
};

export const runawayTrail: Place = {
  name: 'The runaway trail', aliases: ['RBH-1 trail'], origin: 'handcrafted',
  position: { frame: trailFrame, offset: scale(back, TRAIL_LENGTH / 2) }, radius: (TRAIL_LENGTH / 2) * LIGHT_YEAR, closest: 0,
  axis: above, arrival: { distance: 1.5, elevation: 0.9 }, trail: trailShape,
  about: 'Measured: a line 200,000 light-years long, seen as 8 billion years ago. Some read it as a galaxy. Stars are imagined.',
};

const galaxyShape: GalaxyShape = { seed: 11, arms: 1, pitch: 0.9, turn: 1.3, disc: 0.12, thickness: 0.09, bulge: 0.1, bar: 0 };
const end = trailLine(trailShape.table, TRAIL_LENGTH);

export const leftGalaxy: Place & { readonly galaxy: GalaxyShape } = {
  name: 'The galaxy it left', aliases: ['RBH-1 galaxy'], origin: 'handcrafted',
  position: {
    frame: trailFrame,
    offset: add(add(scale(back, TRAIL_LENGTH + 4000), scale(axes[1], end[0] + 2300)), scale(axes[2], end[1] - 1100)),
  },
  radius: 8500 * LIGHT_YEAR, closest: 0, axis: above, arrival: { distance: 3, elevation: 0.75 }, galaxy: galaxyShape,
  about: 'The galaxy the black hole is thought to have left, 10.8 billion light-years away now. Its shape is imagined.',
};

export const runawayPlaces: readonly Place[] = [rbh1, runawayTrail, leftGalaxy];

/** Light-years from the line past which no star of it can be seen: its width, and the brightest in the largest cells. */
const SEEN = 2 * STAR_SIZES[STAR_SIZES.length - 1] + 9000;
const distanceTo = (at: Position) => fromLine(trailShape, runawayTrail.position, at)[0];

/** The trail's stars. Their places are measured from halfway along it. */
export const runawayHome: Home = {
  key: KEY, place: runawayTrail,
  recipe: { kind: 'trail', key: KEY, settings: [SEED, axes] },
  // As a galaxy's: distance over size.
  nearness: (at) => distanceTo(at) / (TRAIL_LENGTH / 2),
  inReach: (at) => distanceTo(at) < SEEN,
};
