/**
 * The black hole maker: from a galaxy and its lasting key (Home.key), always the same giant hole at its centre, or none.
 * A few holes are real; the rest are imagined, by rules from measurements.
 */
import { horizonRadiusMetres, INNERMOST_STABLE_ORBIT } from '../physics/orbits';
import { displacement } from '../space/frames';
import { MEGAPARSEC } from '../space/units';
import { add, cross, normalize, scale, type Vec3 } from '../space/vec3';
import { bareHole, PACE } from './blackHoles';
import { GALAXY_HOLE, roll } from './blueprints';
import { sidesOf, skyNorth } from './directions';
import { smooth } from '../space/smooth';
import { type GalaxyShape } from './galaxyShape';
import { WORLD_SEED } from './home';
import { sunPosition } from './handcrafted';
import { galaxyAxis } from './imagined';
import { FLOOR } from './nearest';
import { DISC_GALAXY, discPlane, discView, NUCLEUS } from './nucleus';
import type { Jet } from './quasar';
import { mixSeed, seededRandom } from './random';
import type { BlackHole, Place } from './types';
import { sunInUniverse, systemFrames, universe } from './universe';

const SALT = 0x686f; // chosen
/** An exponential ball of light of scale b has half its light, seen on the sky, within about this many b. */
const HALF_LIGHT = 2;
/** Shen and others 2003: half-light radius in kpc = factor * (core in Suns) ^ power. most: chosen. */
const SIZE = { factor: 2.88e-6, power: 0.56, most: 1e12 };
/** Kormendy & Ho 2013, eq. 10, with its scatter in dex. clip: chosen, in scatters. */
const MASS = { at: 0.49e9, core: 1e11, power: 1.16, scatter: 0.29, clip: 2 };
/** log10 of the core's mass from none with a hole to all. Chosen, within Miller 2015 and Greene 2020. */
const HAS = [8, 10] as const;
const FEEDING = 0.1; // Ho 2008: Seyferts 11%
/** The least mass, in Suns, of a hole that a rare roll gives. Chosen. */
const LEAST_RARE = 1e6;
/** Best and others 2005: rising as mass^2.5 to 30% at 5e11 Suns. Only round galaxies here. */
const JET = { most: 0.3, core: 5e11, power: 2.5 };
/**
 * The discs, all chosen. rate: how strongly the hole feeds, 0..1. ring: how far it is a heavy, weak one, seen as a
 * thick ring about a dark middle, as M87 is (all from HEAVY's upper mass in log10 Suns, none below its lower).
 * [a, b] runs from no feeding to the most, or between the two sizes that the seed picks from. Radii in horizon radii.
 * Up to a rate of 0.5 the gas is amber, washed to a dull grey-brown when hardly feeding and to warm white towards 0.5;
 * above, it is blue-white.
 */
const HEAVY = [9, 9.7] as const;
const DISC = {
  outer: [10, 14], thickness: [0.025, 0.06], temperature: [0.1, 0.9], brightness: [0.18, 0.8], doppler: 2,
  /** A disc that hardly feeds stops this much further out. */
  gap: 1.5,
  ring: { outer: 7, thickness: 0.2, brightness: 0.25, doppler: 3 },
} as const;
const DULL = { tint: [1, 0.86, 0.7], wash: 0.5, until: 0.15 } as const;
const WHITE = { tint: [1.15, 1, 0.8], wash: 0.75 } as const;
/** Colours of the glare, over its own blue-white. */
const GLARE = { amber: [1.4, 0.7, 0.25], white: [1.35, 1.05, 0.75], blue: [1, 1, 1], least: 0.03 } as const;

/**
 * The jets of the kind `jet`, along the hole's axis, so at right angles to its disc. Lengths in light-years, each way;
 * the rest as Jet (quasar.ts). Only M87's length and angle to our line of sight are measured (references.md of the
 * step: 4,000 light-years as seen, at 17.2 degrees, arXiv 1608.05063). All else is chosen.
 */
const M87_JET = {
  length: 13500, opening: 0.014, speed: 0.8, strength: 0.12, seed: 87, tint: [1.5, 2, 1.7] as Vec3, fade: 0.75,
  hush: 0.86, back: 0, shine: 26,
  // A chain of knots, the brightest in the first half: share of the length, size, strength, way off the middle.
  knots: new Float32Array([
    0.11, 0.8, 1.2, 1.0, 0.16, 0.9, 1.6, 4.0, 0.21, 0.7, 1.1, 2.2, 0.27, 1.0, 1.8, 5.3, 0.33, 0.8, 1.4, 0.4, 0.39, 1.2, 3.2, 3.1,
    0.44, 1.3, 2.8, 1.7, 0.49, 1.0, 2.0, 4.6, 0.57, 0.9, 1.0, 0.9, 0.66, 1.1, 0.8, 3.7, 0.76, 1.2, 0.6, 5.8, 0.87, 1.3, 0.4, 2.6,
  ]),
};
/**
 * A rare strong jet (GALAXY_HOLE), over an imagined one's: M87's width and knots, far less held back at its root, so
 * that it is bright from beside the disc, and slow enough not to lose its light seen from the side.
 */
