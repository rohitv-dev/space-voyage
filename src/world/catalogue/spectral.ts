/**
 * A star's spectral class in one byte, as tools/catalogue/stars.mjs writes it and the game reads it. Every O and B class
 * the source holds is kept exactly (Ia0 as Ia); A to M only as early or late in their letter, supergiants as I. A byte of
 * 0 is a class that is not known.
 */

export type Luminosity = 'Ia' | 'Iab' | 'Ib' | 'I' | 'II' | 'III' | 'IV' | 'V';

export interface Spectrum {
  /** OBAFGKM, or D (white dwarf), W (Wolf-Rayet) or sd (subdwarf). */
  readonly letter: 'O' | 'B' | 'A' | 'F' | 'G' | 'K' | 'M' | 'D' | 'W' | 'sd';
  readonly subtype?: number;
  readonly luminosity?: Luminosity;
}

const SPECIAL = ['D', 'W', 'sd'] as const;
/** The cool letters, each with no subtype, an early one (0 to 4, read back as 2) or a late one (as 7). */
const COOL = ['A', 'F', 'G', 'K', 'M'] as const;
const PARTS = [undefined, 2, 7] as const;
const COOL_CLASSES = [undefined, 'V', 'IV', 'III', 'II', 'I'] as const;

/** The O and B classes, by luminosity class. A byte is a place in this list, so changing it means converting again. */
const HOT: readonly (readonly [Luminosity | undefined, string])[] = [
  [undefined, 'O O4 O5 O5.5 O6 O6.5 O7 O7.5 O8 O8.5 O9 O9.5 B B0 B0.5 B1 B2 B3 B4 B5 B6 B7 B8 B9 B9.5'],
  ['III', 'O7 O7.5 O9 O9.5 B0 B0.2 B0.5 B0.7 B1 B1.5 B2 B2.5 B3 B4 B5 B6 B7 B8 B8.5 B9 B9.5'],
  ['IV', 'O9 O9.5 B0 B0.2 B0.5 B1 B1.5 B2 B2.5 B3 B4 B5 B6 B7 B8 B9 B9.5'],
  ['V', 'O6.5 O7 O7.5 O8 O8.5 O9 O9.5 B0 B0.5 B0.7 B1 B1.5 B2 B2.5 B3 B4 B5 B6 B6.5 B7 B8 B8.5 B9 B9.5'],
  ['Ia', 'O5 O9 O9.5 B0 B0.5 B1 B1.5 B2 B2.5 B3 B4 B5 B6 B7 B8 B9'],
  ['Ib', 'O8 O9 O9.5 B0 B0.5 B1 B1.5 B2 B2.5 B3 B4 B5 B6 B7 B8 B9 B9.5'],
  ['II', 'O7 O9 O9.5 B0 B0.5 B1 B1.5 B2 B3 B4 B5 B6 B7 B8 B9 B9.5'],
  ['Iab', 'O7 O7.5 O8 O9 O9.5 B0 B0.5 B1 B1.5 B2 B2.5 B3 B4 B5 B6 B7 B8 B9 B9.5'],
  ['I', 'O7 B0 B4'],
];

const CODES: readonly (Spectrum | undefined)[] = [
  undefined,
  ...SPECIAL.map((letter): Spectrum => ({ letter })),
  ...COOL.flatMap((letter) => PARTS.flatMap((subtype) => COOL_CLASSES.map((luminosity): Spectrum => ({ letter, subtype, luminosity })))),
  ...HOT.flatMap(([luminosity, types]) => types.split(' ').map((type): Spectrum => ({
    letter: type[0] as 'O' | 'B', subtype: type.length > 1 ? Number(type.slice(1)) : undefined, luminosity,
  }))),
];

export const decodeSpectrum = (code: number): Spectrum | undefined => CODES[code];

/**
 * A class read from the source. Ia0 is stored as Ia. An O or B class is kept exactly or, if it is not in the list, as not
 * known: a nearby one would give it a temperature it does not have.
 */
export function encodeSpectrum(spectrum: { letter: string; subtype?: number; luminosity?: string } | undefined): number {
  if (!spectrum) return 0;
  const { letter } = spectrum;
  let { subtype, luminosity } = spectrum;
  if ((SPECIAL as readonly string[]).includes(letter)) return CODES.findIndex((one) => one?.letter === letter);
  if (luminosity === 'Ia0') luminosity = 'Ia';
  if (letter !== 'O' && letter !== 'B') {
    if (luminosity === 'Ia' || luminosity === 'Iab' || luminosity === 'Ib') luminosity = 'I';
    if (subtype !== undefined) subtype = subtype < 5 ? 2 : 7;
  }
  return Math.max(0, CODES.findIndex((one) => one?.letter === letter && one.subtype === subtype && one.luminosity === luminosity));
}
