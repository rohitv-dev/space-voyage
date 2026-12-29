/**
 * What a star drawn in detail is like, as plain numbers, so that other stars could be rolled from them later, and what
 * follows from those numbers: where its spot groups and prominences are, how they turn and when it flares.
 */
import { bolometricLuminosity, hotTemperature, radiusOf, starTemperature, typeTemperature } from '../physics/stars';
import { smooth } from '../space/smooth';
import type { Vec3 } from '../space/vec3';
import { heatOf } from './brightness';
import type { Spectrum } from './catalogue/spectral';
import { turnAt } from './clock';
import { starTint } from './imagined';
import { seededRandom } from './random';

export interface StarLook {
  /** Of its spots, prominences and flares. */
  readonly seed: number;
  /** Of its surface, in kelvin: its colours follow from it. */
  readonly temperature: number;
  /** Colours of its own, in place of those its temperature gives. */
  readonly colours?: Partial<StarColours>;
  /** Width of one granule of rising gas, in radii. */
  readonly granule: number;
  /** How spotted it is, 0..1: from no groups of spots to MOST_GROUPS. */
  readonly spots: number;
  /** How many prominences, up to MOST_PROMINENCES, and the height of the tallest in radii. */
  readonly prominences: number;
  readonly height: number;
  /** How bright the loops over its spots are, and its flares, 0..1. */
  readonly activity: number;
  /** Days for one turn at the equator and at the poles. */
  readonly turn: readonly [number, number];
  // What follows may be left out, and is then as for the Sun.
  /** How strong its granules, their network and the mottling are, 0..1. Missing: 1. */
  readonly grain?: number;
  /**
   * The unevenness of a hot star's face: broad patches from convection deep below, pulsation, and close up finer
   * structure, all slowly changing. About 1. Missing: 0.
   */
  readonly mottle?: number;
  /** How much of the Sun's streamers its corona has, 0..1. Missing: 1. */
  readonly streamers?: number;
  /** A soft glow and a faint wind drifting outwards, 0..1. Imagined: a real wind cannot be seen. Missing: 0. */
  readonly wind?: number;
  /**
   * The powers of the slant's cosine that the limb darkening goes by, for red, green and blue: 1 is a straight line, and
   * colours.rim is then 1 less its coefficient. Missing: the Sun's.
   */
  readonly darkening?: Vec3;
  /** How far the colour of its middle goes from pale to deep close up, 0..1. Missing: 1. */
  readonly deepens?: number;
  /** How much of the frame's own glow may spread beside the disc close up, 0..1 of the Sun's. Missing: 1. */
  readonly spill?: number;
  /** The share of the disc's light that is kept close up, so that the surface is not burnt white. Missing: 0.75. */
  readonly kept?: number;
}

export const MOST_GROUPS = 6, MOST_PROMINENCES = 6;

/** The colours of a star seen in detail. */
export interface StarColours {
  /** Of the middle of the disc, from further off and close up. */
  readonly pale: Vec3;
  readonly deep: Vec3;
  /** The share of the middle's light left at the very edge of the disc, for red, green and blue. */
  readonly rim: Vec3;
  /** Of its prominences, corona, loops and flares. */
  readonly gas: Vec3;
  readonly corona: Vec3;
  readonly loop: Vec3;
  readonly flare: Vec3;
  /** What is left of the surface's light under a bundle of loops, so that they stand out against it. */
  readonly under: Vec3;
}

/** The B-V colour of a star this warm: physics/stars.ts read the other way. */
function colourAt(temperature: number): number {
  let blue = -0.4, red = 2.2;
  for (let i = 0; i < 30; i++) {
    const middle = (blue + red) / 2;
    if (starTemperature(middle) > temperature) blue = middle;
    else red = middle;
  }
  return (blue + red) / 2;
}

/** A star's colours: the light of a real star as warm (world/imagined.ts), but for those it has of its own. */
export function coloursOf({ temperature, colours }: StarLook): StarColours {
  const tint = starTint(heatOf(colourAt(temperature)));
  const squared: Vec3 = [tint[0] ** 2, tint[1] ** 2, tint[2] ** 2], most = Math.max(...squared);
  const deep: Vec3 = [squared[0] / most, squared[1] / most, squared[2] / most];
  const paler = (share: number): Vec3 => [tint[0] + (1 - tint[0]) * share, tint[1] + (1 - tint[1]) * share, tint[2] + (1 - tint[2]) * share];
  return {
    pale: tint, deep, rim: [0.1 * deep[0], 0.1 * deep[1], 0.1 * deep[2]], gas: deep, corona: paler(0.6), loop: paler(0.3), flare: paler(0.4),
    under: [0.4 + 0.6 * deep[0], 0.4 + 0.6 * deep[1], 0.4 + 0.6 * deep[2]],
    ...colours,
  };
}

