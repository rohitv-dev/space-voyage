import { Vector2, Vector3 } from 'three/webgpu';
import { uniform, wgslFn } from 'three/tsl';
import type { View } from './view';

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

const pose = () => ({
  eye: uniform(new Vector3()), right: uniform(new Vector3()), up: uniform(new Vector3()), forward: uniform(new Vector3()),
});

/** The camera as shaders see it. Every pass shares one. */
export class Camera {
  readonly now = pose();
  /** One frame ago. */
  readonly before = pose();
  readonly scale = uniform(new Vector2(1, 1));
  /** Size of the picture, in pixels. */
  readonly size = uniform(new Vector2(1, 1));
  /** Angle that one pixel covers, in radians. */
  readonly pixelAngle = uniform(0);

  /** cut: the camera jumped, so there is no earlier position. */
  update(view: View, cut: boolean): void {
    const values = { eye: view.position, right: view.right, up: view.up, forward: view.forward };
    for (const key of ['eye', 'right', 'up', 'forward'] as const) {
      const now = this.now[key].value, before = this.before[key].value;
      before.copy(now);
      now.set(...values[key]);
      if (cut) before.copy(now);
    }
    const tangent = Math.tan((view.fov * Math.PI) / 360);
    const { x: width, y: height } = this.size.value;
    this.scale.value.set((tangent * width) / height, tangent);
    this.pixelAngle.value = (2 * tangent) / height;
  }
}
