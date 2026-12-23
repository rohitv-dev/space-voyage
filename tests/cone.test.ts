import { describe, expect, it } from 'vitest';
import { coneFreshness, type Cone } from '../src/render/galaxy/cone';
import type { Vec3 } from '../src/space/vec3';

/** A direction this many radians from straight ahead. */
const at = (angle: number): Vec3 => [Math.sin(angle), 0, Math.cos(angle)];
const cone = (radius: number, middle = 0): Cone => ({ axis: at(middle), radius });
const none = cone(0);
const rays = Array.from({ length: 61 }, (_, i) => (i - 30) * 0.05);

describe('ground coming out from behind a planet', () => {
  it('counts for itself at first, and less the longer it has been out, while leaving', () => {
    const fresh = (angle: number) => coneFreshness(at(angle), cone(0.49), cone(0.5));
    expect(fresh(0.48)).toBe(-1); // still hidden
    expect(fresh(0.495)).toBe(1); // hidden a frame ago
    expect(fresh(0.51)).toBeCloseTo(1 / 3, 6); // out for 2 frames
    expect(fresh(0.59)).toBeCloseTo(1 / 11, 6); // and for 10
    expect(fresh(2)).toBeLessThan(0.01);
  });

  it('is left alone while approaching, and when only the camera turns', () => {
    // Turning moves pixels, not directions: the cone stays as it was.
    for (const before of [cone(0.49), cone(0.5)]) {
      for (const angle of rays) {
        const value = coneFreshness(at(angle), cone(0.5), before);
        expect(value === -1 || value === 0, `${angle}`).toBe(true);
      }
    }
  });

  it('shows on the trailing side only, while passing', () => {
    const now = cone(0.5, 0.01), before = cone(0.5);
    expect(coneFreshness(at(-0.495), now, before)).toBe(1);
    expect(coneFreshness(at(-0.6), now, before)).toBeGreaterThan(0);
    expect(coneFreshness(at(0.6), now, before)).toBe(0);
  });

  it('counts for itself when the disc vanishes, or another one takes over', () => {
    for (const now of [none, cone(0.2, 1.2)]) {
      expect(coneFreshness(at(0.3), now, cone(0.5))).toBe(1);
      const outside = coneFreshness(at(-1), now, cone(0.5));
      expect(outside).toBeGreaterThanOrEqual(0);
      expect(outside).toBeLessThan(1);
    }
    expect(coneFreshness(at(-1), none, cone(0.5))).toBe(0);
  });

  it('has nothing to renew when there was no disc', () => {
    for (const angle of rays) expect(coneFreshness(at(angle), none, none)).toBe(0);
    expect(coneFreshness(at(0.1), cone(0.5), none)).toBe(-1); // hidden now: its past is kept
    expect(coneFreshness(at(1), cone(0.5), none)).toBe(0);
  });

  it('takes small cones exactly', () => expect(coneFreshness(at(2.000001e-3), cone(2e-3), cone(2.000002e-3))).toBeGreaterThan(0.4));
});
