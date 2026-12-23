/** Typical distance between the middles of two voids, in megaparsecs. */
const BUBBLE = 46;
/** A bubble reaches out up to this much further than its neighbours, in the same steps. This makes sizes uneven. */
const UNEVEN = 0.3;
/** Nearest first, so that most of the search can be skipped. */
const AROUND = [0, -1, 1, -2, 2];

/** One whole number from a few others. Shorter than mixSeed, because it runs dozens of times per galaxy. */
function hash(seed: number, i: number, j: number, k: number): number {
  let h = Math.imul(i, 0x8da6b343) ^ Math.imul(j, 0xd8163841) ^ Math.imul(k, 0xcb1ab31f) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * How likely a galaxy is at a point, 0..1. Space is divided between scattered bubbles, the voids. Galaxies gather
 * where bubbles meet: a few on the walls between two, more along the threads between three, most in the knots
 * between four. Each thread and knot has its own strength, and slow waves bend everything out of line.
 */
export function webDensity(seed: number, x: number, y: number, z: number): number {
  const phase = (seed % 1000) * 0.37;
  const u = x / BUBBLE, v = y / BUBBLE, w = z / BUBBLE;
  const px = u + 0.11 * Math.sin(v * 4.3 + phase) + 0.05 * Math.sin(w * 10.7 - phase);
  const py = v + 0.11 * Math.sin(w * 4.9 + phase * 1.3) + 0.05 * Math.sin(u * 9.1 + phase);
  const pz = w + 0.11 * Math.sin(u * 3.7 - phase) + 0.05 * Math.sin(v * 11.9 + phase * 1.7);
  const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
  // The four nearest bubbles, and a number that names each.
  let d1 = 99, d2 = 99, d3 = 99, d4 = 99, n1 = 0, n2 = 0, n3 = 0, n4 = 0;
  for (const c of AROUND) {
    const k = cz + c, rz = Math.max(k - pz, pz - k - 1, 0);
    if (rz - UNEVEN > d4) continue;
    for (const b of AROUND) {
      const j = cy + b, ry = Math.max(j - py, py - j - 1, 0);
      if (d4 < 9 && rz * rz + ry * ry > (d4 + UNEVEN) ** 2) continue;
      for (const a of AROUND) {
        const i = cx + a, rx = Math.max(i - px, px - i - 1, 0);
        if (d4 < 9 && rz * rz + ry * ry + rx * rx > (d4 + UNEVEN) ** 2) continue;
        const h = hash(seed, i, j, k);
        const dx = i + (h & 1023) / 1023 - px, dy = j + ((h >>> 10) & 1023) / 1023 - py, dz = k + ((h >>> 20) & 1023) / 1023 - pz;
        const n = Math.imul(h, 0x9e3779b1) >>> 8;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) - (UNEVEN * (n & 255)) / 255;
        if (d < d1) { d4 = d3; n4 = n3; d3 = d2; n3 = n2; d2 = d1; n2 = n1; d1 = d; n1 = n; }
        else if (d < d2) { d4 = d3; n4 = n3; d3 = d2; n3 = n2; d2 = d; n2 = n; }
        else if (d < d3) { d4 = d3; n4 = n3; d3 = d; n3 = n; }
        else if (d < d4) { d4 = d; n4 = n; }
      }
    }
  }
  // The same bubbles meet all along a thread, so their sum gives it one strength from end to end.
  const own = (sum: number) => (hash(seed, sum, 0, 0) & 1023) / 1023;
  const wall = Math.exp(-(d2 - d1) / 0.04), thread = Math.exp(-(d3 - d1) / 0.042), knot = Math.exp(-(d4 - d1) / 0.09);
  return Math.min(1, 0.0012 + 0.012 * wall + (0.08 + 0.6 * own(n1 + n2 + n3) ** 2) * thread + (0.5 + 1.1 * own(n1 + n2 + n3 + n4)) * knot);
}
