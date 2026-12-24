import { describe, expect, it } from 'vitest';
import { FACES } from '../src/render/runaway/atlas';
import { cross } from '../src/space/vec3';

describe('the sky round a point', () => {
  // A face turned wrong would mirror its part of the sky, and one out of order would be read for another.
  it('has six views in the order the shader looks them up, each the right way round', () => {
    FACES.forEach(({ forward, right, up }, i) => {
      expect(forward[i >> 1]).toBe(i % 2 ? -1 : 1);
      expect(cross(right, forward).map((v) => v + 0)).toEqual(up);
    });
  });
});
