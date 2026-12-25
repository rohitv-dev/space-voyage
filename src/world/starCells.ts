import { add, dot, scale, type Vec3 } from '../space/vec3';
import { sidesOf } from './directions';
import { knownShare, type Completeness } from './brightness';
import type { Cell, CellSource } from './cells';
import { densityParts, type GalaxyShape } from './galaxyShape';
import { NUCLEUS, type DiscPlane } from './nucleus';
import { mixSeed, seededRandom } from './random';
import { inGap, type Gap } from './surveys';

/** Stars per cubic light-year near the Sun. This one is real. */
const LOCAL_DENSITY = 0.004;
const CAPACITY = 192;
/** Share of the tries that are kept near the Sun. The centre keeps all of them. */
const CROWD = 0.6;
/**
 * The crowd at the centre of a galaxy with a black hole: stars added to each cell of each size that touches it, as far as
 * there is room. All chosen. nearest: light-years from the centre at least. glare: a star's luminosity is at most about
 * this times its distance from the centre squared (up to 4 times more, as they differ), so that from the hole none is much
 * brighter than the brightest stars of our own sky.
 */
const CUSP = { stars: 90, nearest: 0.02, glare: 250, salt: 0x6375 };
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
  /** Stars crowd towards the centre, as round a giant black hole. */
  readonly cusp?: true;
  /** A thin disc of blue stars round that hole (nucleus.ts). */
  readonly disc?: DiscPlane;
}

/** The Milky Way's size and thicknesses, against which other galaxies are measured. */
const RADIUS = 52000, THICKNESS = 0.012, BULGE = 0.045;
/** Thicker discs with arms than this are those of dwarfs. */
const DWARF = 0.03;

/** The shape's density at a point, as parts, and the stars' own share of it in the disc and the middle. */
export const partsOf = (shape: GalaxyShape, axes: GalaxyAxes) => (p: Vec3) => {
  const [disc, bulge, arm, fresh] = densityParts(shape, dot(p, axes.x) / axes.radius, dot(p, axes.y) / axes.radius, dot(p, axes.z) / axes.radius);
  // The glow is as bright for its area whatever the galaxy's size, so a smaller one has its stars closer together.
  // It also spreads the disc over its thickness and the bulge over its size. All of this is 1 for the Milky Way.
  return { flat: disc / (shape.thickness / THICKNESS), middle: bulge / (shape.bulge / BULGE), arm, fresh };
};

/** How close together the stars are there: 1 as near the Sun. */
export const crowdOf = ({ flat, middle }: { readonly flat: number; readonly middle: number }, { radius }: GalaxyAxes, crowding: number): number =>
  (flat + middle) * (RADIUS / radius) / crowding;

/**
 * Imagined stars of a galaxy, in light-years from its centre. Numbers per star: place, brightness at one light-year,
 * heat (0 orange .. 1 blue), seed.
 *
 * The share of the stars that is known from the Sun is left out, so that real and imagined together are as many as
 * there should be.
 */
export function starCells(seed: number, shape: GalaxyShape, axes: GalaxyAxes, rules: StarRules): CellSource {
  const { crowding, gaps = [], sun = [0, 0, 0], known, colours, cusp, disc } = rules;
  const sizes = STAR_SIZES, partsAt = partsOf(shape, axes);
  // The same random number either way, so that a star's place does not depend on its colour.
  const colourOf = (heat: number, { flat, middle, arm, fresh }: ReturnType<typeof partsAt>) =>
    (colours ? heat ** ageOf(shape, flat, middle, arm, fresh) : heat);
  // Each level covers a factor of 4 in brightness, so together they form one smooth range.
  const spread = (bright: number) => (1 - bright * 0.875) ** (-1 / 1.5);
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
        const parts = partsAt(p);
        const crowd = crowdOf(parts, axes, crowding);
        if (chance > CROWD * crowd || inGap(gaps, ...p)) continue;
        const luminosity = size * size * spread(bright);
        placed++;
        const seen = luminosity / ((p[0] - sun[0]) ** 2 + (p[1] - sun[1]) ** 2 + (p[2] - sun[2]) ** 2);
        // Decided by a number made from the star's own, which takes nothing from the sequence.
        if (known && mixSeed(Math.floor(own * 4294967296)) / 4294967296 < knownShare(seen, known)) continue;
        into.set([a, b, c, luminosity, colourOf(heat, parts), own], kept++ * 8);
      }
      if (!cusp || ![x, y, z].every((n) => n === 0 || n === -1)) return;
      // Numbers of their own, so that the stars above stay as they are.
      const more = seededRandom(mixSeed(seed, level, x, y, z, CUSP.salt));
      for (let i = 0; i < CUSP.stars && kept < CAPACITY; i++) {
        const up = more(), around = (more() * Math.PI) / 2, u = more(), bright = more(), heat = more(), own = more();
        // Any way into this cell's eighth of the sky, and ever more of them the nearer the centre.
        const off = CUSP.nearest + (size - CUSP.nearest) * u * u, flat = Math.sqrt(1 - up * up);
        const p: Vec3 = [
          (x ? -off : off) * flat * Math.cos(around), (y ? -off : off) * flat * Math.sin(around), (z ? -off : off) * up,
        ];
        const luminosity = Math.min(size * size, CUSP.glare * off * off) * spread(bright);
        into.set([p[0] / size - x, p[1] / size - y, p[2] / size - z, luminosity, colourOf(heat, partsAt(p)), own], kept++ * 8);
      }
      const { levels, faint } = NUCLEUS.stars;
      if (!disc || level >= levels) return;
      // The whole disc, the same for each of the smallest cells, which keep their own part of it, of their size's turn.
      const flat = seededRandom(mixSeed(seed, CUSP.salt, NUCLEUS.stars.count));
      const [first, second] = sidesOf(disc.normal);
      for (let i = 0; i < NUCLEUS.stars.count; i++) {
        const u = flat(), around = flat() * 2 * Math.PI, lift = flat() + flat() - 1, bright = flat(), heat = flat(), own = flat();
        const r = CUSP.nearest + (NUCLEUS.stars.end - CUSP.nearest) * u ** 1.2, up = lift * NUCLEUS.disc.inner.flare * r;
        const p = add(scale(disc.normal, up), add(scale(first, r * Math.cos(around)), scale(second, r * Math.sin(around))));
        if (i % levels !== level || kept >= CAPACITY || Math.floor(p[0] / size) !== x || Math.floor(p[1] / size) !== y || Math.floor(p[2] / size) !== z) continue;
        // Mostly faint, a few up to the limit.
        const luminosity = Math.min(size * size, CUSP.glare * dot(p, p)) * (faint + (1 - faint) * bright ** 10);
        const blue = NUCLEUS.stars.heat + (1 - NUCLEUS.stars.heat) * heat;
        into.set([p[0] / size - x, p[1] / size - y, p[2] / size - z, luminosity, blue, own], kept++ * 8);
      }
    },
  };
}

/** The power that heat is raised to: the higher, the more orange. Old light is in bulges and round galaxies. */
export function ageOf(shape: GalaxyShape, flat: number, middle: number, arm: number, fresh: number): number {
  if (!shape.arms && !shape.ring && !shape.wheel) return 2.6;
  const newest = shape.thickness > DWARF ? 0.8 : 1.3 + (0.55 - 1.3) * arm;
  const young = newest * fresh + 2.6 * (1 - fresh);
  return young + (2.6 - young) * (middle / (flat + middle || 1));
}
