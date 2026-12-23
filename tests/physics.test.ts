import { beforeAll, describe, expect, it } from 'vitest';
import { frequencyShift, horizonRadiusMetres, lightCrossingSeconds, orbitalRate, orbitalSpeed } from '../src/physics/orbits';
import {
  angleFromInfinity, closestApproach, CRITICAL_IMPACT, deflection, distanceFromApsis, finalAngle, impactFromView, pathFromImpact,
} from '../src/physics/schwarzschild';
import { buildTable, lookupAngle, lookupEnd, lookupRadius, radiusAtAngle, type LightTable } from '../src/physics/table';

const PIXEL = 0.9e-3; // radians, 100 degree view at 1080p

describe('light bending', () => {
  it('gives the known shadow radius', () => {
    expect(CRITICAL_IMPACT).toBeCloseTo(2.598, 3);
    expect(pathFromImpact(2.597).kind).toBe('capture');
    expect(pathFromImpact(2.599).kind).toBe('scatter');
    expect(closestApproach(1e-12)).toBeCloseTo(2 / 3, 5); // the photon sphere, r = 1.5
  });

  it("matches Einstein's formula for distant rays", () => {
    for (const b of [1e3, 1e4]) expect(deflection(b) / (2 / b)).toBeCloseTo(1 + (15 * Math.PI) / 32 / b, 5);
  });

  it('matches the strong-field formula close to the photon ring', () => {
    const excess = 1e-5;
    const expected = -Math.log(excess) + Math.log(216 * (7 - 4 * Math.sqrt(3))) - Math.PI;
    expect(deflection(CRITICAL_IMPACT * (1 + excess))).toBeCloseTo(expected, 3);
  });

  it('agrees with direct integration of the path equation', () => {
    for (const b of [0.3, 1.5, 2.55, 2.59, 2.61, 3, 6, 40]) {
      const path = pathFromImpact(b);
      const phi = finalAngle(path) * 0.7;
      expect(angleFromInfinity(path, radiusAtAngle(path, phi, 4000), 4000)).toBeCloseTo(phi, 5);
    }
  });

  it('gives a hovering observer the right shadow size', () => {
    const r = 10;
    const delta = Math.PI - Math.asin((CRITICAL_IMPACT * Math.sqrt(1 - 1 / r)) / r);
    expect(impactFromView(r, delta)).toBeCloseTo(CRITICAL_IMPACT, 10);
  });
});

describe('orbiting gas', () => {
  it('moves at half the speed of light at the inner edge', () => expect(orbitalSpeed(3)).toBeCloseTo(0.5, 12));
  it('has the known face-on frequency shift', () => expect(frequencyShift(3, 0)).toBeCloseTo(Math.SQRT1_2, 12));
  it('looks brighter when approaching', () => {
    expect(frequencyShift(4, 3)).toBeGreaterThan(frequencyShift(4, 0));
    expect(frequencyShift(4, -3)).toBeLessThan(frequencyShift(4, 0));
  });
  it('matches the published size of Sgr A* and a 33 minute inner orbit', () => {
    expect(horizonRadiusMetres(4.3e6) / 1e9).toBeCloseTo(12.7, 1);
    expect(((2 * Math.PI) / orbitalRate(3)) * lightCrossingSeconds(4.3e6) / 60).toBeCloseTo(32.6, 1);
  });
});

describe('lookup table', () => {
  let table: LightTable;
  beforeAll(() => { table = buildTable(); });

  // From far outside to very close to the photon ring, on both sides.
  const impacts = [0.05, 0.7, 1.9, 2.4, 2.59, 2.597, 2.5982, 2.5985, 2.602, 2.65, 3.1, 5.3, 17, 90, 700];

  it('bends light to within a tenth of a pixel', () => {
    for (const b of impacts) {
      const path = pathFromImpact(b);
      const error = Math.abs(lookupEnd(table, path) - finalAngle(path));
      // Close to critical, neighbouring pixels differ hugely, so compare against that spread.
      const spread = Math.max(PIXEL, Math.abs(finalAngle(pathFromImpact(b * (1 + 1e-4))) - finalAngle(path)));
      expect(error, `b=${b}`).toBeLessThan(0.1 * spread);
    }
  });

  it('has no jump where rays switch from inbound to outbound', () => {
    for (const r of [1.7, 2.4, 4, 9]) {
      const delta = Math.PI / 2 + 2e-4; // a fifth of a pixel from exactly side-on
      const path = pathFromImpact(impactFromView(r, delta));
      const apsis = closestApproach(path.epsilon);
      const s = distanceFromApsis(1 / r, delta, apsis);
      expect(s, `r=${r}`).toBeCloseTo(Math.sqrt(1 - 1 / r / apsis), 6);
      // The camera angle must land within a tenth of a pixel of the true one.
      const angle = lookupAngle(table, path, apsis * (1 - s * s));
      const jump = 2 * (lookupEnd(table, path) - angle);
      expect(Math.abs(jump - 2 * (finalAngle(path) - angleFromInfinity(path, 1 / r))), `r=${r}`).toBeLessThan(1e-4);
    }
  });

  it('finds the radius to within 0.2% across the disc', () => {
    for (const b of impacts) {
      const path = pathFromImpact(b);
      for (const r of [3.05, 5, 8, 12.3]) {
        if (path.kind === 'scatter' && 1 / r > closestApproach(path.epsilon) * 0.98) continue;
        const phi = angleFromInfinity(path, 1 / r, 2000);
        expect(lookupAngle(table, path, 1 / r), `angle b=${b} r=${r}`).toBeCloseTo(phi, 3);
        expect(Math.abs(1 / lookupRadius(table, path, phi) / r - 1), `radius b=${b} r=${r}`).toBeLessThan(2e-3);
      }
    }
  });
});

describe('weak bending far from the hole', () => {
  it('matches the exact deflection where the sky switches to it', () => {
    for (const b of [15, 20, 30, 100]) {
      const series = 2 / b + (15 * Math.PI) / 16 / b ** 2 + 16 / 3 / b ** 3;
      expect(Math.abs(series - deflection(b)), `b=${b}`).toBeLessThan(b < 20 ? 3e-4 : 1e-4);
    }
  });
});
