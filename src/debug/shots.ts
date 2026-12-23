import type { View } from '../render/view';
import { cross, type Vec3 } from '../space/vec3';

/** A fixed view of a black hole. Distance is in horizon radii, angles in degrees. */
export interface Shot {
  readonly distance: number;
  readonly elevation: number;
  /** Turn right and up from looking straight at the hole. */
  readonly yaw: number;
  readonly pitch: number;
  readonly fov: number; // vertical
}

export const shots = {
  /** One light-year out. */
  speck: { distance: 7.449e5, elevation: 16, yaw: 0, pitch: 0, fov: 50 },
  'first-shape': { distance: 330, elevation: 16, yaw: 0, pitch: 0, fov: 50 },
  'edge-on': { distance: 34, elevation: 7, yaw: 0, pitch: 0, fov: 36 },
  tilted: { distance: 34, elevation: 32, yaw: 0, pitch: 0, fov: 36 },
  'lensed-stars': { distance: 18, elevation: 9, yaw: 0, pitch: 4, fov: 50 },
  skimming: { distance: 2.2, elevation: 50, yaw: 0, pitch: 68, fov: 68 },
  /** At right angles to the hole, where a tear once appeared. */
  'side-on': { distance: 5, elevation: 35, yaw: 0, pitch: -90, fov: 50 },
  'inside-disc': { distance: 7, elevation: 2.3, yaw: 32, pitch: 0, fov: 68 },
} satisfies Record<string, Shot>;

export type ShotName = keyof typeof shots;

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** The disc lies in the xz plane. */
export function viewFromShot(shot: Shot): View {
  const e = radians(shot.elevation), y = radians(shot.yaw), p = radians(shot.pitch);
  const position: Vec3 = [0, Math.sin(e) * shot.distance, Math.cos(e) * shot.distance];
  const inward: Vec3 = [0, -Math.sin(e), -Math.cos(e)];
  const right0: Vec3 = [1, 0, 0];
  const up0 = cross(right0, inward);
  const mix = (a: Vec3, s: number, b: Vec3, t: number): Vec3 => [a[0] * s + b[0] * t, a[1] * s + b[1] * t, a[2] * s + b[2] * t];
  const level = mix(inward, Math.cos(y), right0, Math.sin(y));
  const right = mix(right0, Math.cos(y), inward, -Math.sin(y));
  const forward = mix(level, Math.cos(p), up0, Math.sin(p));
  return { position, right, forward, up: cross(right, forward), fov: shot.fov };
}
