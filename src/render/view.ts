import type { Vec3 } from '../space/vec3';

/** A camera beside a black hole. Position is relative to the hole, in horizon radii. */
export interface View {
  readonly position: Vec3;
  readonly right: Vec3;
  readonly up: Vec3;
  readonly forward: Vec3;
  readonly fov: number; // vertical, degrees
}
