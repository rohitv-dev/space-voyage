/**
 * Neutron stars: a few real ones, and a maker of imagined ones. Physics and data only. Every surface is imagined.
 */
import { horizonRadiusMetres } from '../physics/orbits';
import { move, type Position } from '../space/frames';
import { LIGHT_YEAR, PARSEC } from '../space/units';
import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { celestial, sidesOf } from './directions';
import { herculesX1 } from './herculesX1';
import { galaxyAxis } from './imagined';
import { mixSeed, seededRandom } from './random';
import { starFrame } from './solarSystem';
import type { Place } from './types';
import { CRAB_WIND, setWind, skyNorth, VELA_WIND, type WindShape } from './wind';

export type NeutronStarKind = 'quiet' | 'young' | 'fast' | 'magnetar' | 'feeding';

export interface NeutronStar {
  readonly kind: NeutronStarKind;
  readonly solarMasses: number;
  /** Metres. */
  readonly radius: number;
  /** Real seconds for one turn. */
  readonly turn: number;
  readonly axis: Vec3;
  /** Kelvin. */
  readonly temperature: number;
  /** Mass and size are both measured; if not, both are assumed or imagined. */
  readonly measured: boolean;
}

/**
 * The light rule. Screens must never flash: at most one brightening a second from any neutron star. This is the least share
 * of a turn between any two brightenings of a star, by its hot spots or its beams: a limit for whoever adds them. Chosen,
 * so that at the shortest shown turn, TRUE_FROM, they are a whole second apart.
 */
export const BRIGHTENINGS_APART = 1 / 5;
/**
 * The slowed clock. Stars whose real turn takes at least TRUE_FROM seconds are shown at true speed; every faster one is
 * slowed so that one turn takes SHOWN seconds. Both chosen, to keep the light rule. It has nothing to do with the
 * planets' clock (clock.ts), which runs faster than real.
 */
export const TRUE_FROM = 5, SHOWN = 8;

/** Seconds for one turn as shown. */
export const shownTurn = (star: NeutronStar): number => (star.turn >= TRUE_FROM ? star.turn : SHOWN);
/** How many times slower than really it is shown; 1 if true. */
export const slowedBy = (star: NeutronStar): number => shownTurn(star) / star.turn;
/** Radians turned about its axis after so many real seconds of play. */
export function turnedBy(star: NeutronStar, seconds: number): number {
  // The whole turns go first, to stay exact after a long while.
  return 2 * Math.PI * ((seconds / shownTurn(star)) % 1);
}
/** The most brightenings that it can show in any one second. */
export const brighteningsPerSecond = (star: NeutronStar): number => 1 / (BRIGHTENINGS_APART * shownTurn(star));

/** Its radius in horizon radii, the unit in which light is bent. */
export const inHorizons = (star: NeutronStar): number => star.radius / horizonRadiusMetres(star.solarMasses);

/** Degrees between a star's axis and its magnetic pole. Chosen. */
const MAGNETIC_LEAN = 42;
/** The magnetic pole as the star stands at no turn: the axis of its field, and of its warm spots. */
export function magneticPole({ axis }: NeutronStar): Vec3 {
  const lean = (MAGNETIC_LEAN * Math.PI) / 180;
  return add(scale(axis, Math.cos(lean)), scale(sidesOf(axis)[0], Math.sin(lean)));
}

const SALT = 0x6e73; // chosen
type Range = readonly [number, number];
/** Shares (chosen), seconds for one turn (chosen, within what is known) and kelvin (chosen). */
const KINDS: readonly { readonly kind: NeutronStarKind; readonly share: number; readonly turn: Range; readonly temperature: Range }[] = [
  { kind: 'quiet', share: 0.6, turn: [3, 12], temperature: [4e5, 1e6] },
  { kind: 'young', share: 0.2, turn: [0.03, 0.5], temperature: [8e5, 2e6] },
  { kind: 'fast', share: 0.15, turn: [0.0014, 0.01], temperature: [1e5, 1e6] },
  { kind: 'magnetar', share: 0.05, turn: [2, 12], temperature: [3e6, 6e6] },
];
/** Suns and metres, chosen within what is known. */
const MASSES: Range = [1.2, 2], RADII: Range = [11000, 13000];

const between = ([from, to]: Range, share: number) => from + (to - from) * share;

/**
 * An imagined neutron star, always the same from the same seed. Only tests make any so far: they are planned. Nothing
 * that draws reads a star's temperature yet.
 */
