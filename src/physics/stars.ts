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

/** Radius in solar radii. magnitude: absolute visual. */
export function starRadius(magnitude: number, colour: number): number {
  let temperature = starTemperature(colour);
  // The colour of red dwarfs hardly changes as they get cooler, so their faintness has to tell.
  if (colour > 1.3 && magnitude > 8) temperature = Math.min(temperature, Math.max(2500, 3900 - 135 * (magnitude - 8)));
  // And red supergiants are cooler than their colour says of other stars.
  if (colour > 1.3 && magnitude < -4) temperature = Math.min(temperature, 3600);
  const correction = bolometricCorrection(temperature) - bolometricCorrection(SUN_TEMPERATURE);
  const luminosity = 10 ** (0.4 * (SUN_MAGNITUDE - magnitude - correction));
  return Math.min(1500, Math.max(0.1, Math.sqrt(luminosity) / (temperature / SUN_TEMPERATURE) ** 2));
}
