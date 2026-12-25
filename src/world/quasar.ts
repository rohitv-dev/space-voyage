/**
 * 3C 273: the first quasar known. Measured: its place in the sky, its distance (redshift 0.158, 640 megaparsecs now),
 * the hole's mass (260 million Suns, GRAVITY 2018; others find up to a billion), a jet about 200,000 light-years long with
 * only one side seen, and the large elliptical galaxy around it. Imagined: the disc, which nobody has seen close up,
 * the jet's knots and threads, and the galaxy's stars.
 */
import { horizonRadiusMetres, INNERMOST_STABLE_ORBIT } from '../physics/orbits';
import { createFrame } from '../space/frames';
import { AU, KM, LIGHT_YEAR } from '../space/units';
import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { celestial, sidesOf } from './directions';
import type { GalaxyShape } from './galaxyShape';
import type { Precession } from './precession';
import { seededRandom } from './random';
import type { Place } from './types';
import { sunInUniverse, universe } from './universe';

const RIGHT_ASCENSION = (12 + 29 / 60 + 6.7 / 3600) * 15, DECLINATION = 2 + 3 / 60 + 9 / 3600;
const DISTANCE = 640; // megaparsecs
const sight = celestial(RIGHT_ASCENSION, DECLINATION);
const across = (v: Vec3) => normalize(sub(v, scale(sight, dot(v, sight))));
// On the sky the jet runs to the south-west, 222 degrees from north through east. It points roughly towards us; by how
// much is not well known, so this angle is chosen.
const north = across(celestial(0, 90)), east = cross(north, sight);
const POSITION_ANGLE = (222 * Math.PI) / 180, FROM_SIGHT = (35 * Math.PI) / 180;
const aside = add(scale(north, Math.cos(POSITION_ANGLE)), scale(east, Math.sin(POSITION_ANGLE)));
/** The way of the jet that is seen, and the pole of the disc. */
const axis = add(scale(sight, -Math.cos(FROM_SIGHT)), scale(aside, Math.sin(FROM_SIGHT)));

/** The hole's and the jet's own directions: y along the jet, so that the disc lies in the xz plane. */
const x = sidesOf(axis)[0];
export const quasarAxes: readonly [Vec3, Vec3, Vec3] = [x, axis, cross(x, axis)];

const frame = createFrame('quasar', LIGHT_YEAR, 4e5, { frame: universe, offset: add(sunInUniverse, scale(sight, DISTANCE)) });
const system = createFrame('system', AU, 1e6, { frame, offset: [0, 0, 0] });
const nearHole = createFrame('local', KM, 1e12, { frame: system, offset: [0, 0, 0] });

const SOLAR_MASSES = 2.6e8;

export const quasar = {
  name: '3C 273', aliases: ['quasar'], origin: 'handcrafted',
  position: { frame: nearHole, offset: [0, 0, 0] }, radius: horizonRadiusMetres(SOLAR_MASSES), closest: 1.6, axis,
  arrival: { distance: 36, elevation: 0.24 },
  about: 'A quasar 2.1 billion light-years away: gas falling into a hole of about 260 million Suns. The disc and the stars round it are imagined.',
  blackHole: {
    solarMasses: SOLAR_MASSES, discInner: INNERMOST_STABLE_ORBIT, discOuter: 14, discThickness: 0.06,
    temperature: 1, brightness: 0.8, dopplerStrength: 2,
    timeScale: 4800, // the hole is 60 times Sagittarius A*, so this makes its gas seem as quick
  },
} as const satisfies Place;

// Nearly all bulge, so no lanes of dust or young stars. Faint beside what shines in its middle.
const galaxyShape: GalaxyShape = { seed: 27, arms: 0, pitch: 0.3, turn: 0, disc: 0.015, thickness: 0.1, bulge: 0.2, bar: 0, glow: 0.45 };

export const quasarGalaxy: Place & { readonly galaxy: GalaxyShape } = {
  name: 'The galaxy of 3C 273', aliases: ['3C 273 galaxy'], origin: 'handcrafted', position: { frame, offset: [0, 0, 0] },
  radius: 80000 * LIGHT_YEAR, closest: 0, axis: north, arrival: { distance: 2.2, elevation: 0.3 }, galaxy: galaxyShape, heart: quasar,
  about: 'The large elliptical galaxy around the quasar 3C 273. Its shape and stars are imagined.',
};

export const quasarPlaces: readonly Place[] = [quasar, quasarGalaxy];

