/**
 * Perseus A (NGC 1275): the galaxy at the middle of the Perseus cluster, wrapped in a web of thin red threads of glowing
 * gas. The galaxy itself is the catalogue's, where it stands: only the threads are added here, and they are no place of
 * their own. Measured: threads up to 20,000 light-years long (NASA, on Hubble's picture heic0817a), a web about 80 by 50
 * kiloparsecs, its outer threads reaching some 50 (arXiv 2311.16247), and two bubbles blown by its hole (Chandra).
 * IMAGINED: every thread's course, which in depth is not known well enough to copy, its brightness and width (drawn
 * several times wider than the 200 light-years measured, or it could not be seen) and the faint haze. They are laid out
 * by eye as heic0817a shows them from the Sun.
 */
import { MEGAPARSEC, LIGHT_YEAR, PARSEC } from '../space/units';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { luminosityOf } from './brightness';
import { celestial } from './directions';
import { nebulaRadius, setNebula, type NebulaShape } from './nebula';
import { seededRandom } from './random';
import type { Nebulous } from './types';
import { sunInUniverse, universe } from './universe';

/** From the Sun, in megaparsecs: the catalogue's (tests/nebula.test.ts holds them together). */
const FROM_SUN: Vec3 = [-38.94911193847656, 19.949384689331055, 58.9897346496582];
/** The unit of the web's lengths. */
const SIZE_PARSECS = 40000;
/** Points of one thread. */
export const KNOTS = 9;

/** A thread: its points, in sizes, and how bright it is at each, 0..1. x to the right and y up as seen from the Sun. */
export type Thread = readonly (readonly [number, number, number, number])[];

/**
 * The groups of threads that run out from the middle: the way in the picture in degrees (0 right, 90 up), how many, and
 * from and to how far out they reach.
 */
const SPOKES = [
  [85, 4, 0.2, 1.2], [52, 4, 0.15, 1.05], [8, 2, 0.2, 0.75], [-42, 4, 0.25, 1.1], [-100, 3, 0.3, 1], [-138, 4, 0.3, 1.15],
  [168, 2, 0.15, 0.65], [128, 2, 0.15, 0.55],
] as const;
/** The two bubbles, which threads wrap: middle and radius. */
const BUBBLES = [[[-0.24, 0.26, 0.05], 0.21], [[0.07, -0.4, -0.05], 0.22]] as const;

function threads(): Thread[] {
  const random = seededRandom(1275), between = (a: number, b: number) => a + (b - a) * random();
  const ball = (): Vec3 => normalize([random() - 0.5, random() - 0.5, random() - 0.5]);
  const made: Thread[] = [];
  /** Walks from a point, turning a little at a time, and fades towards its end. */
  const walk = (start: Vec3, way: Vec3, long: number, curl: number, bright: number) => {
    let at = start, heading = normalize(way);
    const bend = ball();
    made.push(Array.from({ length: KNOTS }, (_, i) => {
      if (i) {
        // One way for a stretch and then the other, so that it snakes.
        const sway = Math.sin(i * 1.6 + 6 * bend[0]);
        heading = normalize(add(heading, add(scale(bend, 1.3 * curl * sway), scale(ball(), 1.3 * curl))));
        at = add(at, scale(heading, long / (KNOTS - 1)));
      }
      const u = i / (KNOTS - 1);
      // Broken: some stretches are all but gone.
      return [at[0], at[1], at[2], bright * between(0.25, 1) * (1 - 0.8 * u * u)] as const;
    }));
  };
  for (const [angle, count, from, to] of SPOKES) {
    const lean = between(-0.6, 0.6);
    for (let i = 0; i < count; i++) {
      const a = ((angle + between(-16, 16)) * Math.PI) / 180;
      const way = normalize([Math.cos(a), Math.sin(a), lean + between(-0.25, 0.25)]);
      const start = from * between(0.8, 1.8);
      walk(scale(way, start), way, (to - start) * between(0.6, 1.1), 0.36, between(0.3, 1));
      // Most have a branch that leaves them half-way.
      if (random() < 0.5) {
        const [x, y, z] = made[made.length - 1][3 + Math.floor(3 * random())];
        walk([x, y, z], add(way, scale(ball(), 1.6)), between(0.12, 0.35), 0.5, between(0.25, 0.6));
      }
    }
  }
  // Short tangled ones near the middle, more on the upper side.
  for (let i = 0; i < 12; i++) {
    const way = normalize(add(ball(), [0, 0.35, 0]));
    walk(scale(way, between(0.08, 0.3)), add(ball(), way), between(0.14, 0.32), 0.55, between(0.5, 1));
  }
  // Arcs round the far sides of the bubbles.
  for (const [middle, radius] of BUBBLES) {
    const out = normalize(middle as unknown as Vec3);
    for (let i = 0; i < 3; i++) {
      const across = normalize(cross(out, add(ball(), [0, 0, 1.5])));
      const reach = radius * between(0.95, 1.2), bright = between(0.4, 0.75);
      made.push(Array.from({ length: KNOTS }, (_, k) => {
        const a = (k / (KNOTS - 1) - 0.5) * between(3.3, 3.6);
        const p = add(middle as unknown as Vec3, scale(add(scale(out, Math.cos(a)), scale(across, Math.sin(a))), reach * between(0.93, 1.07)));
        return [p[0], p[1], p[2], bright * between(0.3, 1)] as const;
      }));
    }
  }
  return made;
}
export const THREADS: readonly Thread[] = threads();

/**
 * form 'threads', lengths in sizes of 40 kiloparsecs. numbers: a thread's half-width and light, the haze's light and
 * how far it reaches.
 * tints: the inner threads, the outer ones, the haze, unused, the halo.
 */
export const WEB: NebulaShape = {
  form: 'threads', size: (SIZE_PARSECS * PARSEC) / LIGHT_YEAR, bound: 1.35, seed: 1275,
  numbers: [[0.0022, 0.55, 0.1, 0.6], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
  tints: [[1, 0.26, 0.15], [0.75, 0.07, 0.05], [0.42, 0.07, 0.05], [0, 0, 0], [0.34, 0.3, 0.75]],
  halo: { radius: 0.65, light: 0.01, core: 0.1, shine: 0 },
  // Never a point of its own: the galaxy has one.
  far: { colour: [1, 0.4, 0.3], luminosity: luminosityOf(0), reach: 0 },
};

function web(): Nebulous {
  const position = { frame: universe, offset: add(sunInUniverse, FROM_SUN) };
  const toSun = normalize(scale(FROM_SUN, -1));
  const pole = celestial(0, 90), up = normalize(sub(pole, scale(toSun, dot(pole, toSun))));
  // Right, up and towards home.
  const nebula = { ...setNebula(WEB, up), axes: [cross(up, toSun), up, toSun] as const };
  return {
    name: 'The threads of Perseus A', origin: 'handcrafted', position, radius: nebulaRadius(WEB), closest: 0, axis: up, nebula,
    arrival: { distance: 4, elevation: 0, way: toSun },
  };
}
/** The cloud round NGC 1275. Drawn (handcrafted.ts, nebulae), but not listed or picked: the galaxy is. */
export const perseusWeb = web();
/** How far off it is, for the tests. */
export const PERSEUS_METRES = length(FROM_SUN) * MEGAPARSEC;
/** What the galaxy's label adds. */
export const PERSEUS_ABOUT = 'Threads of glowing gas surround it: their reach is measured, their fine shape imagined.';
