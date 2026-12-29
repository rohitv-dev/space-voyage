// Reads the spectral type as HYG writes it. What cannot be told for sure is left out rather than guessed.

/** From the most luminous to the least. */
const LUMINOSITY = ['Ia0', 'Ia', 'Iab', 'I', 'Ib', 'II', 'III', 'IV', 'V'];
/** One class, or a range of them such as III/IV, Ib-II, Iab/b, IIIe-IV or III/B6V. */
const CLASSES = /^(?:[\s:penf()]|var)*((?:Ia0|Iab|Ia|IA|Ib|III|II|IV|I|V)(?:(?:[a-z:\s]|\([^)]*\))*[/-]\s*(?:[OBAFGKM](?:\d(?:\.\d)?)?)?(?:Ia0|Iab|Ia|Ib|III|II|IV|I|V|ab|b|a))*)/;

/**
 * { letter, subtype, luminosity } of a spectral type, the last two left out where it gives none. letter is one of OBAFGKM,
 * or D (white dwarf), W (Wolf-Rayet) or sd (subdwarf). undefined for everything else. Of a pair ("+") the first counts;
 * of a range of subtypes the first, and of a range of luminosity classes the least luminous.
 */
export function spectrumOf(text) {
  const spectrum = text.split('+')[0].trim();
  if (/^D[ABCOQZ\d]/.test(spectrum)) return { letter: 'D' };
  if (/^W([NCR]|$)/.test(spectrum)) return { letter: 'W' };
  if (spectrum.startsWith('sd')) return { letter: 'sd' };
  if (spectrum.startsWith('OB')) return undefined;
  const found = /^(sg|[dgc])?([OBAFGKM])\(?(\d(?:\.\d)?)?\)?/.exec(spectrum);
  if (!found) return undefined;
  const [whole, prefix, letter, number] = found;
  const rest = spectrum.slice(whole.length).replace(/^([/-][OBAFGKM]?(\d(\.\d)?)?)+/, '');
  if (/^[\s:]*VI(?![a-z])/.test(rest)) return { letter: 'sd' };
  const classes = CLASSES.exec(rest)?.[1].match(/Ia0|Iab|Ia|IA|Ib|III|II|IV|I|V/g);
  const given = classes && LUMINOSITY[Math.max(...classes.map((one) => LUMINOSITY.indexOf(one === 'IA' ? 'Ia' : one)))];
  const luminosity = given ?? { sg: 'IV', d: 'V', g: 'III', c: 'I' }[prefix];
  return { letter, subtype: number === undefined ? undefined : Number(number), luminosity };
}
