import {
  HalfFloatType, MeshBasicNodeMaterial, QuadMesh, RGBAFormat, StorageTexture, Vector2, Vector3, Vector4,
  type Data3DTexture, type Node, type WebGPURenderer,
} from 'three/webgpu';
import {
  Fn, globalId, sampler, screenCoordinate, texture, texture3D, textureLoad, textureStore, uniform, uvec2, vec2, wgslFn,
} from 'three/tsl';
import { horizonRadiusMetres, lightCrossingSeconds } from '../../physics/orbits';
import { LIGHT_YEAR } from '../../space/units';
import type { Stars } from '../../world/stars';
import type { BlackHole } from '../../world/types';
import { StarField } from '../sky/StarField';
import type { View } from '../view';
import { accumulateLayer } from './accumulate.wgsl';
import { compositeBlackHole } from './composite.wgsl';
import { createLightTable } from './lightTable';
import { createNoise } from './noise';
import { readLensedLayer, readMotion, traceBlackHole } from './trace.wgsl';

/** screen is 0..1 from the top left. scale is the tangent of half the field of view, across and up. */
const cameraRay = wgslFn(/* wgsl */ `
fn cameraRay(screen: vec2f, right: vec3f, up: vec3f, forward: vec3f, scale: vec2f) -> vec3f {
  let ndc = (screen * 2.0 - 1.0) * vec2f(1.0, -1.0) * scale;
  return normalize(forward + right * ndc.x + up * ndc.y);
}`);

/** The opposite: where a direction falls on screen. */
const screenOf = wgslFn(/* wgsl */ `
fn screenOf(ray: vec3f, right: vec3f, up: vec3f, forward: vec3f, scale: vec2f) -> vec2f {
  let ndc = vec2f(dot(ray, right), -dot(ray, up)) / (max(dot(ray, forward), 1e-3) * scale);
  return ndc * 0.5 + 0.5;
}`);

/** Low-discrepancy value that differs per pixel and frame, to turn step edges into fine noise. */
const stepJitter = wgslFn(/* wgsl */ `
fn stepJitter(pixel: vec2f, frame: f32) -> f32 {
  let still = fract(52.9829189 * fract(dot(pixel, vec2f(0.06711056, 0.00583715))));
  return fract(still + frame * 0.61803399);
}`);

function halton(index: number, base: number): number {
  let result = 0;
  for (let f = 1 / base, i = index; i > 0; i = Math.floor(i / base), f /= base) result += f * (i % base);
  return result;
}

function storage(width: number, height: number): StorageTexture {
  const result = new StorageTexture(width, height);
  result.format = RGBAFormat;
  result.type = HalfFloatType;
  result.generateMipmaps = false;
  return result;
}

const vector = () => uniform(new Vector3());
const OFFSETS = 32;

/**
 * Draws one black hole and the sky behind it. Passes:
 *   sky         stars, with their light bent around the hole
 *   trace       small, shifted samples of the disc's direct and lensed images, with their motion
 *   accumulate  rebuilds both images at full resolution from past frames
 *   screen      adds the photon ring and tone mapping
 */
export class BlackHolePass {
  readonly table: StorageTexture;
  readonly maxSteps = uniform(48);
  /** Average every frame of a still view, to produce a reference picture. */
  truth = false;

  readonly stars: StarField;
  private readonly noise: Data3DTexture = createNoise(7);
  private readonly eye = vector();
  private readonly right = vector();
  private readonly up = vector();
  private readonly forward = vector();
  private readonly oldEye = vector();
  private readonly oldRight = vector();
  private readonly oldUp = vector();
  private readonly oldForward = vector();
  private readonly scale = uniform(new Vector2(1, 1));
  private readonly disc = uniform(new Vector4());
  private readonly look = uniform(new Vector4());
  private readonly offset = uniform(new Vector2());
  private readonly frame = uniform(0);
  private readonly truthFlag = uniform(0);
  private readonly pixelAngle = uniform(0);
  private readonly speck = uniform(new Vector2());
  private readonly traceNode;
  private readonly accumulateNodes;
  private readonly screens: QuadMesh[];
  private count = 0;
  private time = 0;

