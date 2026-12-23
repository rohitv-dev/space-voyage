import {
  HalfFloatType, RGBAFormat, StorageTexture, Vector3, Vector4, type Data3DTexture, type WebGPURenderer,
} from 'three/webgpu';
import { Fn, float, globalId, sampler, texture, texture3D, textureStore, uniform, uvec2, vec2, wgslFn } from 'three/tsl';
import { lightCrossingSeconds } from '../../physics/orbits';
import type { View } from '../../debug/shots';
import type { BlackHole } from '../../world/types';
import { createLightTable } from './lightTable';
import { createNoise } from './noise';
import { traceBlackHole } from './trace.wgsl';

const cameraRay = wgslFn(/* wgsl */ `
fn cameraRay(pixel: vec2f, size: vec2f, right: vec3f, up: vec3f, forward: vec3f, tanHalf: f32) -> vec3f {
  let ndc = (pixel / size * 2.0 - 1.0) * vec2f(size.x / size.y, -1.0) * tanHalf;
  return normalize(forward + right * ndc.x + up * ndc.y);
}`);

/** Low-discrepancy value that differs per pixel, to hide stepping. */
const pixelJitter = wgslFn(/* wgsl */ `
fn pixelJitter(pixel: vec2f) -> f32 { return fract(52.9829189 * fract(dot(pixel, vec2f(0.06711056, 0.00583715)))); }`);

/** Draws one black hole and its disc into a texture, at any resolution. */
export class BlackHolePass {
  readonly output: StorageTexture;
  readonly table: StorageTexture;
  readonly maxSteps = uniform(48);
  private readonly noise: Data3DTexture = createNoise(7);
  private readonly eye = uniform(new Vector3());
  private readonly right = uniform(new Vector3());
  private readonly up = uniform(new Vector3());
  private readonly forward = uniform(new Vector3());
  private readonly tanHalf = uniform(1);
  private readonly disc = uniform(new Vector4());
  private readonly look = uniform(new Vector4());
  private readonly compute;

  constructor(private readonly renderer: WebGPURenderer, readonly width: number, readonly height: number, readonly flat = false) {
    this.table = createLightTable(renderer);
    this.output = new StorageTexture(width, height);
    this.output.format = RGBAFormat;
    this.output.type = HalfFloatType;
    this.output.generateMipmaps = false;
    const lut = texture(this.table);
    const noise = texture3D(this.noise);
    this.compute = Fn(() => {
      const pixel = vec2(globalId.xy).add(0.5);
      const ray = cameraRay({
        pixel, size: vec2(width, height), right: this.right, up: this.up, forward: this.forward, tanHalf: this.tanHalf,
      });
      textureStore(this.output, uvec2(globalId.xy), traceBlackHole({
        lut, lutSampler: sampler(lut), noise, noiseSampler: sampler(noise),
        eye: this.eye, ray, disc: this.disc, look: this.look, jitter: pixelJitter({ pixel }), maxSteps: float(this.maxSteps),
      }));
    })().compute([Math.ceil(width / 8), Math.ceil(height / 8), 1], [8, 8]);
  }

  render(hole: BlackHole, view: View, seconds: number): void {
    this.eye.value.set(...view.position);
    this.right.value.set(...view.right);
    this.up.value.set(...view.up);
    this.forward.value.set(...view.forward);
    this.tanHalf.value = Math.tan((view.fov * Math.PI) / 360);
    this.disc.value.set(hole.discInner, hole.discOuter, hole.discThickness, hole.temperature);
    const time = (seconds * hole.timeScale) / lightCrossingSeconds(hole.solarMasses);
    this.look.value.set(hole.brightness, hole.dopplerStrength, time, this.flat ? 0 : 1);
    this.renderer.compute(this.compute);
  }
}