export function makeNeutronStar(seed: number): NeutronStar {
  const random = seededRandom(mixSeed(seed, SALT));
  // All dice at once, so that changing one share changes nothing else.
  const [which, spin, mass, size, heat, height, around] = Array.from({ length: 7 }, random);
  let below = 0;
  const { kind, turn: [from, to], temperature } = KINDS.find(({ share }) => which < (below += share)) ?? KINDS[0];
  return {
    kind, solarMasses: between(MASSES, mass), radius: between(RADII, size),
    turn: from * (to / from) ** spin, // evenly in ratios
    axis: galaxyAxis(2 * height - 1, around), temperature: between(temperature, heat), measured: false,
  };
}

export type NeutronStarPlace = Place & { readonly neutronStar: NeutronStar };

/** Where not measured: assumed. */
const ASSUMED_MASS = 1.4, ASSUMED_RADIUS = 12000;

interface Real {
  readonly name: string;
  readonly aliases: readonly string[];
  readonly kind: NeutronStarKind;
  /** Right ascension in hours, minutes and seconds; declination south or north, in degrees, minutes and seconds. */
  readonly ascension: readonly [number, number, number];
  readonly declination: readonly [1 | -1, number, number, number];
  readonly parsecs: number;
  readonly turn: number;
  readonly temperature: number;
  /** Mass in Suns and radius in metres, if measured. */
  readonly size?: { readonly solarMasses: number; readonly radius: number };
  /** Of its axis, in degrees: position angle from north through east, and tilt from the line to us. */
  readonly pointing: readonly [number, number];
  /** The cloud its wind blows round it, if it is drawn. */
  readonly wind?: WindShape;
  /** A mass in Suns that is measured where the size is not. */
  readonly solarMasses?: number;
  /** Fed by a companion, through a disc (herculesX1.ts). */
  readonly fed?: typeof herculesX1;
}

const REAL: readonly Real[] = [
  // Place and 30 turns a second: Chandra. Distance: arXiv 2306.01617. Axis: Ng & Romani 2008, arXiv 0710.4168.
  // Temperature chosen.
  {
    name: 'Crab pulsar', aliases: ['Crab Nebula', 'PSR B0531+21'], kind: 'young', ascension: [5, 34, 32], declination: [1, 22, 0, 52],
    parsecs: 1900, turn: 1 / 30, temperature: 1.5e6, pointing: [124, 61], wind: CRAB_WIND,
  },
  // Place: Chandra. Distance: astro-ph/0302374. Turn: arXiv 0812.2960. Axis: Ng & Romani 2008. Temperature chosen.
  {
    name: 'Vela pulsar', aliases: ['PSR B0833-45'], kind: 'young', ascension: [8, 35, 20.6], declination: [-1, 45, 10, 35],
    parsecs: 293, turn: 0.089, temperature: 7e5, pointing: [131, 64], wind: VELA_WIND,
  },
  // Place: Walter et al. 2010, in arXiv 1107.1673. Distance: arXiv 1212.3141. Turn: astro-ph/0612501.
  // Temperature: astro-ph/0204159. Axis unknown, chosen.
  {
    name: 'RX J1856.5-3754', aliases: ['RX J1856'], kind: 'quiet', ascension: [18, 56, 35.8], declination: [-1, 37, 54, 36],
    parsecs: 123, turn: 7.055, temperature: 7e5, pointing: [40, 50],
  },
  // Place, distance, mass and turn: arXiv 2407.07132. Radius: arXiv 2407.06789 (arXiv 2512.08790 finds 11.8 to 15.1 km
  // instead). Temperature and axis chosen.
  {
    name: 'PSR J0437-4715', aliases: ['J0437'], kind: 'fast', ascension: [4, 37, 15.9], declination: [-1, 47, 15, 9],
    parsecs: 156.96, turn: 1 / 173.688, temperature: 3e5, size: { solarMasses: 1.418, radius: 11360 }, pointing: [300, 70],
  },
  // Place: McGill magnetar catalogue. Distance: arXiv 2008.06438. Turn: arXiv 1903.02660. Temperature and axis chosen.
  {
    name: 'XTE J1810-197', aliases: ['magnetar', 'J1810'], kind: 'magnetar', ascension: [18, 9, 51.087],
    declination: [-1, 19, 43, 51.93], parsecs: 2500, turn: 5.54, temperature: 3e6, pointing: [30, 65],
  },
  // Place: Wikipedia. Turn: arXiv 2603.20768. Mass and distance: arXiv 1406.6138. Temperature chosen; its axis is
  // taken to lie along the orbit's.
  {
    name: 'Hercules X-1', aliases: ['Her X-1'], kind: 'feeding', ascension: [16, 57, 49.83], declination: [1, 35, 20, 32.6],
    parsecs: 6100, turn: 1.237652, temperature: 1e6, solarMasses: 1.5, pointing: [30, 85.1], fed: herculesX1,
  },
];

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const rounded = (value: number) => value.toLocaleString('en-GB');

