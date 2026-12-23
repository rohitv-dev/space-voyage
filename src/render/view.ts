import { displacement, type Position } from '../space/frames';
import { scale, type Vec3 } from '../space/vec3';

/** Which way a camera looks. */
export interface Aim {
  readonly right: Vec3;
  readonly up: Vec3;
  readonly forward: Vec3;
  readonly fov: number; // vertical, degrees
}

/** A camera beside a place. Position is relative to the place, in its radii. */
export interface View extends Aim { readonly position: Vec3 }

/** A camera anywhere in space. */
export interface Pose extends Aim { readonly position: Position }

/** The camera as seen from a place, in that place's radii. */
export const from = (place: { readonly position: Position; readonly radius: number }, camera: Position): Vec3 =>
  scale(displacement(place.position, camera), 1 / place.radius);
