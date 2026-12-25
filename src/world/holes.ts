/**
 * The black hole maker: from a galaxy and its lasting key (Home.key), always the same giant hole at its centre, or none.
 * A few holes are real; the rest are imagined, by rules from measurements.
 */
import { INNERMOST_STABLE_ORBIT } from '../physics/orbits';
import { MEGAPARSEC } from '../space/units';
import type { Vec3 } from '../space/vec3';
import { smooth, type GalaxyShape } from './galaxyShape';
import { WORLD_SEED } from './home';
import { galaxyAxis } from './imagined';
import { mixSeed, seededRandom } from './random';
import type { BlackHole, Place } from './types';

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
/** Best and others 2005: rising as mass^2.5 to 30% at 5e11 Suns. Only round galaxies here. */
const JET = { most: 0.3, core: 5e11, power: 2.5 };
/** The discs, all chosen: [least, most]. Temperature and brightness rise together with the rate of feeding. */
const DISC = { outer: [12, 14], thickness: [0.045, 0.06], temperature: [0.15, 1], brightness: [0.5, 0.8] } as const;
const DOPPLER = 2; // chosen, as the other discs
/** As Sagittarius A*: its gas seems as quick whatever the mass. */
const PACE = { times: 80, mass: 4.3e6 };

export type HoleKind = 'quiet' | 'feeding' | 'jet';

export interface Hole {
  readonly kind: HoleKind;
  /** The pole of its disc and the line of its jet. */
  readonly axis: Vec3;
  /** The mass is real; all else of the close view is imagined. */
  readonly measured: boolean;
  readonly blackHole: BlackHole;
}

/** Real holes by catalogue key. rate: a set feeding rate, 0..1. */
const REAL: Readonly<Record<string, { readonly solarMasses: number; readonly kind: HoleKind; readonly rate?: number }>> = {
  NGC0224: { solarMasses: 1.4e8, kind: 'quiet' }, // Andromeda, astro-ph/0509839
  NGC4486: { solarMasses: 6.5e9, kind: 'jet' }, // M87, arXiv 1906.11243
  NGC5128: { solarMasses: 5.5e7, kind: 'jet' }, // Centaurus A, arXiv 0812.1000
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

/** The giant hole at the centre of a galaxy, if it has one. key: the galaxy's Home.key. */
export function holeOf(key: string, place: Place & { readonly galaxy: GalaxyShape }): Hole | undefined {
  const name = key.replace(/^g:/, '');
  if (OWN.has(key) || NO_HOLE_FOUND[name]) return undefined;
  const random = seededRandom(mixSeed(WORLD_SEED, SALT, ...[...key].map((letter) => letter.charCodeAt(0))));
  // All dice at once, so that changing one share changes nothing else.
  const [has, feeds, jets, size, angle, height, around, rate, outer, thickness] = Array.from({ length: 10 }, random);
  const real = REAL[name], core = coreMass(place);
  if (!real && has >= smooth(...HAS, Math.log10(core))) return undefined;
  const gauss = Math.sqrt(-2 * Math.log(1 - size)) * Math.cos(2 * Math.PI * angle);
  const scatter = MASS.scatter * Math.max(-MASS.clip, Math.min(MASS.clip, gauss));
  const solarMasses = real?.solarMasses ?? MASS.at * (core / MASS.core) ** MASS.power * 10 ** scatter;
  const jetShare = place.galaxy.arms === 0 ? Math.min(JET.most, JET.most * (core / JET.core) ** JET.power) : 0;
  const kind = real?.kind ?? (jets < jetShare ? 'jet' : feeds < FEEDING ? 'feeding' : 'quiet');
  const fed = real?.rate ?? rate;
  const blackHole: BlackHole = kind === 'quiet'
    ? {
      solarMasses, discInner: INNERMOST_STABLE_ORBIT, discOuter: INNERMOST_STABLE_ORBIT, discThickness: 0,
      temperature: 0, brightness: 0, dopplerStrength: 0, timeScale: 1, bare: true,
    }
    : {
      solarMasses, discInner: INNERMOST_STABLE_ORBIT, discOuter: between(DISC.outer, outer), discThickness: between(DISC.thickness, thickness),
      temperature: between(DISC.temperature, fed), brightness: between(DISC.brightness, fed), dopplerStrength: DOPPLER,
      timeScale: (PACE.times * solarMasses) / PACE.mass,
    };
  return { kind, axis: galaxyAxis(2 * height - 1, around), measured: !!real, blackHole };
}
