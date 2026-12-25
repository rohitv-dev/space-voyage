/**
 * GLIMPSE-17775: one of Webb's "little red dots", and a candidate for a "black hole star", a black hole wrapped in a thick
 * cocoon of gas. Measured (arXiv 2511.07515): redshift 3.501, its light bent about twice as bright by the cluster Abell
 * S1063, a hole of about 10^6.7 Suns fed at about 1.8 times the usual limit, a dense cocoon (from the broad wings of
 * hydrogen's light), and a source less than 300 parsecs in radius. THE MODEL IS NOT PROVEN. IMAGINED: the cocoon's size,
 * surface, boiling and colour, all that is inside, and the disc. The dot's own place in the sky was not found: it is put
 * at its cluster's. The cluster is not drawn, nor is its bending of the light, nor the bluer light round the dot.
 */
import { horizonRadiusMetres, INNERMOST_STABLE_ORBIT } from '../physics/orbits';
import { createFrame } from '../space/frames';
import { AU, KM, LIGHT_YEAR } from '../space/units';
import { add, dot, scale } from '../space/vec3';
import { PACE } from './blackHoles';
import { luminosityOf } from './brightness';
import { celestial } from './directions';
import { nebulaRadius, setNebula, type NebulaShape } from './nebula';
import { SMALL_DISC_LOOK } from './smallHoles';
import type { Place } from './types';
import { sunInUniverse, universe } from './universe';

/** Megaparsecs now (comoving), from the redshift. */
export const GLIMPSE_DISTANCE = 6800;
const SOLAR_MASSES = 5e6;

/**
 * form 'cocoon', lengths in sizes. numbers: the skin's radius, half-thickness, how uneven it is and how bright; then the
 * glow of the gas within, and how much the skin takes of the light across it.
 * tints: unused, the bright cells, the dark between them, the gas within, the halo.
 */
export const COCOON: NebulaShape = {
  form: 'cocoon', size: 0.1, bound: 1.4, seed: 17775,
  numbers: [[1, 0.035, 0.24, 0.8], [0.3, 0, 4, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
  tints: [[0.9, 0.2, 0.07], [1, 0.22, 0.06], [0.22, 0.015, 0.012], [0.7, 0.07, 0.035], [0.6, 0.06, 0.03]],
  halo: { radius: 1.2, light: 0.09, core: 0.1, shine: 0 },
  far: { colour: [1, 0.35, 0.18], luminosity: luminosityOf(-6), reach: 4096 },
};

/** Placed from the Sun: 22h 48m 54s, -44 31 07. */
const sight = celestial((22 + 48 / 60 + 54 / 3600) * 15, -(44 + 31 / 60 + 7 / 3600));
const frame = createFrame('quasar', LIGHT_YEAR, 4e5, { frame: universe, offset: add(sunInUniverse, scale(sight, GLIMPSE_DISTANCE)) });
const system = createFrame('system', AU, 1e6, { frame, offset: [0, 0, 0] });
const nearHole = createFrame('local', KM, 1e12, { frame: system, offset: [0, 0, 0] });
/** The pole of the disc: chosen. */
const axis = celestial(0, 90);

export const glimpseHole: Place = {
  name: 'The hole in GLIMPSE-17775', origin: 'handcrafted', position: { frame: nearHole, offset: [0, 0, 0] },
  radius: horizonRadiusMetres(SOLAR_MASSES), closest: 1.6, axis, doubted: true, shrouded: true,
  arrival: { distance: 40, elevation: 0.25 }, speaksWithin: 200 * AU, listedWithin: 0, picksWithin: 2000 * AU,
  about: 'The black hole that may sit inside GLIMPSE-17775, of about 5 million Suns. Its mass is estimated; the disc and all you see are imagined.',
  blackHole: {
    solarMasses: SOLAR_MASSES, discInner: INNERMOST_STABLE_ORBIT, discOuter: 16, discThickness: 0.1, temperature: 0.45,
    brightness: 0.7, dopplerStrength: 2, timeScale: (PACE.times * SOLAR_MASSES) / PACE.mass, galaxyLook: SMALL_DISC_LOOK,
  },
};

export const glimpse: Place = {
  name: 'GLIMPSE-17775', aliases: ['black hole star', 'little red dot'], origin: 'handcrafted',
  position: glimpseHole.position, radius: nebulaRadius(COCOON), closest: 0, axis, nebula: setNebula(COCOON, axis), heart: glimpseHole,
  arrival: { distance: 3.5, elevation: Math.asin(-dot(sight, axis)), way: scale(sight, -1) },
  about: 'A red dot 12 billion years back, perhaps a black hole wrapped in gas: a model, not proven. Nearly all you see is imagined.',
};

export const glimpsePlaces: readonly Place[] = [glimpse, glimpseHole];
