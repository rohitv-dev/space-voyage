/** Circular orbits around a non-rotating hole. Units: horizon radius = 1, speed of light = 1. */

/** Closest stable orbit, and so the inner edge of the disc. */
export const INNERMOST_STABLE_ORBIT = 3;

/** Radians per unit of far-away time. */
export const orbitalRate = (r: number): number => Math.sqrt(0.5 / r ** 3);

/** Speed of orbiting gas, as seen by someone hovering beside it. */
export const orbitalSpeed = (r: number): number => Math.sqrt(0.5 / (r - 1));

/**
 * Observed / emitted frequency of light from orbiting gas.
 * axialImpact is the part of the impact parameter along the orbit axis: positive when the gas approaches.
 */
export function frequencyShift(r: number, axialImpact: number, observerRadius = Infinity): number {
  return Math.sqrt(1 - 1.5 / r) / (Math.sqrt(1 - 1 / observerRadius) * (1 - orbitalRate(r) * axialImpact));
}

const GRAVITATIONAL_CONSTANT = 6.6743e-11;
const SPEED_OF_LIGHT = 299792458;
const SOLAR_MASS = 1.98847e30;

export const horizonRadiusMetres = (solarMasses: number): number =>
  (2 * GRAVITATIONAL_CONSTANT * SOLAR_MASS * solarMasses) / SPEED_OF_LIGHT ** 2;

export const lightCrossingSeconds = (solarMasses: number): number =>
  horizonRadiusMetres(solarMasses) / SPEED_OF_LIGHT;
