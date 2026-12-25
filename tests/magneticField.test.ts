import { describe, expect, it } from 'vitest';
import { move } from '../src/space/frames';
import { length } from '../src/space/vec3';
import { neutronPlaces } from '../src/world/handcrafted';
import { fieldLines, GONE_BEYOND, LOOPS, neutronBeside, OPEN, POINTS } from '../src/world/magneticField';

describe('field lines of a neutron star', () => {
  const lines = fieldLines(), loops = LOOPS.reduce((sum, { count }) => sum + count, 0);

  it('are those of a dipole: r / sin² of the angle from the magnetic axis stays the same along each', () => {
    for (const { points, light } of lines) {
      expect(points).toHaveLength(POINTS);
      expect(light).toHaveLength(POINTS);
      const shares = points.map((point) => (point[0] ** 2 + point[2] ** 2) / length(point) ** 3); // sin² / r
      for (const share of shares) expect(share).toBeCloseTo(shares[0], 9);
    }
  });

  it('close from the surface back to the surface, or leave a pole and fade out', () => {
    for (const { points } of lines.slice(0, loops)) {
      expect(length(points[0])).toBeCloseTo(1, 9);
      expect(length(points[POINTS - 1])).toBeCloseTo(1, 9);
      // North to south.
      expect(points[0][1]).toBeCloseTo(-points[POINTS - 1][1], 9);
    }
    const open = lines.slice(loops);
    expect(open).toHaveLength(2 * (OPEN.count + 1));
    expect(open.filter(({ points }) => points[0][1] > 0)).toHaveLength(OPEN.count + 1);
    for (const { points, light } of open) {
      expect(length(points[0])).toBeCloseTo(1, 9);
      expect(length(points[POINTS - 1])).toBeCloseTo(OPEN.to, 9);
      expect(light[POINTS - 1]).toBe(0);
    }
  });

  it('are offered beside a neutron star only', () => {
    const [star] = neutronPlaces;
    const off = (radii: number) => move(star.position, [radii * star.radius, 0, 0]);
    expect(neutronBeside(neutronPlaces, off(8))).toMatchObject({ place: star });
    expect(neutronBeside(neutronPlaces, off(8))!.distance).toBeCloseTo(8, 6);
    expect(neutronBeside(neutronPlaces, off(GONE_BEYOND * 1.01))).toBeUndefined();
  });
});
