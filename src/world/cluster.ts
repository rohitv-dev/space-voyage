/**
 * Star clusters: a ball of stars made from a few numbers, always the same ones. Only the brightest are drawn as stars; a
 * smooth glow stands for the rest (render/cluster). A cluster has a random sequence of its own, so it changes nothing else.
 * A young group would be another ClusterShape.
 */
import { horizonRadiusMetres } from '../physics/orbits';
import { createFrame, move, type Position } from '../space/frames';
import { AU, KM, LIGHT_YEAR } from '../space/units';
import { add, scale, type Vec3 } from '../space/vec3';
import { bareHole } from './blackHoles';
import { luminosityOf } from './brightness';
import { CatalogueBlocks } from './catalogue/blocks';
import { celestial } from './directions';
import { seededRandom } from './random';
import type { Place } from './types';

/** One sort of star in the mix. Shares add to 1. */
export interface StarKind {
  readonly share: number;
  /** Heat, 0 orange .. 1 blue (brightness.ts): from, to. */
  readonly heat: readonly [number, number];
  /** Absolute visual magnitude of the brightest and faintest. Far more are faint than bright. */
  readonly magnitude: readonly [number, number];
}

/** Everything to tune in one place. Lengths are in light-years. */
export interface ClusterShape {
  readonly seed: number;
  /** How many stars are drawn as points. */
  readonly drawn: number;
  /** King's (1962) profile: its core radius, and the edge where it ends. */
  readonly core: number;
  readonly edge: number;
  /** The radius within which half the light appears, seen from outside. */
  readonly halfLight: number;
  readonly mix: readonly StarKind[];
  /**
   * The glow of the rest. light: its surface brightness through the middle (from the middle outwards it is half that).
   * afar: times that much from far off, as a longer exposure would, coming in between these distances.
   */
  readonly glow: { readonly light: number; readonly afar: number; readonly from: readonly [number, number]; readonly colour: Vec3 };
  /**
   * The white heart, as photographs show it, drawn only from among its stars: a smaller ball of light of this size. It
   * comes in between the distances of from as the camera nears, and goes again between those of at at the very middle,
   * where the sky round a hole there is drawn without it.
   */
  readonly heart: {
    readonly size: number; readonly light: number; readonly colour: Vec3;
    readonly from: readonly [number, number]; readonly at: readonly [number, number];
  };
}

export interface Cluster {
  readonly shape: ClusterShape;
  /** Its middle, in light-years from the Milky Way's centre. */
  readonly centre: Vec3;
  /** The drawn stars, made at the first call: positions in the same light-years, as the catalogue's stars are. */
  stars(): CatalogueBlocks;
}

/** How far the stars are seen: they fade out at 1.5 to 2 times this. Long before, most are too faint to draw. */
export const CLUSTER_REACH = 32768;

/** The share of the stars within each of STEPS + 1 radii, by King's (1962, AJ 67, 471) density in space. */
const STEPS = 1024;
function kingTable(core: number, edge: number): { radii: Float64Array; within: Float64Array } {
  const radii = new Float64Array(STEPS + 1), within = new Float64Array(STEPS + 1);
  const outer = 1 + (edge / core) ** 2;
  const density = (r: number) => {
    const z = Math.sqrt((1 + (r / core) ** 2) / outer);
    return z >= 1 ? 0 : (Math.acos(z) / z - Math.sqrt(1 - z * z)) / (z * z);
  };
  for (let i = 1; i <= STEPS; i++) {
    radii[i] = edge * (i / STEPS) ** 2; // finer near the middle
    const middle = (radii[i] + radii[i - 1]) / 2;
    within[i] = within[i - 1] + density(middle) * middle * middle * (radii[i] - radii[i - 1]);
  }
  for (let i = 1; i <= STEPS; i++) within[i] /= within[STEPS];
  return { radii, within };
}

export interface ClusterStars {
  /** x, y, z of each from the middle, in light-years. */
  readonly at: Float32Array;
  readonly luminosity: Float32Array;
  readonly heat: Float32Array;
}

/** The same stars for the same shape, every time. Each takes the same number of dice, so a mix can be tuned alone. */
export function makeStars({ seed, drawn, core, edge, mix }: ClusterShape): ClusterStars {
  const random = seededRandom(seed), { radii, within } = kingTable(core, edge);
  const at = new Float32Array(drawn * 3), luminosity = new Float32Array(drawn), heat = new Float32Array(drawn);
  for (let i = 0; i < drawn; i++) {
    const share = random(), up = 2 * random() - 1, round = 2 * Math.PI * random();
    const sort = random(), bright = random(), warm = random();
    let low = 0, high = STEPS;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (within[middle] < share) low = middle; else high = middle;
    }
    const r = radii[low] + ((share - within[low]) / (within[high] - within[low] || 1)) * (radii[high] - radii[low]);
    const flat = Math.sqrt(1 - up * up);
    at.set([r * flat * Math.cos(round), r * up, r * flat * Math.sin(round)], 3 * i);
    let left = sort, k = 0;
    while (k < mix.length - 1 && left >= mix[k].share) left -= mix[k++].share;
    const { heat: [cool, hot], magnitude: [brightest, faintest] } = mix[k];
    luminosity[i] = luminosityOf(faintest - (faintest - brightest) * bright ** 3);
    heat[i] = cool + (hot - cool) * warm;
  }
  return { at, luminosity, heat };
}

