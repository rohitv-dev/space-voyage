import { mixSeed } from './random';

/** Typical width of an empty bubble, in megaparsecs. */
const BUBBLE = 55;

/**
 * How likely a galaxy is at a point, 0..1. Space is divided between scattered bubble centres. Galaxies gather
 * where bubbles meet: a few on the walls between two, more along the threads between three, most in the knots
 * between four.
 */
export function webDensity(seed: number, x: number, y: number, z: number): number {
  const px = x / BUBBLE, py = y / BUBBLE, pz = z / BUBBLE;
  const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
  let d1 = 99, d2 = 99, d3 = 99, d4 = 99;
  for (let k = cz - 1; k <= cz + 1; k++) for (let j = cy - 1; j <= cy + 1; j++) for (let i = cx - 1; i <= cx + 1; i++) {
    const h = mixSeed(seed, i, j, k);
    const dx = i + (h & 1023) / 1023 - px, dy = j + ((h >>> 10) & 1023) / 1023 - py, dz = k + ((h >>> 20) & 1023) / 1023 - pz;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < d1) { d4 = d3; d3 = d2; d2 = d1; d1 = d; }
    else if (d < d2) { d4 = d3; d3 = d2; d2 = d; }
    else if (d < d3) { d4 = d3; d3 = d; }
    else if (d < d4) d4 = d;
  }
  const near = (gap: number, width: number) => Math.exp(-((gap / width) ** 2));
  const wall = near(d2 - d1, 0.07), thread = near(d3 - d1, 0.13), knot = near(d4 - d1, 0.2);
  return Math.min(1, 0.004 + 0.05 * wall + 0.4 * thread + 0.9 * knot);
}
