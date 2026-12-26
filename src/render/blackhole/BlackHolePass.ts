import { CustomBlending, MeshBasicNodeMaterial, OneFactor, OneMinusSrcAlphaFactor, QuadMesh, Vector2, Vector4, type Node, type Texture, type WebGPURenderer } from 'three/webgpu';
import {
  Fn, globalId, sampler, screenCoordinate, texture, texture3D, textureLoad, textureStore, uniform, uvec2, vec2,
} from 'three/tsl';
import { tableSampler } from '../floatTables';
import { lightCrossingSeconds } from '../../physics/orbits';
import type { BlackHole } from '../../world/types';
import { cameraRay, screenOf, type Camera, type Eye } from '../Camera';
import { compileQuad } from '../compileQuad';
import { haltonOffset, rayJitter } from '../jitter';
import { storageTexture } from '../textures';
import { accumulateLayer } from './accumulate.wgsl';
import { compositeBlackHole } from './composite.wgsl';
import { GAS_CYCLE } from './gas.wgsl';
import type { Lens } from './lightTable';
import { softenNoise } from './noise';
import { readMotion, traceBlackHole } from './trace.wgsl';

const groups = (size: Vector2) => [Math.ceil(size.x / 8), Math.ceil(size.y / 8), 1];

/**
 * Draws one black hole in front of the sky. Passes:
 *   trace       small, shifted samples of the disc as seen directly, with its motion
 *   accumulate  rebuilds it at full resolution from past frames
 *   screen      adds the disc's bent images, the photon ring and the sky, as light that Finish turns into a picture
 */
export class BlackHolePass {
  readonly maxSteps = uniform(48);
  /** How strongly it shows over the layers behind it, 0..1. */
  readonly presence = uniform(1);
  /** 1 to draw the disc alone, over a sky that another layer has bent; 2 with its shadow too, over a cloud. */
  readonly over = uniform(0);
  /** A neutron star's radius in horizon radii, 0 for a hole. */
  readonly ball = uniform(0);
  /** Average every frame of a still view, to produce a reference picture. */
  truth = false;

  private readonly disc = uniform(new Vector4());
  private readonly look = uniform(new Vector4());
  private readonly offset = uniform(new Vector2());
  private readonly frame = uniform(0);
  private readonly truthFlag = uniform(0);
  private readonly speck = uniform(new Vector2());
  private readonly wash = uniform(new Vector4(1, 1, 1, 0));
  private readonly own = uniform(new Vector2(0, 1));
  /** Size of the traced image. It can shrink at any moment, since its textures keep room for the largest. */
  private readonly traced = uniform(new Vector2(1, 1));
  private readonly small = [storageTexture(), storageTexture()];
  private readonly large = [storageTexture(), storageTexture()];
  private readonly traceNode;
  private readonly accumulateNodes;
  private readonly screens: QuadMesh[];
  private count = 0;
  private time = 0;

  /** view: where the camera looks, turned to the hole's own axes. sky: picture of the stars, their light already bent. */
  constructor(private readonly renderer: WebGPURenderer, private readonly camera: Camera, eye: Eye, view: Pick<Camera, 'now' | 'before'>, lens: Lens, sky: Texture) {
    const [direct, motion] = this.small;
    const lut = texture(lens.table), noise = texture3D(lens.noise);
    const { scale, size, pixelAngle } = camera, { now, before } = view;
    const shared = {
      lut, lutSampler: tableSampler(lut), noise, soft: texture3D(softenNoise(lens.noise)), noiseSampler: sampler(noise),
      eye: eye.now, disc: this.disc, look: this.look, ball: this.ball,
    };
    const aim = { right: now.right, up: now.up, forward: now.forward, scale };

    this.traceNode = Fn(() => {
      const pixel = vec2(globalId.xy);
      const screen = pixel.add(0.5).add(this.offset).div(this.traced).toVar();
      const layer = (traceBlackHole({
        ...shared, direction: cameraRay({ screen, ...aim }), screen, maxSteps: this.maxSteps, pixelAngle,
        jitter: rayJitter({ pixel, frame: this.frame }),
        oldEye: eye.before, oldRight: before.right, oldUp: before.up, oldForward: before.forward, scale,
      }) as unknown as Node<'vec4'>).toVar();
      textureStore(direct, uvec2(globalId.xy), layer);
      textureStore(motion, uvec2(globalId.xy), readMotion());
    })().computeKernel([8, 8]);

    // Each frame reads one history and writes the other.
    const history = this.large;
    this.accumulateNodes = [0, 1].map((target) => Fn(() => {
      const screen = vec2(globalId.xy).add(0.5).div(size).toVar();
      const turned = (screenOf({
        ray: cameraRay({ screen, ...aim }), right: before.right, up: before.up, forward: before.forward, scale,
      }) as unknown as Node<'vec2'>).sub(screen).toVar();
      const old = texture(history[1 - target]);
      textureStore(history[target], uvec2(globalId.xy), accumulateLayer({
        layer: texture(direct), motion: texture(motion), history: old, historySampler: sampler(old),
        pixel: vec2(globalId.xy), offset: this.offset, frame: this.frame, truth: this.truthFlag, turned, traced: this.traced, trust: 1, uncovered: 0, lines: 0,
      }));
    })().computeKernel([8, 8]));

    this.screens = [0, 1].map((target) => {
      const material = new MeshBasicNodeMaterial({
        transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, depthTest: false, depthWrite: false,
      });
      const at = screenCoordinate.xy;
      const direction = cameraRay({ screen: at.div(size), ...aim });
      material.outputNode = (compositeBlackHole({
        direct: textureLoad(history[target], at.toIVec2()),
        stars: textureLoad(sky, at.toIVec2()), ...shared, direction, pixelAngle, speck: this.speck, wash: this.wash, own: this.own,
        over: this.over,
      }) as unknown as Node<'vec4'>).mul(this.presence);
      return new QuadMesh(material);
    });
  }