export function makeCluster(shape: ClusterShape, centre: Vec3): Cluster {
  let made: CatalogueBlocks | undefined;
  return {
    shape, centre,
    stars: () => made ??= (() => {
      const { at, luminosity, heat } = makeStars(shape);
      return new CatalogueBlocks({
        count: shape.drawn, at, origin: centre, brightness: luminosity,
        // Text, so that none is ever taken for a catalogue's star, whose keys are numbers.
        keys: Array.from({ length: shape.drawn }, (_, i) => `cluster ${shape.seed} ${i}`),
        kind: (i, into, start) => { into[start] = heat[i]; },
      }, [CLUSTER_REACH]);
    })(),
  };
}

/*
 * Omega Centauri (NGC 5139).
 * Place: RA 201.697, Dec -47.479. About 17,700 light-years away (NASA Hubble, 2024).
 * Nearly 10 million stars, 10 to 12 billion years old, about 1/3 light-year apart in the core (NASA SVS).
 * Size: Harris (1996, 2010 edition) catalogue of globular clusters: core radius 2.37', half-light radius 5.00',
 * concentration 1.31 (so the edge is 48'), here at 17,700 light-years.
 * A central black hole of at least 8,200 Suns is a strong candidate, not confirmed (Haberle et al. 2024,
 * arXiv 2405.06015); others argue for many small black holes instead.
 * The single stars, their colours and brightnesses are imagined.
 */
const DISTANCE = 17700;
const arcminutes = (value: number) => DISTANCE * value * (Math.PI / 10800);
export const HOLE_SOLAR_MASSES = 8200;

export const OMEGA_CENTAURI: ClusterShape = {
  seed: 5139, drawn: 40000, core: arcminutes(2.37), edge: arcminutes(2.37) * 10 ** 1.31, halfLight: arcminutes(5),
  mix: [
    // Gold: stars about like the Sun.
    { share: 0.5, heat: [0.25, 0.5], magnitude: [2, 4.5] },
    // White.
    { share: 0.27, heat: [0.55, 0.72], magnitude: [0.5, 3] },
    // Orange and red giants.
    { share: 0.16, heat: [0, 0.18], magnitude: [-2.5, 2] },
    // A few hot blue ones.
    { share: 0.07, heat: [0.92, 1], magnitude: [0, 3] },
  ],
  glow: { light: 0.055, afar: 4, from: [400, 8000], colour: [1, 0.9, 0.78] },
  // By eye from ESO's picture (eso0844a). It is gone where a flight ends, about 180 light-years out.
  heart: { size: 4, light: 0.17, colour: [0.95, 0.97, 1], from: [40, 120], at: [1, 6] },
};

/** Its two places: the cluster, and the candidate black hole in its middle. Placed from the Sun. */
export function omegaCentauri(sunAt: Position) {
  const away = scale(celestial(201.697, -47.479), DISTANCE);
  const system = createFrame('system', AU, 1e6, move(sunAt, scale(away, LIGHT_YEAR)));
  const near = createFrame('local', KM, 1e12, { frame: system, offset: [0, 0, 0] });
  const hole: Place = {
    name: 'Omega Centauri black hole', origin: 'handcrafted', position: { frame: near, offset: [0, 0, 0] },
    radius: horizonRadiusMetres(HOLE_SOLAR_MASSES), closest: 1.6, arrival: { distance: 20, elevation: 0.1 },
    // Further off, the cluster is what is meant.
    speaksWithin: LIGHT_YEAR, doubted: true, blackHole: bareHole(HOLE_SOLAR_MASSES),
    about: 'A candidate black hole of at least 8,200 Suns, not confirmed: many small black holes could move the stars as well.'
      + ' Shown as one, and dark. The stars are imagined.',
  };
  // sunAt is in the Milky Way's frame, whose unit is a light-year.
  const cluster = makeCluster(OMEGA_CENTAURI, add(sunAt.offset, away));
  const place: Place = {
    name: 'Omega Centauri', aliases: ['NGC 5139', 'Omega Cen', 'globular cluster'], origin: 'handcrafted',
    position: { frame: system, offset: [0, 0, 0] }, radius: OMEGA_CENTAURI.halfLight * LIGHT_YEAR, closest: 0,
    arrival: { distance: 7, elevation: 0.2 }, cluster, heart: hole,
    about: 'A globular cluster of nearly 10 million old stars. At its middle may be a black hole, not confirmed.'
      + ' Its place and size are measured; every single star is imagined.',
  };
  return { place, hole };
}