/** The axis of a star seen along sight, from how it lies on the sky. A tilt of 0 points at us. */
function axisFrom(sight: Vec3, [angle, tilt]: readonly [number, number]): Vec3 {
  const pole = celestial(0, 90), north = normalize(sub(pole, scale(sight, dot(pole, sight)))), east = cross(north, sight);
  const aside = add(scale(north, Math.cos(radians(angle))), scale(east, Math.sin(radians(angle))));
  return add(scale(sight, -Math.cos(radians(tilt))), scale(aside, Math.sin(radians(tilt))));
}

function about(star: NeutronStar, metres: number): string {
  const away = rounded(Number((metres / LIGHT_YEAR).toPrecision(2)));
  const turns = star.turn < 1 ? `${Math.round(1 / star.turn)} times a second` : `once in ${star.turn.toFixed(1)} seconds`;
  const slowed = slowedBy(star), pace = slowed > 1 ? ` Its turning is shown ${rounded(Math.round(slowed))} times slower.` : '';
  const known = star.measured ? 'measured' : 'assumed';
  const what = star.kind === 'magnetar' ? 'A magnetar, a neutron star with a huge magnetic field,' : 'A neutron star';
  return `${what} ${away} light-years away that really turns ${turns}. Its mass and size are ${known}, and its look is imagined.${pace}`;
}

/** For Hercules X-1. */
const aboutFed = (star: NeutronStar, metres: number) => `A neutron star of about ${star.solarMasses} Suns, ${
  rounded(Number((metres / LIGHT_YEAR).toPrecision(2)))} light-years away, that turns once in ${star.turn.toFixed(2)} seconds (shown ${
  Math.round(slowedBy(star))} times slower), fed by HZ Herculis, which circles it every 1.7 days and hides it from the Sun`
  + ' for hours each time. From afar that runs 1,000 times faster, close by at true speed. The disc\'s 35-day swing is shown'
  + ' 5,000 times faster. The disc is drawn flat, not warped, and far smaller than real; surfaces are imagined.';

/** What is added for a star with a cloud. */
const aboutWind = ({ measured }: WindShape) => ` It is shown steady, without flashing. The place, distance, turning and ${measured} are`
  + ' measured; colours, threads and the cloud are imagined. Rings and jets as X-ray telescopes see them, moving faster than real.';

/** Where a flight ends at a star with a cloud: on the side of the Sun, north up, as its pictures are. */
function seenFromHome(wind: WindShape, star: NeutronStar, sight: Vec3): Pick<Place, 'arrival' | 'axis' | 'wind'> {
  const arrival = { distance: (wind.arrival * LIGHT_YEAR) / star.radius, elevation: 0, way: scale(sight, -1) };
  return { arrival, axis: skyNorth(sight), wind: setWind(wind, star.axis, sight) };
}

/** The real ones, placed from the Sun. A function, so that no frame is made unless it is called. */
export function neutronStars(sunAt: Position): readonly NeutronStarPlace[] {
  return REAL.map((real): NeutronStarPlace => {
    const [hours, minutes, seconds] = real.ascension, [sign, degrees, arcminutes, arcseconds] = real.declination;
    const sight = celestial((hours + minutes / 60 + seconds / 3600) * 15, sign * (degrees + arcminutes / 60 + arcseconds / 3600));
    const star: NeutronStar = {
      kind: real.kind, ...(real.size ?? { solarMasses: real.solarMasses ?? ASSUMED_MASS, radius: ASSUMED_RADIUS }), turn: real.turn,
      axis: axisFrom(sight, real.pointing), temperature: real.temperature, measured: real.size !== undefined,
    };
    const position = starFrame(move(sunAt, scale(sight, real.parsecs * PARSEC)));
    const pair = real.fed?.(position, sight);
    return {
      name: real.name, aliases: real.aliases, origin: 'handcrafted', position,
      radius: star.radius, closest: 1.3, arrival: { distance: 8, elevation: 0.2 }, axis: star.axis,
      about: about(star, real.parsecs * PARSEC) + (real.wind ? aboutWind(real.wind) : ''), neutronStar: star,
      ...(real.wind && seenFromHome(real.wind, star, sight)),
      // A flight ends far enough off to see the whole disc, with the star aside behind.
      ...(pair && {
        companion: pair.companion, fed: pair.fed, faster: pair.companion.faster,
        arrival: { distance: 24, elevation: 0.35, way: pair.way }, about: aboutFed(star, real.parsecs * PARSEC),
      }),
    };
  });
}
