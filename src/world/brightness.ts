import { smooth } from './galaxyShape';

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
/** Brightness as seen, from the visual magnitude, and the other way. */
export const seenOf = (magnitude: number): number => FAINT * 10 ** (0.4 * (7.5 - magnitude));
export const magnitudeOf = (seen: number): number => 7.5 - 2.5 * Math.log10(seen / FAINT);

/**
 * How complete a catalogue is, by magnitude as seen from the Sun: it has all up to `all`, none from `none` on, and a
 * smoothly falling share between.
 */
export interface Completeness { readonly all: number; readonly none: number }
/** The real stars, as counted against the imagined ones. */
export const STARS_KNOWN: Completeness = { all: 6.8, none: 9.8 };

/** The share of imagined objects to leave out, as the catalogue has them. seen: from the Sun. */
export const knownShare = (seen: number, { all, none }: Completeness): number => 1 - smooth(all, none, magnitudeOf(seen));

/**
 * The light of a star seen as a point: scale times (brightness as seen) to the power, at most `most`. Compressed, as
 * eyes do.
 */
export const GLOW = { scale: 0.13, power: 0.75, most: 9 } as const;
/** A star fades out from the first to the second of these many reaches. */
export const FADE_OUT = [1.5, 2] as const;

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
