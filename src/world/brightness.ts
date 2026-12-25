import { smooth } from '../space/smooth';

/**
 * One rule for how bright a star is and how it looks, shared by the imagined stars, the real ones and the Sun. The
 * numbers to tune on screen are all here: the star shader is built from them.
 */

/** The Sun's brightness in the game's units, at one light-year. */
export const SUN = 6200;
/** The Sun's absolute visual magnitude. */
const SUN_MAGNITUDE = 4.83;

/** Brightness at one light-year, from the absolute visual magnitude. */
export const luminosityOf = (absolute: number): number => SUN * 10 ** (0.4 * (SUN_MAGNITUDE - absolute));

/** Brightness as seen (luminosity over light-years squared) of visual magnitude 7.5. */
export const FAINT = 0.5;
const STAR_FAINT = 7.5;
/** Brightness as seen, from the visual magnitude, and the other way. faint: the magnitude that is seen as FAINT. */
export const seenOf = (magnitude: number, faint = STAR_FAINT): number => FAINT * 10 ** (0.4 * (faint - magnitude));
export const magnitudeOf = (seen: number, faint = STAR_FAINT): number => faint - 2.5 * Math.log10(seen / FAINT);

/**
 * How complete a catalogue is, by magnitude as seen from the Sun: it has all up to `all`, none from `none` on, and a
 * smoothly falling share between.
 */
export interface Completeness {
  readonly all: number;
  readonly none: number;
  /** The magnitude seen as FAINT, if not that of stars. */
  readonly faint?: number;
}
/** The real stars, as counted against the imagined ones. */
export const STARS_KNOWN: Completeness = { all: 6.8, none: 9.8 };

/** The share of imagined objects to leave out, as the catalogue has them. seen: from the Sun. */
export const knownShare = (seen: number, { all, none, faint }: Completeness): number => 1 - smooth(all, none, magnitudeOf(seen, faint));

/** Galaxies: brightness as seen (luminosity over megaparsecs squared) of blue magnitude 15 is FAINT. */
export const GALAXY_FAINT = 15;
/** Brightness at one megaparsec, from the absolute blue magnitude. */
export const galaxyLuminosityOf = (absolute: number): number => seenOf(absolute + 25, GALAXY_FAINT);
/** The real galaxies, as counted against the imagined ones, in blue magnitudes. */
export const GALAXIES_KNOWN: Completeness = { all: 13, none: 15.5, faint: GALAXY_FAINT };
/**
 * Degrees from the plane of the Milky Way, seen from the Sun, between which the real galaxies go from hidden by its dust
 * to as complete as elsewhere. Imagined ones stay where the real ones are hidden.
 */
export const DUST = [5, 20] as const;
/**
 * From inside the Milky Way its own stars outshine other galaxies. They keep these shares of their light, as points and
 * as pictures with a shape, rising to all of it between these distances from its middle, in its radii.
 */
export const GALAXY_SKY = { points: 0.12, shapes: 0.25, from: [0.8, 2.5] } as const;
/** The share of its light that gets through. inside: one of GALAXY_SKY's. radii: the camera from the middle. */
export const clearOf = (inside: number, radii: number): number => inside + (1 - inside) * smooth(...GALAXY_SKY.from, radii);

/**
 * The light of a star seen as a point: scale times (brightness as seen) to the power, at most `most`. Compressed, as
 * eyes do.
 */
export const GLOW = { scale: 0.13, power: 0.75, most: 40 } as const;
/**
 * The width of such a point, in drawn pixels (the sigma of its soft spot): `width`, plus `grow` as its light goes through
 * `from`, plus `bloom` for each doubling of it beyond `knee`, so that the brightest stand out and constellations show.
 * It ends `reach` widths out. A streak in flight is long enough to see by itself, and its light would add up: as its half
 * length goes through `streaking`, in pixels, the point goes back to at most `streakMost` light and no bloom.
 */
export const POINT = { width: 0.62, grow: 0.5, from: [0.6, 6], bloom: 0.45, knee: 4, reach: 3, streaking: [1, 12], streakMost: 9 } as const;
/** still: 1 for a point, 0 for a full streak. The star shader works out the same. */
export const widthOf = (light: number, still = 1): number =>
  POINT.width + POINT.grow * smooth(...POINT.from, light) + POINT.bloom * Math.log2(Math.max(light / POINT.knee, 1)) * still;
/** The furthest any point reaches from its middle. */
export const WIDEST_REACH = POINT.reach * widthOf(GLOW.most);
/** A star fades out from the first to the second of these many reaches. */
export const FADE_OUT = [1.5, 2] as const;
/**
 * In fast flight the fade of the sprites begins this near instead, so that nothing pops into sight on the way: all the way
 * from FADE_PACE[1] reaches a second, not at all up to FADE_PACE[0].
 */
export const FAST_FADE = 1;
export const FADE_PACE = [0.5, 2] as const;

/** The colours of starlight by heat: orange, warming to near white, then blue. The pairs are heats to blend between. */
export const TINT = {
  orange: [1, 0.5, 0.26], white: [1, 0.82, 0.64], blue: [0.5, 0.7, 1], toWhite: [0, 0.55], toBlue: [0.72, 0.95],
} as const;

/** The B-V colour of a real star and the heat that goes with it, from red to blue. */
export const HEATS: readonly (readonly [number, number])[] = [[1.6, 0], [1, 0.3], [0.65, 0.55], [0.3, 0.72], [0, 0.9], [-0.2, 1]];

/** Heat, 0 orange .. 1 blue, from the B-V colour. */
export function heatOf(colour: number): number {
  const i = HEATS.findIndex(([at]) => colour >= at);
  if (i === 0) return HEATS[0][1];
  if (i < 0) return HEATS[HEATS.length - 1][1];
  const [red, low] = HEATS[i - 1], [blue, high] = HEATS[i];
  return low + ((red - colour) / (red - blue)) * (high - low);
}