/** A jet of thin light, both ways along the y of its axes. */
export interface Jet {
  readonly axes: readonly [Vec3, Vec3, Vec3];
  /** Light-years, each way. */
  readonly length: number;
  /** Half-width divided by the distance from the hole. */
  readonly opening: number;
  /** Speed of its gas, as a share of light's. */
  readonly speed: number;
  readonly strength: number;
  readonly seed: number;
  /** As jetKnots gives them, if not by the seed. */
  readonly knots?: Float32Array<ArrayBuffer>;
  /** Over its own violet-blue. */
  readonly tint?: Vec3;
  /** 0..1, how much of its light is gone by its end. */
  readonly fade?: number;
  /** Too faint to see from outside its galaxy. */
  readonly inside?: boolean;
  /** 0..1, how much of its light is held back at its root, which is then faint and bluish about the hole. */
  readonly hush?: number;
  /** Over the light of the side that leaves along -y. */
  readonly back?: number;
  /** Times as strong seen from far off, where it is a thin line against its galaxy. */
  readonly shine?: number;
  /** It swings round a cone and draws corkscrews (precession.ts). Then only length, opening, speed and strength count. */
  readonly precession?: Precession;
}

export const quasarJet: Jet = { axes: quasarAxes, length: 200000, opening: 0.0055, speed: 0.6, strength: 0.095, seed: 273 };

export const KNOTS = 12;

/**
 * A SUGGESTION, shown only with ?jet2 in the address: the jet's knots where they are measured, instead of the imagined
 * ones. From Jester et al. 2005 (arXiv astro-ph/0410520), its table by knot: arcseconds from the core along position
 * angle 222, and to which side of that line (+ north, - south). The length is taken to end at 23 arcseconds, so only the
 * shares along it are measured; the size and brightness of each were chosen by eye, and how far aside it sits.
 */
export const JET_END = 23;
/** Name, arcseconds out, arcseconds aside, size in half-widths, strength. */
export const MEASURED_KNOTS = [
  ['A', 13.0, 0, 1.1, 2.6], ['B1', 14.2, 0.1, 1, 1.2], ['B2', 15.2, -0.1, 0.8, 1.6], ['B3', 15.6, -0.1, 0.8, 1.4],
  ['C1', 16.8, 0.1, 1, 1.9], ['C2', 17.7, 0, 1, 1.6], ['D1', 18.9, 0.1, 1, 1.4], ['D2', 19.8, -0.2, 0.9, 1.9],
  ['H3', 20.2, -0.3, 0.8, 1.5], ['H2', 21.3, 0, 1.3, 2.8], ['H1', 22.1, -0.2, 0.9, 1],
] as const;

function measuredKnots(): Float32Array<ArrayBuffer> {
  const knots = new Float32Array(KNOTS * 4);
  // North of the line, on the sky.
  const northward = add(scale(north, Math.sin(POSITION_ANGLE - Math.PI)), scale(east, -Math.cos(POSITION_ANGLE - Math.PI)));
  const [x, , z] = quasarAxes;
  MEASURED_KNOTS.forEach(([, out, aside, size, strength], i) => {
    // The shader sets every knot a little off the middle: one on the line goes towards us, where it cannot be told.
    const way = aside ? scale(northward, Math.sign(aside)) : scale(sight, -1);
    knots.set([out / JET_END, size, strength, Math.atan2(dot(way, z), dot(way, x))], i * 4);
  });
  return knots;
}

export const measuredQuasarJet: Jet = { ...quasarJet, knots: measuredKnots() };

/** Four numbers for each knot: its share of the length, its size in half-widths, its strength, and its way off the middle. */
export function jetKnots(seed: number): Float32Array<ArrayBuffer> {
  const knots = new Float32Array(KNOTS * 4), random = seededRandom(seed);
  for (let i = 0; i < KNOTS; i++) {
    // Two faint ones further in; the others crowd the outer half, as pictures show.
    const inner = i < 2;
    const at = inner ? 0.14 + 0.2 * i + 0.08 * random() : 0.47 + 0.5 * ((i - 2 + 0.7 * random()) / (KNOTS - 2));
    knots.set([at, 0.7 + 0.6 * random(), inner ? 0.3 : 0.6 + 1.8 * random() ** 2, 2 * Math.PI * random()], i * 4);
  }
  knots[6 * 4 + 1] = 1.3;
  knots[6 * 4 + 2] = 3.2; // one outshines the rest, as in M87's jet
  return knots;
}