  constructor(private readonly renderer: WebGPURenderer, readonly width: number, readonly height: number, stars: Stars, resolution = 0.5) {
    const w = Math.round(width * resolution), h = Math.round(height * resolution);
    this.table = createLightTable(renderer);
    const direct = storage(w, h), lensed = storage(w, h), motion = storage(w, h);
    const lut = texture(this.table), noise = texture3D(this.noise);
    const shared = {
      lut, lutSampler: sampler(lut), noise, noiseSampler: sampler(noise), eye: this.eye, disc: this.disc, look: this.look,
    };
    const camera = { right: this.right, up: this.up, forward: this.forward, scale: this.scale };

    this.stars = new StarField(renderer, width, height, stars, { lut, noise, eye: this.eye, ...camera });

    this.traceNode = Fn(() => {
      const pixel = vec2(globalId.xy);
      const screen = pixel.add(0.5).add(this.offset).div(vec2(w, h)).toVar();
      const layer = (traceBlackHole({
        ...shared, direction: cameraRay({ screen, ...camera }), screen, maxSteps: this.maxSteps,
        jitter: stepJitter({ pixel, frame: this.frame }),
        oldEye: this.oldEye, oldRight: this.oldRight, oldUp: this.oldUp, oldForward: this.oldForward, scale: this.scale,
      }) as unknown as Node<'vec4'>).toVar();
      textureStore(direct, uvec2(globalId.xy), layer);
      textureStore(lensed, uvec2(globalId.xy), readLensedLayer());
      textureStore(motion, uvec2(globalId.xy), readMotion());
    })().compute([Math.ceil(w / 8), Math.ceil(h / 8), 1], [8, 8]);

    // Two sets of history: each frame reads one and writes the other.
    const history = [0, 1].map(() => [storage(width, height), storage(width, height)]);
    this.accumulateNodes = [0, 1].map((target) => Fn(() => {
      const screen = vec2(globalId.xy).add(0.5).div(vec2(width, height)).toVar();
      const turned = (screenOf({
        ray: cameraRay({ screen, ...camera }), right: this.oldRight, up: this.oldUp, forward: this.oldForward, scale: this.scale,
      }) as unknown as Node<'vec2'>).sub(screen).toVar();
      [direct, lensed].forEach((layer, pick) => {
        const old = texture(history[1 - target][pick]);
        textureStore(history[target][pick], uvec2(globalId.xy), accumulateLayer({
          layer: texture(layer), motion: texture(motion), history: old, historySampler: sampler(old),
          pixel: vec2(globalId.xy), offset: this.offset, pick, frame: this.frame, truth: this.truthFlag, turned,
        }));
      });
    })().compute([Math.ceil(width / 8), Math.ceil(height / 8), 1], [8, 8]));

    this.screens = [0, 1].map((target) => {
      const material = new MeshBasicNodeMaterial();
      const at = screenCoordinate.xy;
      const direction = cameraRay({ screen: at.div(vec2(width, height)), ...camera });
      material.colorNode = compositeBlackHole({
        direct: textureLoad(history[target][0], at.toIVec2()), lensed: textureLoad(history[target][1], at.toIVec2()),
        stars: textureLoad(this.stars.image, at.toIVec2()), ...shared, direction, pixelAngle: this.pixelAngle, speck: this.speck,
      }) as unknown as Node<'vec3'>;
      return new QuadMesh(material);
    });
  }

  /** Builds every shader now, so nothing stalls when the disc first appears. */
  async prepare(): Promise<void> {
    this.stars.place();
    this.renderer.compute([this.traceNode, ...this.accumulateNodes]);
    await this.stars.prepare();
    for (const screen of this.screens) await this.renderer.compileAsync(screen, screen.camera);
  }

  /** Forget past frames, after a jump or a cut. */
  reset(): void { this.count = 0; }

  update(hole: BlackHole, view: View, seconds: number): void {
    const camera = [[this.eye, this.oldEye, view.position], [this.right, this.oldRight, view.right],
      [this.up, this.oldUp, view.up], [this.forward, this.oldForward, view.forward]] as const;
    for (const [now, old, value] of camera) {
      old.value.copy(now.value);
      now.value.set(...value);
      if (this.count === 0) old.value.copy(now.value);
    }
    const tangent = Math.tan((view.fov * Math.PI) / 360);
    this.scale.value.set((tangent * this.width) / this.height, tangent);
    this.pixelAngle.value = (2 * tangent) / this.height;
    // Too small to trace, it is drawn as a point. Artistic: never fainter than a bright star.
    const distance = Math.hypot(...view.position);
    const radius = hole.discOuter / distance / this.pixelAngle.value; // in pixels
    const t = Math.min(1, Math.max(0, (radius - 3) / 6));
    this.speck.value.set(1 - t * t * (3 - 2 * t), radius);
    this.disc.value.set(hole.discInner, hole.discOuter, hole.discThickness, hole.temperature);
    this.stars.unit.value = horizonRadiusMetres(hole.solarMasses) / LIGHT_YEAR;
    const time = (seconds * hole.timeScale) / lightCrossingSeconds(hole.solarMasses);
    this.look.value.set(hole.brightness, hole.dopplerStrength, time, this.count === 0 ? 0 : time - this.time);
    this.time = time;
    const step = (this.count % OFFSETS) + 1;
    this.offset.value.set(halton(step, 2) - 0.5, halton(step, 3) - 0.5);
    this.frame.value = this.count;
    this.truthFlag.value = this.truth ? 1 : 0;
    this.count++;
  }

  /** True while the hole is only a point, so the disc's passes can rest. */
  get isPoint(): boolean { return this.speck.value.x >= 1; }

  trace(): void { if (!this.isPoint) this.renderer.compute(this.traceNode); }
  accumulate(): void {
    if (this.isPoint) this.count = this.count % 2; // start afresh, but keep the two histories in step
    else this.renderer.compute(this.accumulateNodes[this.count % 2]);
  }
  draw(): void { this.screens[this.count % 2].render(this.renderer); }
}