/**
 * Which stars are drawn in detail: O and B giants (III), bright giants (II) and supergiants (I), by their spectral class.
 * Subgiants, dwarfs, white dwarfs, subdwarfs and Wolf-Rayet stars are not. Bright giants count, as they lie between the
 * two that do.
 */
const GIANTS: ReadonlySet<string> = new Set(['III', 'II', 'Ib', 'I', 'Iab', 'Ia']);
const SUPERGIANTS: ReadonlySet<string> = new Set(['Ib', 'I', 'Iab', 'Ia']);

/**
 * A class is not believed for a star much fainter than a typical dwarf of its type, let alone a giant: its distance is
 * wrong, or dust has dimmed it, and it would come out far too small. Absolute visual magnitudes of dwarfs against the
 * type as a number (O5 as 5, B0 as 10), after Schmidt-Kaler 1982; FAINTER is the leeway.
 */
const DWARF: readonly (readonly [number, number])[] = [[5, -5.7], [10, -4], [15, -1.2], [20, 0.6]];
const FAINTER = 1;

function bearsOut(magnitude: number, { letter, subtype }: Spectrum): boolean {
  if (subtype === undefined) return true;
  const place = (letter === 'B' ? 10 : 0) + subtype;
  const i = Math.max(1, DWARF.findIndex(([at]) => place <= at)), [a, low] = DWARF[i - 1], [b, high] = DWARF[i];
  return magnitude <= low + ((Math.max(place, a) - a) / (b - a)) * (high - low) + FAINTER;
}

/**
 * For stars whose class is not known, or O or B with no luminosity class: blue enough, at least as bright as a typical
 * giant of that colour (B-V, then absolute visual magnitude, after Schmidt-Kaler 1982) and in any case as BRIGHT. That
 * leaves out most dwarfs, and with them many true giants.
 */
const BLUE_ENOUGH = -0.17, BRIGHT = -3.9;
const GIANT: readonly (readonly [number, number])[] = [[-0.33, -6.3], [-0.3, -5.1], [BLUE_ENOUGH, -2.2]];

function asBrightAsAGiant(colour: number, magnitude: number): boolean {
  const i = Math.max(1, GIANT.findIndex(([at]) => colour <= at)), [a, low] = GIANT[i - 1], [b, high] = GIANT[i];
  return magnitude <= Math.min(BRIGHT, low + ((Math.max(colour, a) - a) / (b - a)) * (high - low));
}

/** A catalogue star, as far as its look goes. magnitude: absolute visual. uncertain: its distance is a guess. */
export interface LookedAt { readonly magnitude: number; readonly colour: number; readonly spectrum: Spectrum | undefined; readonly seed: number; readonly uncertain: boolean }

/**
 * The look and the radius in Suns of a star that is drawn in detail, worked out from its spectral class and brightness,
 * or from its colour where the class does not say. A hot giant or supergiant has no granules or spots, is pale blue-white
 * with a blue rim, and has broad patches and a faint wind, the patches a little stronger the more it shines. For the eye
 * the rim, the patches and above all the wind are far stronger than could be seen. undefined for all others: no look is
 * made for them yet.
 */
