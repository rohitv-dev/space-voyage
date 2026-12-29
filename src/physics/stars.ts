/** The size of a real star, estimated from how bright it looks in visible light and its colour. */

const SUN_TEMPERATURE = 5772; // kelvin
const SUN_MAGNITUDE = 4.83;

/** Surface temperature in kelvin from the B-V colour (Ballesteros 2012, EPL 97, 34008). */
export function starTemperature(colour: number): number {
  const c = 0.92 * Math.min(2.2, Math.max(-0.4, colour));
  return 4600 * (1 / (c + 1.7) + 1 / (c + 0.62));
}

/**
 * Bolometric correction, the light outside what the eye sees, by temperature. Rounded from the usual tables, such as
 * Pecaut and Mamajek (2013).
 */
const CORRECTIONS: readonly (readonly [number, number])[] = [
  [2500, -5], [2900, -3.7], [3200, -2.6], [3500, -2], [3800, -1.65], [4000, -1.25], [4500, -0.6], [5000, -0.35], [5772, -0.1],
  [6500, -0.02], [7500, -0.03], [8500, -0.12], [10000, -0.4], [15000, -1.3], [20000, -2], [30000, -3], [45000, -4],
];

export function bolometricCorrection(temperature: number): number {
  const i = CORRECTIONS.findIndex(([at]) => temperature <= at);
  if (i === 0) return CORRECTIONS[0][1];
  if (i < 0) return CORRECTIONS[CORRECTIONS.length - 1][1];
  const [a, low] = CORRECTIONS[i - 1], [b, high] = CORRECTIONS[i];
  return low + ((temperature - a) / (b - a)) * (high - low);
}

/**
 * The B-V colour of an unreddened O or early B star with its temperature, rounded, after Pecaut and Mamajek (2013).
 * starTemperature falls far short for these.
 */
const HOT: readonly (readonly [number, number])[] = [[-0.32, 38000], [-0.3, 31500], [-0.26, 25000], [-0.22, 21500], [-0.17, 15700]];

/** Surface temperature in kelvin of a blue star, from its B-V colour. */
export function hotTemperature(colour: number): number {
  const i = HOT.findIndex(([at]) => colour <= at);
  if (i === 0) return HOT[0][1];
  if (i < 0) return HOT[HOT.length - 1][1];
  const [a, low] = HOT[i - 1], [b, high] = HOT[i];
  return low + ((colour - a) / (b - a)) * (high - low);
}

/**
 * Effective temperature of O and B stars by spectral type: kelvin against the type as a number, O3 as 3, B0 as 10, B9 as
 * 19. Rounded. Supergiants: the observational O scale of Martins, Schaerer and Hillier (2005, A&A 436, 1049), Crowther,
 * Lennon and Walborn (2006, A&A 446, 279) for B0 to B3, and for later types about Markova and Puls (2008, A&A 478, 823).
 * All others: the giants of Martins and others for O; for B the dwarf scale of Pecaut and Mamajek (2013), from which B
 * giants differ little, but cooler at B0 and B0.5 so that it joins the O giants.
 */
const SUPERGIANTS: readonly (readonly [number, number])[] = [
  [3, 42200], [6, 36800], [9.5, 30500], [10, 27500], [10.5, 26000], [11, 21500], [11.5, 20500], [12, 18500], [12.5, 16500],
  [13, 15500], [15, 13500], [18, 12000], [19, 10500],
];
const GIANTS: readonly (readonly [number, number])[] = [
  [3, 44500], [6, 38200], [9.5, 30800], [10, 29000], [10.5, 27500], [11, 26000], [11.5, 24800], [12, 20600], [12.5, 18500],
  [13, 17000], [15, 15700], [16, 14500], [17, 14000], [18, 12300], [19, 10700], [19.5, 10400],
];

/** Surface temperature in kelvin of an O or B star of this type, supergiant or not. */
export function typeTemperature(letter: 'O' | 'B', subtype: number, supergiant: boolean): number {
  const scale = supergiant ? SUPERGIANTS : GIANTS, place = (letter === 'B' ? 10 : 0) + subtype;
  const i = scale.findIndex(([at]) => place <= at);
  if (i === 0) return scale[0][1];
  if (i < 0) return scale[scale.length - 1][1];
  const [a, low] = scale[i - 1], [b, high] = scale[i];
  return low + ((place - a) / (b - a)) * (high - low);
}

/** Luminosity in Suns, all wavelengths. magnitude: absolute visual. */
export function bolometricLuminosity(magnitude: number, temperature: number): number {
  const correction = bolometricCorrection(temperature) - bolometricCorrection(SUN_TEMPERATURE);
  return 10 ** (0.4 * (SUN_MAGNITUDE - magnitude - correction));
}

/** Radius in solar radii of a ball this hot that shines so much (in Suns). */
export const radiusOf = (luminosity: number, temperature: number): number => Math.sqrt(luminosity) / (temperature / SUN_TEMPERATURE) ** 2;

/** Radius in solar radii. magnitude: absolute visual. */
export function starRadius(magnitude: number, colour: number): number {
  let temperature = starTemperature(colour);
  // The colour of red dwarfs hardly changes as they get cooler, so their faintness has to tell.
  if (colour > 1.3 && magnitude > 8) temperature = Math.min(temperature, Math.max(2500, 3900 - 135 * (magnitude - 8)));
  // And red supergiants are cooler than their colour says of other stars.
  if (colour > 1.3 && magnitude < -4) temperature = Math.min(temperature, 3600);
  return Math.min(1500, Math.max(0.1, radiusOf(bolometricLuminosity(magnitude, temperature), temperature)));
}
