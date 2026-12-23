import type { View } from '../render/view';
import { cross, normalize, type Vec3 } from '../space/vec3';

/** Repeatable camera moves for checking frame reuse. Each takes a view and a time in seconds. */
export const moves = {
  still: (view: View) => view,
  orbit: (view: View, t: number) => turn(view, 0.25 * t, true),
  approach: (view: View, t: number): View =>
    ({ ...view, position: view.position.map((x) => x * Math.exp(-0.25 * t)) as unknown as Vec3 }),
  /** At the speed of an automatic flight. */
  leave: (view: View, t: number): View =>
    ({ ...view, position: view.position.map((x) => x * Math.exp(0.42 * t)) as unknown as Vec3 }),
  look: (view: View, t: number) => turn(view, 0.5 * t, false),
};
export type MoveName = keyof typeof moves;

/** Turns the view around the disc's axis, with or without moving the camera round too. */
function turn(view: View, angle: number, travel: boolean): View {
  const c = Math.cos(angle), s = Math.sin(angle);
  const spin = (v: Vec3): Vec3 => [v[0] * c + v[2] * s, v[1], v[2] * c - v[0] * s];
  const forward = normalize(spin(view.forward)), right = normalize(spin(view.right));
  return { ...view, position: travel ? spin(view.position) : view.position, forward, right, up: cross(right, forward) };
}
