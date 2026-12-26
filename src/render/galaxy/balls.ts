import { sub, type Vec3 } from '../../space/vec3';
import { shapeVectors, slabTop, type GalaxyShape } from '../../world/galaxyShape';
import type { Ball } from '../volumeRect';

/**
 * Outside these balls traceGalaxy sees nothing of a galaxy without a nucleus. All in the lengths of its eye: the radii
 * of the galaxy, or of its full size if it is shrunk.
 */
export function galaxyBalls(shape: GalaxyShape, eye: Vec3): Ball[] {
  const { hoopA, ball: [x, y, z, size] } = shapeVectors(shape);
  // The cylinder and slab that are traced, and a companion's arm, which runs out to it.
  const traced = Math.hypot(hoopA[3] > 0 ? 1.2 : 1.05, slabTop(shape));
  if (size <= 0) return [{ at: [0, 0, 0], radius: traced }];
  // Its glow is worked out along the whole line of a ray, so a little of it shows on the far side of the sky too.
  const at: Vec3 = [x, y, z], behind = sub(eye, sub(at, eye));
  return [{ at: [0, 0, 0], radius: Math.max(traced, Math.hypot(x, z) + 0.2) }, { at, radius: 5 * size }, { at: behind, radius: 5 * size }];
}