  /** As Layer.prepare, so nothing stalls when the disc first appears. The render target must be set. */
  prepare(): Promise<unknown> {
    return Promise.all([
      this.renderer.compileComputeAsync([this.traceNode, ...this.accumulateNodes]),
      ...this.screens.map((screen) => compileQuad(this.renderer, screen)),
    ]);
  }

  /** Follows the camera's size. most: the largest share of the width and height that the disc will be traced at. */
  resize(most: number): void {
    const { x: width, y: height } = this.camera.size.value;
    for (const image of this.large) image.setSize(width, height, 1);
    for (const image of this.small) image.setSize(Math.ceil(width * most), Math.ceil(height * most), 1);
    this.setDetail(most, this.maxSteps.value);
    this.reset();
  }

  /** Changes the disc's resolution and step count. Safe during flight. */
  setDetail(share: number, steps: number): void {
    const { x, y } = this.camera.size.value, room = this.small[0].image as { width: number; height: number };
    this.traced.value.set(Math.min(room.width, Math.round(x * share)), Math.min(room.height, Math.round(y * share)));
    this.maxSteps.value = steps;
  }

  /** Forget past frames, after a jump or a cut. */
  reset(): void { this.count = 0; }

  /** True when there are no past frames to reuse. */
  get fresh(): boolean { return this.count === 0; }

  /** Update the camera first. distance is in horizon radii. */
  update(hole: BlackHole, distance: number, seconds: number): void {
    // Too small to trace, it is drawn as a point. Artistic: never fainter than a bright star.
    const radius = hole.discOuter / distance / this.camera.pixelAngle.value; // in pixels
    const t = Math.min(1, Math.max(0, (radius - 3) / 6));
    this.speck.value.set(1 - t * t * (3 - 2 * t), radius);
    const { galaxyLook } = hole;
    this.wash.value.set(...(galaxyLook?.tint ?? [1, 1, 1] as const), galaxyLook?.wash ?? 0);
    this.own.value.set(galaxyLook ? 1 : 0, galaxyLook?.glare ?? 1);
    this.disc.value.set(hole.discInner, hole.discOuter, hole.discThickness, hole.temperature);
    const time = (seconds * hole.timeScale) / lightCrossingSeconds(hole.solarMasses);
    // The shader has only 32 bits, so it gets the time within the gas's cycle, or after days the gas would move in steps.
    this.look.value.set(hole.brightness, hole.dopplerStrength, time % GAS_CYCLE, this.fresh ? 0 : time - this.time);
    this.time = time;
    this.offset.value.set(...haltonOffset(this.count));
    this.frame.value = this.count;
    this.truthFlag.value = this.truth ? 1 : 0;
    this.count++;
  }

  /** True while the hole is only a point, so the disc's passes can rest. */
  get isPoint(): boolean { return this.speck.value.x >= 1; }

  trace(): void { if (!this.isPoint) this.renderer.compute(this.traceNode, groups(this.traced.value)); }
  accumulate(): void {
    if (this.isPoint) this.count = this.count % 2; // start afresh, but keep the two histories in step
    else this.renderer.compute(this.accumulateNodes[this.count % 2], groups(this.camera.size.value));
  }
  draw(): void { this.screens[this.count % 2].render(this.renderer); }
}