const STRONG_JET = {
  opening: M87_JET.opening, knots: M87_JET.knots, tint: [1.6, 1.9, 1.8] as Vec3, hush: 0.2, speed: 0.5, shine: 14, soft: true,
};
/** Where a flight to a thick ring with a jet ends, above its disc: low enough to see the jet rise from the hole. */
const RISING = 0.7;
/**
 * M87's jet on the sky, in degrees from north through east. The jet's axis at -72 degrees, and 17.2 degrees from the line
 * of sight (Walker et al. 2018, arXiv 1802.06166).
 * fromSight: towards us by this much from the line of sight.
 */
const M87_SKY = { positionAngle: 288, fromSight: 17.2 };
/** Centaurus A: almost invisible to the eye, and so not in its galaxy's portrait. */
const CEN_A_JET: Omit<Jet, 'axes'> = {
  length: 5000, opening: 0.02, speed: 0.5, strength: 0.006, seed: 5128, tint: [1.8, 1.7, 1], fade: 0.5, inside: true,
};
/** Imagined: longer with the mass, as its square root from `length` at `mass` Suns, within [least, most]; [a, b] by the seed. */
const IMAGINED_JET = {
  length: 4000, mass: 1e8, least: 2000, most: 40000, vary: [0.7, 1.3], strength: [0.02, 0.045], opening: 0.01, speed: 0.6,
  tint: [1.7, 1.5, 1] as Vec3, fade: 0.4, hush: 0.86, shine: 8,
} as const;

export type HoleKind = 'quiet' | 'feeding' | 'jet';

/** The kinds that are drawn so far, and so become places. The others join once they are drawn. */
export const DRAWN: readonly HoleKind[] = ['quiet', 'feeding', 'jet'];

export interface Hole {
  readonly kind: HoleKind;
  /** The pole of its disc and the line of its jet. */
  readonly axis: Vec3;
  /** Where a flight to it ends, from it, if the side matters: to see the disc of stars round it. */
  readonly way?: Vec3;
  /** The mass is real; all else of the close view is imagined. */
  readonly measured: boolean;
  readonly blackHole: BlackHole;
  readonly jet?: Jet;
  /** The variant that an imagined one rolled, if not the usual (world/blueprints.ts), and its label. */
  readonly rare?: string;
  readonly about?: string;
}

/** y along the axis, as quasarAxes are, so that a disc lies in the xz plane and a jet runs along y. */
export function axesAlong(axis: Vec3): readonly [Vec3, Vec3, Vec3] {
  const x = sidesOf(axis)[0];
  return [x, axis, cross(x, axis)];
}

/** The way from a hole that points so on our sky. place: the galaxy it is in. */
function skyAxis({ position }: Place, { positionAngle, fromSight }: typeof M87_SKY): Vec3 {
  const sight = normalize(displacement({ frame: universe, offset: sunInUniverse }, position));
  const up = skyNorth(sight), east = cross(up, sight);
  const angle = (positionAngle * Math.PI) / 180, tilt = (fromSight * Math.PI) / 180;
  const aside = add(scale(up, Math.cos(angle)), scale(east, Math.sin(angle)));
  return add(scale(sight, -Math.cos(tilt)), scale(aside, Math.sin(tilt)));
}

/** A jet for a hole of the kind `jet`. own: a real one's. size, bright, seed: the seed's picks, 0..1. */
function jetOf(own: Real['jet'], axis: Vec3, solarMasses: number, size: number, bright: number, seed: number): Jet {
  const axes = axesAlong(axis);
  if (own) return { axes, ...own };
  const { length, mass, least, most, vary, strength, opening, speed, tint, fade, hush, shine } = IMAGINED_JET;
  return {
    axes, opening, speed, tint, fade, hush, shine, seed: Math.floor(seed * 1e6),
    length: Math.max(least, Math.min(most, length * Math.sqrt(solarMasses / mass) * between(vary, size))),
    strength: between(strength, bright),
  };
}

interface Real {
  readonly solarMasses: number;
  readonly kind: HoleKind;
  /** A set feeding rate, 0..1. */
  readonly rate?: number;
  /** Its own jet, and how that lies on the sky if not by the seed. */
  readonly jet?: Omit<Jet, 'axes'>;
  readonly sky?: typeof M87_SKY;
}

