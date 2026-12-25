import { COMPANION_REACH } from './galaxyShape';
import { displacement, type Position } from '../space/frames';
import { LIGHT_YEAR } from '../space/units';
import { cross, length } from '../space/vec3';
import { STARS_KNOWN } from './brightness';
import type { Identity } from './cells';
import type { Recipe } from './cells.worker';
import { sidesOf, TO_CENTRE } from './directions';
import type { GalaxyShape } from './galaxyShape';
import { crowdNearSun, milkyWay, milkyWayAxes, sunPosition, surveys } from './handcrafted';
import { quasarGalaxy } from './quasar';
import { DISC_GALAXY, discPlane } from './nucleus';
import { mixSeed } from './random';
import { cartwheel, hoag } from './ringGalaxies';
import { leftGalaxy, runawayHome } from './runaway';
import { STAR_SIZES, type GalaxyAxes } from './starCells';
import { gapsFor } from './surveys';
import { UP, type Place } from './types';

/** Change this, and every imagined thing changes. */
export const WORLD_SEED = 20261223;

type Galaxy = Place & { readonly galaxy: GalaxyShape };

/** What the imagined stars are made for: a galaxy, mostly. Their places are measured from its centre. */
export interface Home {
  /** Lasts as the galaxy does, though its place may be forgotten and made again. '' for the Milky Way. */
  readonly key: string;
  readonly place: Place;
  readonly recipe: Recipe;
  /** Distance over size, from there: the lowest is the nearest. */
  nearness(at: Position): number;
  /** Whether any of its stars could be seen from there. */
  inReach(at: Position): boolean;
  /** Whether its stars come before any other's from there, however near those are. held: they are the ones shown. */
  holds?(at: Position, held: boolean): boolean;
}

/** Metres past its edge from which stars can still be seen: the brightest, in the largest cells. */
const SEEN = 2 * STAR_SIZES[STAR_SIZES.length - 1] * LIGHT_YEAR;
const distance = (place: Place, at: Position) => length(displacement(place.position, at));
/** How much further a galaxy that holds its stars keeps them, so that two cannot take turns. */
const KEEPS = 1.3;
/** How near a camera is to stars that fill a ball around a place. */
const ball = (place: Place): Pick<Home, 'nearness' | 'inReach'> => ({
  nearness: (at) => distance(place, at) / place.radius,
  inReach: (at) => distance(place, at) < place.radius + SEEN,
});

/** Directions along which a galaxy's shape is described, shared by its stars and its glow. radius: in light-years. */
export function axesOf(place: Place): GalaxyAxes {
  const y = place.axis ?? UP;
  const x = place === milkyWay ? TO_CENTRE : sidesOf(y)[0];
  return { x, y, z: cross(x, y), radius: place.radius / LIGHT_YEAR };
}

export const milkyWayHome: Home = {
  key: '', place: milkyWay, ...ball(milkyWay),
  recipe: {
    kind: 'stars', key: '',
    settings: [WORLD_SEED, milkyWay.galaxy, milkyWayAxes, {
      crowding: crowdNearSun, gaps: gapsFor(surveys, 'stars', milkyWay.position), sun: sunPosition.offset, known: STARS_KNOWN,
    }],
  },
};

/** Home.key of another galaxy than the Milky Way. */
export const homeKey = (id: Identity): string =>
  (id.from === 'catalogue' ? `g:${id.key}` : `c:${id.level},${id.x},${id.y},${id.z},${id.index}`);

/**
 * The home of another galaxy, which no survey or catalogue of stars reaches. id: what the galaxy is for good.
 * cusp: its stars crowd towards the centre.
 */
export function homeOf(place: Galaxy, id: Identity, cusp?: true): Home {
  if (place === milkyWay) return milkyWayHome;
  const key = homeKey(id);
  const seed = mixSeed(WORLD_SEED, ...[...key].map((letter) => letter.charCodeAt(0)));
  // A companion's stars come before its neighbour's near it, though the camera is then well inside that one.
  const holds: Home['holds'] = place.galaxy.host === undefined ? undefined
    : (at, held) => distance(place, at) < place.radius * COMPANION_REACH * (held ? KEEPS : 1);
  return {
    key, place, ...ball(place), holds,
    recipe: {
      kind: 'stars', key: cusp ? `${key} cusp` : key,
      settings: [seed, place.galaxy, axesOf(place), { crowding: crowdNearSun, colours: 'byPlace', cusp, disc: cusp && key === DISC_GALAXY ? discPlane(place, sunPosition) : undefined }],
    },
  };
}

/** The stars of the galaxy around 3C 273, which is always there to choose. */
export const quasarHome = homeOf(quasarGalaxy, { from: 'catalogue', key: '3c273' });

/** The stars of the galaxy the runaway black hole left. The trail runs into it, and is so large that it would win there. */
export const leftHome: Home = {
  ...homeOf(leftGalaxy, { from: 'catalogue', key: 'rbh1-galaxy' }),
  holds: (at, held) => distance(leftGalaxy, at) < leftGalaxy.radius * (held ? KEEPS : 1),
};

/** The stars of the ring galaxies placed by hand. */
export const ringHomes: readonly Home[] = [
  homeOf(hoag, { from: 'catalogue', key: 'hoag' }), homeOf(cartwheel, { from: 'catalogue', key: 'cartwheel' }),
];

/** Every home that is always there to choose. */
export const fixedHomes: readonly Home[] = [milkyWayHome, runawayHome, quasarHome, leftHome, ...ringHomes];
