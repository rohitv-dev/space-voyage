import { describe, expect, it } from 'vitest';
import { bentPoint, imagesOf } from '../src/render/frontLens';
import { length, normalize, sub, type Vec3 } from '../src/space/vec3';

describe('a point seen past a neutron star', () => {
  const eye: Vec3 = [0, 0, 200];
  const angle = (at: Vec3): number => {
    const way = sub(at, eye);
    return Math.atan2(Math.hypot(way[0], way[1]), -way[2]);
  };

  it('is bent as the sky behind is, when far beyond', () => {
    const far: Vec3 = [3e4, 0, -1e6];
    const [image] = imagesOf({ eye, ball: 0, resolved: 0 } as never, normalize(sub(far, eye)), 1e-4);
    const sky = Math.acos(-image.toward[2]);
    expect(angle(bentPoint(eye, far).at) / sky).toBeCloseTo(1, 1);
  });

  it('is seen beside the star from straight behind, and hardly moves in front', () => {
    expect(length(sub(bentPoint(eye, [0, 0, -18]).at, [0, 0, -18]))).toBeGreaterThan(4);
    expect(length(sub(bentPoint(eye, [18, 0, 100]).at, [18, 0, 100]))).toBeLessThan(0.3);
  });

  it('fades as it passes right behind, where it would leap across the ring', () => {
    expect(bentPoint(eye, [0.01, 0, -100]).light).toBeLessThan(0.01);
    expect(bentPoint(eye, [-0.01, 0, -100]).light).toBeLessThan(0.01);
    expect(bentPoint(eye, [30, 0, -100]).light).toBe(1);
    expect(bentPoint(eye, [0.01, 0, 100]).light).toBe(1);
  });
});
