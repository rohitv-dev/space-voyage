import { describe, expect, it } from 'vitest';
import { dot, length, normalize, type Vec3 } from '../src/space/vec3';
import { edgeWave, KEELER, LEVELS, ringAt, RINGS, ringSun, ringTable, SUN_HEIGHT, TABLE, TEXEL, WAVE } from '../src/world/saturnRings';

const table = ringTable();
/** The entry of the finest level at a distance from Saturn. */
const entry = (km: number) => table.subarray(4 * Math.floor((km - RINGS.from) / TEXEL)).slice(0, 4);

describe('Saturn\'s rings', () => {
  it('have their gaps and edges where they belong', () => {
    for (const gap of [87491, 133589, 137500]) expect(ringAt(gap).hides).toBe(0);
    expect(entry(133589)[3]).toBe(0); // the Encke gap, in the table too
    const [c, b, division, a] = [85000, 108000, 119000, 130000].map((km) => ringAt(km).hides);
    expect(b).toBeGreaterThan(0.85);
    expect(a).toBeGreaterThan(division);
    expect(b).toBeGreaterThan(a);
    expect(a).toBeGreaterThan(c);
    expect(ringAt(136760).hides).toBeGreaterThan(0.5);
    expect(ringAt(136800).hides).toBe(0);
    expect(ringAt(140180).hides).toBeGreaterThan(0.5); // the F ring
  });

  it('keep the true average at every width of their table', () => {
    for (let level = 1; level < LEVELS; level++) {
      const span = 1 << level, i = Math.floor((TABLE / span) * 0.6);
      for (let c = 0; c < 4; c++) {
        let sum = 0;
        for (let k = i * span; k < (i + 1) * span; k++) sum += table[4 * k + c];
        expect(table[4 * (level * TABLE + i) + c]).toBeCloseTo(sum / span, 4);
      }
    }
  });

  it('raise waves ahead of the moon on the inner edge and behind it on the outer one', () => {
    for (const along of [20, 40, 150, 400]) {
      for (const side of [-1, 1] as const) {
        const here = edgeWave(side, -side * along), there = edgeWave(side, side * along);
        expect(Math.abs(here.shift)).toBeGreaterThan(0.1);
        expect(Math.abs(there.shift) + there.height).toBe(0);
      }
    }
    // Sharpest near the moon, then dying away, and never across the gap.
    const highest = (from: number) => Math.max(...Array.from({ length: 200 }, (_, i) => edgeWave(-1, from + (i * WAVE.length) / 200).height));
    expect(highest(0)).toBeGreaterThan(2 * highest(2 * WAVE.length));
    expect(highest(0)).toBeLessThanOrEqual(1.5);
    expect(WAVE.shift).toBeLessThan(KEELER.half);
  });

  it('find the distance from the gap to within metres in 32 bits', () => {
    const f = Math.fround, gap = f(KEELER.middle);
    for (const [eye, x, z] of [[18.25, -35.5, 12], [-20.999, 0.004, 3], [5, -2.5, 900]]) {
      // As rings.wgsl.ts does it: never as radius less radius.
      const out = f(KEELER.middle + eye), d0 = f(eye), px = f(x), pz = f(z);
      const r = f(Math.hypot(f(out + px), pz));
      const d = f(f(f(d0 * f(f(2 * gap) + d0)) + f(f(2 * out) * px) + f(f(px * px) + f(pz * pz))) / f(r + gap));
      expect(Math.abs(d - (Math.hypot(KEELER.middle + eye + x, z) - KEELER.middle))).toBeLessThan(0.01);
    }
  });

  it('are lit low from the sunlit side near Daphnis, and as on the day from afar', () => {
    const pole: Vec3 = [0, 1, 0], sun = normalize([0.8, -0.16, 0.3]);
    const height = (km: number) => (Math.asin(dot(ringSun(sun, pole, km), pole)) * 180) / Math.PI;
    expect(height(10)).toBeCloseTo(-SUN_HEIGHT, 6);
    expect(height(1e6)).toBeCloseTo((Math.asin(sun[1]) * 180) / Math.PI, 6);
    for (let km = 100; km < 3e5; km *= 1.2) {
      expect(height(km * 1.2)).toBeLessThanOrEqual(height(km) + 1e-9);
      expect(length(ringSun(sun, pole, km))).toBeCloseTo(1, 9);
    }
  });
});
