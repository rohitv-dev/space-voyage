import { displacement, type Position } from '../space/frames';
import { add, dot, normalize, scale, type Vec3 } from '../space/vec3';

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

/** The tangent of half the field of view. fov: in degrees. */
export const halfTangent = (fov: number): number => Math.tan((fov * Math.PI) / 360);

/** The camera as seen from a place, in that place's radii. */
export const from = (place: { readonly position: Position; readonly radius: number }, camera: Position): Vec3 =>
  scale(displacement(place.position, camera), 1 / place.radius);

/** The direction through a point of a window, in CSS pixels from its top left. As cameraRay in Camera.ts. */
export function rayThrough({ right, up, forward, fov }: Aim, x: number, y: number, width: number, height: number): Vec3 {
  const tangent = halfTangent(fov);
  const across = ((x / width) * 2 - 1) * ((tangent * width) / height), high = (1 - (y / height) * 2) * tangent;
  return normalize(add(forward, add(scale(right, across), scale(up, high))));
}

/** The opposite, as screenOf there. May lie outside the window. undefined behind the camera. */
export function onScreen({ right, up, forward, fov }: Aim, way: Vec3, width: number, height: number): { x: number; y: number } | undefined {
  const ahead = dot(way, forward);
  if (ahead <= 0) return undefined;
  const tangent = halfTangent(fov);
  const across = dot(way, right) / (ahead * ((tangent * width) / height)), high = dot(way, up) / (ahead * tangent);
  return { x: (across * 0.5 + 0.5) * width, y: (0.5 - high * 0.5) * height };
}
