import { describe, expect, it } from 'vitest';
import { solveKepler } from '../src/physics/kepler';

describe("Kepler's equation", () => {
  it('is solved for round and for very thin ovals', () => {
    for (const e of [0, 0.0167, 0.2056, 0.9, 0.99, 0.999]) {
      for (let mean = -Math.PI; mean <= Math.PI; mean += Math.PI / 180) {
        const E = solveKepler(mean, e);
        expect(E - e * Math.sin(E), `${e} ${mean}`).toBeCloseTo(mean, 9);
      }
      expect(solveKepler(1e-4, e) - e * Math.sin(solveKepler(1e-4, e))).toBeCloseTo(1e-4, 12);
    }
  });
});