export function hotStar({ magnitude, colour, spectrum, seed, uncertain }: LookedAt): { look: StarLook; radius: number } | undefined {
  // A guessed distance guesses the brightness too, from an assumed class.
  if (uncertain) return undefined;
  if (spectrum && spectrum.letter !== 'O' && spectrum.letter !== 'B') return undefined;
  const hot = spectrum?.luminosity;
  if (hot ? !GIANTS.has(hot) || !bearsOut(magnitude, spectrum) : colour > BLUE_ENOUGH || !asBrightAsAGiant(colour, magnitude)) return undefined;
  // The type tells the temperature better than the colour, which dust reddens.
  const temperature = spectrum?.subtype === undefined
    ? hotTemperature(colour)
    : typeTemperature(spectrum.letter as 'O' | 'B', spectrum.subtype, SUPERGIANTS.has(hot ?? ''));
  const luminosity = bolometricLuminosity(magnitude, temperature);
  const radius = radiusOf(luminosity, temperature);
  // Paler the cooler, deeper blue the hotter.
  const cool = 1 - smooth(15000, 22000, temperature), warm = smooth(22000, 35000, temperature);
  // It turns at some 55 km/s, as Bellatrix does at least.
  const days = 0.92 * radius;
  return {
    radius,
    look: {
      seed, temperature, granule: 0.1, spots: 0, prominences: 0, height: 0, activity: 0, turn: [days, days],
      grain: 0, mottle: 0.52 + 0.1 * smooth(4, 5.5, Math.log10(luminosity)), streamers: 0, wind: 0.55,
      darkening: [1, 1, 1], deepens: 0, kept: 0.2, spill: 0.4,
      colours: { pale: [0.6 + 0.08 * cool - 0.05 * warm, 0.75 + 0.06 * cool - 0.04 * warm, 1], rim: [0.3, 0.43, 0.72], corona: [0.55, 0.72, 1] },
    },
  };
}

/** Latitude north of the equator and longitude eastwards, in degrees, at time 0 of the clock. */
interface Spot { readonly latitude: number; readonly longitude: number; readonly radius: number }

export interface Features {
  /** Each a leading spot and a smaller one that follows. Radii are those of the penumbra, in radii of the star. */
  readonly groups: readonly (readonly [Spot, Spot])[];
  /**
   * An arch over two feet, this far to each side of its middle (radians) and this high (radii). heading: the way it runs,
   * in degrees from east towards north.
   */
  readonly prominences: readonly { latitude: number; longitude: number; half: number; height: number; heading: number }[];
}

export function featuresOf({ seed, spots, prominences, height }: StarLook): Features {
  const random = seededRandom(seed), between = (low: number, high: number) => low + (high - low) * random();
  const count = Math.round(Math.min(1, Math.max(0, spots)) * MOST_GROUPS);
  const groups = Array.from({ length: count }, (_, i): readonly [Spot, Spot] => {
    // In two bands, north and south by turns, and spread round so that some face any side.
    const latitude = (i % 2 ? -1 : 1) * between(9, 27), longitude = ((i + between(0, 0.6)) / count) * 360;
    const size = between(0.024, 0.048), apart = between(4.5, 7);
    return [
      { latitude, longitude, radius: size },
      // The follower trails to the west and lies a little further from the equator.
      { latitude: latitude * 1.12, longitude: longitude - apart, radius: size * between(0.45, 0.7) },
    ];
  });
  const many = Math.min(MOST_PROMINENCES, prominences);
  return {
    groups,
    prominences: Array.from({ length: many }, (_, i) => ({
      latitude: between(-48, 48), longitude: ((i + between(0, 0.7)) / many) * 360 + 30,
      half: between(0.09, 0.2), height: height * (i ? between(0.4, 0.9) : 1), heading: between(-40, 40),
    })),
  };
}

/** Radians that a latitude (degrees) has turned by this time of the clock: the equator runs ahead of the poles. */
export function spinAt({ turn: [equator, pole] }: StarLook, latitude: number, clock: number): number {
  const s = Math.sin((latitude * Math.PI) / 180) ** 2;
  return turnAt(86400 / (1 / equator + (1 / pole - 1 / equator) * s), clock);
}

/** Real seconds: at most one flare in each span, how late in it, and how it rises and fades. */
const SPAN = 90, LATE = 20, RISE = 10, FADE = 60;

/** The group of spots that flares now, and how brightly, 0..1: a slow swell and fading, never a flash. */
export function flareAt({ seed, activity }: StarLook, groups: number, seconds: number): { group: number; strength: number } {
  const span = Math.floor(seconds / SPAN);
  const random = seededRandom(Math.imul(span, 0x9e3779b1) ^ seed);
  random(); // the first of a seed close to another is too like it
  const since = seconds - span * SPAN - random() * LATE, group = Math.floor(random() * groups), size = 0.6 + 0.4 * random();
  const swell = smooth(0, RISE, since) * (1 - smooth(RISE, RISE + FADE, since));
  return { group, strength: groups ? swell * size * activity : 0 };
}