/** Real holes by catalogue key. */
const REAL: Readonly<Record<string, Real>> = {
  NGC0224: { solarMasses: 1.4e8, kind: 'quiet' }, // Andromeda, astro-ph/0509839
  NGC4486: { solarMasses: 6.5e9, kind: 'jet', rate: 0.05, jet: M87_JET, sky: M87_SKY }, // M87, arXiv 1906.11243; weak
  NGC5128: { solarMasses: 5.5e7, kind: 'jet', rate: 0.45, jet: CEN_A_JET }, // Centaurus A, arXiv 0812.1000; moderately bright
  NGC4594: { solarMasses: 6.6e8, kind: 'feeding', rate: 0 }, // the Sombrero, hardly feeding, arXiv 1107.1238
};

/** Real galaxies with no hole, by catalogue key, and what their labels say. M33: at most 1,500 Suns, astro-ph/0107135. */
export const NO_HOLE_FOUND: Readonly<Record<string, string>> = { NGC0598: 'No black hole has been found at its centre.' };

/** The Milky Way and the homes placed by hand have holes of their own, or lost them. */
const OWN = new Set(['', 'g:3c273', 'g:rbh1-galaxy']);

const between = ([from, to]: readonly [number, number], share: number) => from + (to - from) * share;

/** The mass of a galaxy's round core, in Suns, from how large its bulge is. */
export function coreMass({ radius, galaxy }: Place & { readonly galaxy: GalaxyShape }): number {
  const kpc = HALF_LIGHT * galaxy.bulge * (galaxy.size ?? 1) * (radius / (MEGAPARSEC / 1000));
  return Math.min(SIZE.most, (kpc / SIZE.factor) ** (1 / SIZE.power));
}

const mix = (a: Vec3, b: Vec3, share: number): Vec3 => [0, 1, 2].map((i) => between([a[i], b[i]], share)) as unknown as Vec3;

/** A disc from how strongly its hole feeds and how heavy it is. size and thick: the seed's picks, 0..1. */
function discOf(solarMasses: number, rate: number, size: number, thick: number) {
  const ring = smooth(...HEAVY, Math.log10(solarMasses)) * (1 - smooth(0, 0.3, rate));
  const hardly = (1 - smooth(0, DULL.until, rate)) * (1 - ring);
  const warm = rate > 0.5 ? 0 : smooth(DULL.until, 0.5, rate);
  const thin = between(DISC.thickness, smooth(0, 0.5, rate)) * (0.85 + 0.3 * thick);
  const wash = hardly > 0 ? DULL.wash * hardly : WHITE.wash * warm;
  return {
    discInner: INNERMOST_STABLE_ORBIT + DISC.gap * hardly,
    discOuter: between([between(DISC.outer, size), DISC.ring.outer], ring),
    discThickness: between([thin, DISC.ring.thickness], ring),
    temperature: between(DISC.temperature, rate),
    brightness: between(DISC.brightness, Math.sqrt(rate)) + DISC.ring.brightness * ring,
    dopplerStrength: between([DISC.doppler, DISC.ring.doppler], ring),
    galaxyLook: {
      tint: hardly > 0 ? DULL.tint : WHITE.tint, wash, glare: Math.max(GLARE.least, rate),
      glareTint: rate > 0.5 ? GLARE.blue : mix(GLARE.amber, GLARE.white, warm),
    },
  };
}

/** A rare hole's disc: its own width, and a colour that goes by its mass. */
function rareDisc(disc: BlackHole, { discOuter, temperature }: { discOuter: number; temperature: number }): BlackHole {
  const look = disc.galaxyLook!;
  return { ...disc, discOuter, temperature, galaxyLook: { ...look, glareTint: temperature > 0.5 ? GLARE.blue : GLARE.amber } };
}

/** A direction in the plane of a galaxy, at a turn 0..1 round it. */
function inPlane(pole: Vec3, turn: number): Vec3 {
  const x = sidesOf(pole)[0], z = cross(x, pole), angle = 2 * Math.PI * turn;
  return add(scale(x, Math.cos(angle)), scale(z, Math.sin(angle)));
}

/**
 * The giant hole at the centre of a galaxy, if it has one. key: the galaxy's Home.key. rolls: whether an imagined one
 * may be rare.
 */
