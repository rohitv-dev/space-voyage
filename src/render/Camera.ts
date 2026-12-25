import { Vector2, Vector3 } from 'three/webgpu';
import { uniform, wgslFn } from 'three/tsl';
import type { Vec3 } from '../space/vec3';
import { halfTangent, type Aim } from './view';

/** screen is 0..1 from the top left. scale is the tangent of half the field of view, across and up. */
export const cameraRay = wgslFn(/* wgsl */ `
fn cameraRay(screen: vec2f, right: vec3f, up: vec3f, forward: vec3f, scale: vec2f) -> vec3f {
  let ndc = (screen * 2.0 - 1.0) * vec2f(1.0, -1.0) * scale;
  return normalize(forward + right * ndc.x + up * ndc.y);
}`);

/** The opposite: where a direction falls on screen. */
export const screenOf = wgslFn(/* wgsl */ `
fn screenOf(ray: vec3f, right: vec3f, up: vec3f, forward: vec3f, scale: vec2f) -> vec2f {
  let ndc = vec2f(dot(ray, right), -dot(ray, up)) / (max(dot(ray, forward), 1e-3) * scale);
  return ndc * 0.5 + 0.5;
}`);

/** The three directions of a view, as uniforms. */
export const directions = () => ({ right: uniform(new Vector3()), up: uniform(new Vector3()), forward: uniform(new Vector3()) });

/** Sets one view's directions from another's, each as `turn` has it: in the axes of whoever draws. */
export function turnDirections(to: ReturnType<typeof directions>, from: ReturnType<typeof directions>, turn: (way: Vec3) => Vec3): void {
  for (const key of ['right', 'up', 'forward'] as const) to[key].value.set(...turn(from[key].value.toArray()));
}

/** Where the camera looks, as shaders see it. Every layer shares one. Positions differ per layer: see Eye. */
export class Camera {
  readonly now = directions();
  /** One frame ago. */
  readonly before = directions();
  readonly scale = uniform(new Vector2(1, 1));
  /** Size of the picture, in pixels. */
  readonly size = uniform(new Vector2(1, 1));
  /** Angle that one pixel covers, in radians. */
  readonly pixelAngle = uniform(0);

  /** cut: the camera jumped, so there is no earlier direction. */
  update(aim: Aim, cut: boolean): void {
    for (const key of ['right', 'up', 'forward'] as const) {
      const now = this.now[key].value, before = this.before[key].value;
      before.copy(now);
      now.set(...aim[key]);
      if (cut) before.copy(now);
    }
    const tangent = halfTangent(aim.fov);
    const { x: width, y: height } = this.size.value;
    this.scale.value.set((tangent * width) / height, tangent);
    this.pixelAngle.value = (2 * tangent) / height;
  }
}

/** The camera's position as one layer sees it: from its own origin, in its own unit, so that the numbers stay small. */
export class Eye {
  readonly now = uniform(new Vector3());
  /** One frame ago. */
  readonly before = uniform(new Vector3());

  update(position: Vec3, cut: boolean): void {
    this.before.value.copy(this.now.value);
    this.now.value.set(...position);
    if (cut) this.before.value.copy(this.now.value);
  }
}
