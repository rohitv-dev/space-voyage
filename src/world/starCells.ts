import { dot, type Vec3 } from '../space/vec3';
import { knownShare, type Completeness } from './brightness';
import type { Cell, CellSource } from './cells';
import { densityParts, type GalaxyShape } from './galaxyShape';
import { mixSeed, seededRandom } from './random';
import { inGap, type Gap } from './surveys';

/** Stars per cubic light-year near the Sun. This one is real. */
const LOCAL_DENSITY = 0.004;
const CAPACITY = 192;
/** Share of the tries that are kept near the Sun. The centre keeps all of them. */
const CROWD = 0.6;
/** Cell sizes in light-years, smallest first. The real stars are sorted by brightness into the same. */
export const STAR_SIZES: readonly number[] = Array.from({ length: 13 }, (_, i) => 8 * 2 ** i);

export interface GalaxyAxes { readonly x: Vec3; readonly y: Vec3; readonly z: Vec3; readonly radius: number }
/** What differs from one galaxy to another, besides its shape. */
export interface StarRules {
  /** The density of the shape at which stars are as close together as near the Sun, in a galaxy of the Milky Way's size. */
  readonly crowding: number;
  /** Where no star may be put. */
  readonly gaps?: readonly Gap[];
  /** Where the Sun is, and how complete the real stars are as seen from there. */
  readonly sun?: Vec3;
  readonly known?: Completeness;
  /** Old stars are orange and young ones blue, by where they are. Without it any colour is as likely. */
  readonly colours?: 'byPlace';
}

/** The Milky Way's size and thicknesses, against which other galaxies are measured. */
const RADIUS = 52000, THICKNESS = 0.012, BULGE = 0.045;
/** Thicker discs with arms than this are those of dwarfs. */
const DWARF = 0.03;

/**
 * Imagined stars of a galaxy, in light-years from its centre. Numbers per star: place, brightness at one light-year,
 * heat (0 orange .. 1 blue), seed.
 *
 * The share of the stars that is known from the Sun is left out, so that real and imagined together are as many as
 * there should be.
 */
export function starCells(seed: number, shape: GalaxyShape, axes: GalaxyAxes, rules: StarRules): CellSource {
  const { crowding, gaps = [], sun = [0, 0, 0], known, colours } = rules;
  const sizes = STAR_SIZES;
  return {
    sizes, capacity: CAPACITY,
    fill({ level, x, y, z }: Cell, into) {
      const size = sizes[level], random = seededRandom(mixSeed(seed, level, x, y, z));
      const real = LOCAL_DENSITY * size ** 3; // as many as really fit near the Sun
      const tries = Math.min(CAPACITY * 1.6, real / CROWD), room = Math.floor(tries) + (random() < tries % 1 ? 1 : 0);
      let kept = 0, placed = 0; // placed counts those left out near the Sun too, so that the rest stay as they are
      for (let i = 0; i < room && placed < CAPACITY; i++) {
        const a = random(), b = random(), c = random(), chance = random(), bright = random(), heat = random(), own = random();
        const p: Vec3 = [(x + a) * size, (y + b) * size, (z + c) * size];
        const [disc, bulge, arm, fresh] = densityParts(shape, dot(p, axes.x) / axes.radius, dot(p, axes.y) / axes.radius, dot(p, axes.z) / axes.radius);
        // The glow is as bright for its area whatever the galaxy's size, so a smaller one has its stars closer together.
        // It also spreads the disc over its thickness and the bulge over its size. All of this is 1 for the Milky Way.
        const flat = disc / (shape.thickness / THICKNESS), middle = bulge / (shape.bulge / BULGE);
        const crowd = (flat + middle) * (RADIUS / axes.radius) / crowding;
        if (chance > CROWD * crowd || inGap(gaps, ...p)) continue;
        // Each level covers a factor of 4 in brightness, so together they form one smooth range.
        const luminosity = size * size * (1 - bright * 0.875) ** (-1 / 1.5);
        placed++;
        const seen = luminosity / ((p[0] - sun[0]) ** 2 + (p[1] - sun[1]) ** 2 + (p[2] - sun[2]) ** 2);
        // Decided by a number made from the star's own, which takes nothing from the sequence.
        if (known && mixSeed(Math.floor(own * 4294967296)) / 4294967296 < knownShare(seen, known)) continue;
        // The same random number either way, so that a star's place does not depend on its colour.
        const colour = colours ? heat ** ageOf(shape, flat, middle, arm, fresh) : heat;
        into.set([a, b, c, luminosity, colour, own], kept++ * 8);
      }
    },
  };
}

/** The power that heat is raised to: the higher, the more orange. Old light is in bulges and round galaxies. */
export function ageOf(shape: GalaxyShape, flat: number, middle: number, arm: number, fresh: number): number {
  if (!shape.arms && !shape.ring) return 2.6;
  const newest = shape.thickness > DWARF ? 0.8 : 1.3 + (0.55 - 1.3) * arm;
  const young = newest * fresh + 2.6 * (1 - fresh);
  return young + (2.6 - young) * (middle / (flat + middle || 1));
}