export function holeOf(key: string, place: Place & { readonly galaxy: GalaxyShape }, rolls = true): Hole | undefined {
  const name = key.replace(/^g:/, '');
  if (OWN.has(key) || NO_HOLE_FOUND[name]) return undefined;
  const random = seededRandom(mixSeed(WORLD_SEED, SALT, ...[...key].map((letter) => letter.charCodeAt(0))));
  // All dice at once, so that changing one share changes nothing else.
  const [has, feeds, jets, size, angle, height, around, rate, outer, thickness, long, bright, knots] = Array.from({ length: 13 }, random);
  const real = REAL[name], core = coreMass(place);
  const gauss = Math.sqrt(-2 * Math.log(1 - size)) * Math.cos(2 * Math.PI * angle);
  const scatter = MASS.scatter * Math.max(-MASS.clip, Math.min(MASS.clip, gauss));
  const usualMasses = real?.solarMasses ?? MASS.at * (core / MASS.core) ** MASS.power * 10 ** scatter;
  // Only an imagined galaxy rolls. A round one has no plane for a disc to stand across.
  const rolled = rolls && key.startsWith('c:') ? roll(GALAXY_HOLE, key, Math.max(LEAST_RARE, usualMasses)) : undefined;
  // Round: without arms or rings, and so without a plane.
  const round = !place.galaxy.arms && !place.galaxy.wheel;
  const rare = rolled?.id === 'upright-disc' && round ? undefined : rolled;
  // A rare one is there whether or not the usual rules give a hole.
  if (!real && !rare && has >= smooth(...HAS, Math.log10(core))) return undefined;
  const solarMasses = rare ? Math.max(LEAST_RARE, usualMasses, GALAXY_HOLE.variants[rare.id].least ?? 0) : usualMasses;
  const jetShare = round ? Math.min(JET.most, JET.most * (core / JET.core) ** JET.power) : 0;
  const usualKind = real?.kind ?? (jets < jetShare ? 'jet' : feeds < FEEDING ? 'feeding' : 'quiet');
  const kind = !rare ? usualKind : rare.values.jetStrength !== undefined || usualKind === 'jet' ? 'jet' : 'feeding';
  // Most that feed do so weakly.
  const fed = rare?.values.rate ?? real?.rate ?? rate * rate;
  const usualDisc: BlackHole = kind === 'quiet'
    ? bareHole(solarMasses)
    : { solarMasses, ...discOf(solarMasses, fed, outer, thickness), timeScale: (PACE.times * solarMasses) / PACE.mass };
  const blackHole = rare ? rareDisc(usualDisc, rare.values) : usualDisc;
  // Andromeda's axis is that of the disc of stars round its hole, so that a flight ends with that disc level.
  const starDisc = key === DISC_GALAXY;
  const axis = starDisc ? discPlane(place, sunPosition).normal
    : real?.sky ? skyAxis(place, real.sky)
    : rare?.id === 'upright-disc' ? inPlane(place.axis ?? [0, 1, 0], rare.values.turn) : galaxyAxis(2 * height - 1, around);
  const way = starDisc ? discView(place, sunPosition) : undefined;
  let jet = kind === 'jet' ? jetOf(real?.jet, axis, solarMasses, long, bright, knots) : undefined;
  const { jetLength, jetStrength } = rare?.values ?? {};
  if (jet && jetStrength !== undefined) jet = { ...jet, ...STRONG_JET, length: jetLength!, strength: jetStrength };
  return { kind, axis, way, measured: !!real, blackHole, jet, ...(rare && { rare: rare.id, about: rare.about }) };
}

const inWords = (suns: number) => (suns >= 1e9 ? `${suns / 1e9} billion` : `${suns / 1e6} million`);

/** A galaxy's hole as a place at its centre, with frames of its own inside the galaxy's. Make it once for each visit. */
export function holePlace(galaxy: Place, { axis, way, measured, blackHole, jet, about }: Hole): Place {
  const { near } = systemFrames(galaxy.position);
  return {
    name: `${galaxy.name}'s black hole`, origin: measured ? 'catalogue' : 'imagined', position: { frame: near, offset: [0, 0, 0] },
    radius: horizonRadiusMetres(blackHole.solarMasses), closest: 1.6, axis, blackHole, jet,
    // A disc is seen whole from a little above it, and a thick ring from near its pole, as M87's was.
    arrival: blackHole.bare
      ? { distance: 16, elevation: way ? NUCLEUS.disc.seen : 0.3, way }
      // A rare disc wider than any usual one is seen from no further off, and so fills more of the view.
      : { distance: 2.7 * Math.min(blackHole.discOuter, DISC.outer[1]), elevation: blackHole.discThickness > 0.1 ? (jet ? RISING : 1.25) : 0.22 },
    speaksWithin: FLOOR * galaxy.radius,
    about: measured
      ? `Measured: about ${inWords(blackHole.solarMasses)} Suns. The close view is imagined.`
      : about ?? 'Imagined: a giant black hole at the centre of the galaxy.',
  };
}
