import {
  CustomBlending, MeshBasicNodeMaterial, OneFactor, QuadMesh, SrcAlphaFactor, Vector2, Vector4, ZeroFactor,
  type Node, type RenderTarget, type WebGPURenderer,
} from 'three/webgpu';
import { Fn, globalId, If, sampler, screenCoordinate, select, texture, textureLoad, textureStore, uniform, uvec2, vec2, vec4 } from 'three/tsl';
import { dot, type Vec3 } from '../space/vec3';
import { accumulateLayer } from './blackhole/accumulate.wgsl';
import { BLUE_SIZE, blueNoiseTexture } from './blueNoise';
import type { HidingDisc } from './bodies/visible';
import { cameraRay, directions, Eye, screenOf, type Camera } from './Camera';
import { compileQuad } from './compileQuad';
import { coneFreshnessNode } from './galaxy/cone';
import { haltonOffset, tableJitter } from './jitter';
import type { RunPass } from './Layer';
import type { Detail } from './quality';
import { storageTexture } from './textures';
import type { Aim } from './view';
import { KeptRect, screenRect, wholeRect, type Ball, type Rect } from './volumeRect';
import { showVolume, volumeMotion } from './volume.wgsl';

/**
 * How far inside a disc that hides the volume, in drawn pixels, tracing and accumulating stop. Ground uncovered at its
 * edge then already has a settled picture. Tracing reaches further, to feed every pixel that still accumulates.
 */
const KEPT_WITHIN = 60, TRACED_WITHIN = 72;

/**
 * The two full-size pictures of a volume, the past and the new in turn. Volumes may share them only if they never show
 * together and each one that does not show is reset every frame: the first frame after a reset takes nothing from them.
 */
export const volumePictures = () => [storageTexture(), storageTexture()] as const;

/** What one ray is traced with. */
export interface Ray {
  readonly eye: Eye['now'];
  readonly ray: Node<'vec3'>;
  /** 0..1, where the ray starts within its step. */
  readonly jitter: Node<'float'>;
  readonly steps: Node<'float'>;
  /** Rays nearer to xyz than the cosine w are not traced. */
  readonly hidden: Node<'vec4'>;
}

/**
 * A volume traced at a small size, rebuilt from past frames, and shown over the scene. trace gives the light of a ray
 * and how much of what lies behind shows through, and writes volumeDepth (volume.wgsl.ts). lines: as in accumulateLayer.
 */
export class Volume {
  private readonly eye = new Eye();
  private readonly aim = directions();
  private readonly oldAim = directions();
  private readonly steps = uniform(40);
  private share = 1;
  private scaled = 1;
  private readonly presence = uniform(1);
  private readonly offset = uniform(new Vector2());
  private readonly frame = uniform(0);
  private readonly traced = uniform(new Vector2(1, 1));
  private readonly untraced = uniform(new Vector4(0, 0, 0, 2));
  /** The cones whose past is kept, now and a frame ago: axis, and radius in radians (cone.ts). */
  private readonly kept = uniform(new Vector4());
  private readonly keptBefore = uniform(new Vector4());
  private axes?: readonly [Vec3, Vec3, Vec3];
  private readonly small = [storageTexture(), storageTexture()];
  private readonly traceNode;
  private readonly accumulateNodes;
  private readonly screens: QuadMesh[];
  private count = 0;
  /** Outside these balls its rays see nothing. None given: they may see something anywhere. */
  private balls?: readonly Ball[];
  private readonly worked = new KeptRect();
  /** The pixels worked on this frame, none if nothing of it has been in the picture for a while. */
  private rect?: Rect;
  /** Where the two dispatches begin, in their own pictures. */
  private readonly traceFrom = uniform(new Vector2());
  private readonly accumulateFrom = uniform(new Vector2());
  /** 1 while what it traces is thin bright lines: see accumulateLayer. */
  readonly lines = uniform(0);

  constructor(
    private readonly renderer: WebGPURenderer, private readonly camera: Camera, private readonly name: string,
    trace: (ray: Ray) => Node<'vec4'>, private readonly large = volumePictures(), lines = false,
  ) {
    this.lines.value = Number(lines);
    const [direct, motion] = this.small, { scale, size } = camera;
    // Where each ray starts within its step. Blue noise, as the formula of rayJitter shows as slanted lines in a smooth glow.
    const starts = blueNoiseTexture();
    this.traceNode = Fn(() => {
      const at = globalId.xy.add(uvec2(this.traceFrom)).toVar();
      const screen = vec2(at).add(0.5).add(this.offset).div(this.traced).toVar();
      const ray = (cameraRay({ screen, ...this.aim, scale }) as unknown as Node<'vec3'>).toVar();
      textureStore(direct, uvec2(at), trace({
        eye: this.eye.now, ray, steps: this.steps, hidden: this.untraced,
        jitter: tableJitter({ still: textureLoad(starts, uvec2(at).mod(BLUE_SIZE)).x, frame: this.frame }) as unknown as Node<'float'>,
      }).toVar());
      textureStore(motion, uvec2(at), volumeMotion({ eye: this.eye.now, ray, screen, oldEye: this.eye.before, ...this.oldAim, scale }));
    })().computeKernel([8, 8]);

    this.accumulateNodes = [0, 1].map((target) => Fn(() => {
      const at = globalId.xy.add(uvec2(this.accumulateFrom)).toVar();
      const screen = vec2(at).add(0.5).div(size).toVar();
      const ray = (cameraRay({ screen, ...this.aim, scale }) as unknown as Node<'vec3'>).toVar();
      const turned = (screenOf({ ray, ...this.oldAim, scale }) as unknown as Node<'vec2'>).sub(screen).toVar();
      const old = texture(this.large[1 - target]);
      const uncovered = (coneFreshnessNode({ ray, now: this.kept, before: this.keptBefore }) as unknown as Node<'float'>).toVar();
      // Hidden pixels were not traced, so their past is copied. After a reset it is another place's, so it is emptied.
      If(uncovered.lessThan(0), () => {
        const past = textureLoad(this.large[1 - target], uvec2(at));
        textureStore(this.large[target], uvec2(at), select(this.frame.lessThan(0.5), vec4(0, 0, 0, 1), past));
      }).Else(() => {
        textureStore(this.large[target], uvec2(at), accumulateLayer({
          layer: texture(direct), motion: texture(motion), history: old, historySampler: sampler(old),
          pixel: vec2(at), offset: this.offset, frame: this.frame, truth: 0, turned, traced: this.traced, trust: 2.5, uncovered, lines: this.lines,
        }));
      });
    })().computeKernel([8, 8]));

    this.screens = [0, 1].map((target) => {
      const material = new MeshBasicNodeMaterial({
        transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: SrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
        depthTest: false, depthWrite: false,
      });
      material.outputNode = showVolume({ stored: textureLoad(this.large[target], screenCoordinate.xy.toIVec2()), presence: this.presence }) as unknown as Node<'vec4'>;
      return new QuadMesh(material);
    });
  }

  /** As Layer.prepare. */
  prepare(target: RenderTarget): Promise<unknown> {
    const compute = this.renderer.compileComputeAsync([this.traceNode, ...this.accumulateNodes]);
    this.renderer.setRenderTarget(target);
    const draws = this.screens.map((screen) => compileQuad(this.renderer, screen));
    this.renderer.setRenderTarget(null);
    return Promise.all([compute, ...draws]);
  }

  resize(most: number): void {
    const { x: width, y: height } = this.camera.size.value;
    for (const image of this.large) image.setSize(width, height, 1);
    for (const image of this.small) image.setSize(Math.ceil(width * most), Math.ceil(height * most), 1);
    this.setDetail({ share: most, steps: this.steps.value / 1.1 });
    this.count = 0;
  }

  setDetail({ share, steps }: Pick<Detail, 'share' | 'steps'>): void {
    this.share = share;
    this.trace();
    this.steps.value = steps * 1.1; // this number is meant for the disc of the black hole
  }

  /** A further share of the resolution, for what is dear to trace. */
  scale(by: number): void {
    if (by === this.scaled) return;
    this.scaled = by;
    this.trace();
  }

  private trace(): void {
    const { x, y } = this.camera.size.value, room = this.small[0].image as { width: number; height: number };
    this.traced.value.set(Math.min(room.width, Math.round(x * this.share * this.scaled)), Math.min(room.height, Math.round(y * this.share * this.scaled)));
  }

  /** Forgets past frames. */
  reset(): void { this.count = 0; }

  /** Leaves out what a solid disc hides, seen along the last look's axes. */
  hide(disc: HidingDisc | undefined): void {
    const [x, y, z] = disc && this.axes ? this.axes.map((axis) => dot(disc.toward, axis)) : [0, 0, 0];
    // A pixel's angle is largest in the middle of the picture, so towards the edges the margin is only wider.
    const radius = (within: number) => (disc && this.axes ? Math.max(0, disc.radius - within * this.camera.pixelAngle.value) : 0);
    const traced = radius(TRACED_WITHIN);
    this.untraced.value.set(x, y, z, traced > 0 ? Math.cos(traced) : 2);
    this.keptBefore.value.copy(this.kept.value);
    this.kept.value.set(x, y, z, radius(KEPT_WITHIN));
  }

  /** Says where the next looks can see anything, in the coordinates of their eye. */
  within(balls: readonly Ball[] | undefined): void { this.balls = balls; }

  /** The view of this frame. axes: the volume's own, which everything is turned to. eye: the camera along them. */
  look(aim: Aim, axes: readonly [Vec3, Vec3, Vec3], eye: Vec3, presence: number): void {
    const cut = this.count === 0;
    this.axes = axes;
    this.presence.value = presence;
    this.eye.update(eye, cut);
    for (const key of ['right', 'up', 'forward'] as const) {
      this.oldAim[key].value.copy(this.aim[key].value);
      this.aim[key].value.set(dot(aim[key], axes[0]), dot(aim[key], axes[1]), dot(aim[key], axes[2]));
      if (cut) this.oldAim[key].value.copy(this.aim[key].value);
    }
    this.offset.value.set(...haltonOffset(this.count));
    this.frame.value = this.count++;
    this.choosePixels(eye);
  }

  private choosePixels(eye: Vec3): void {
    const { x: width, y: height } = this.camera.size.value, whole = wholeRect(width, height);
    const { right, up, forward } = this.aim, { x, y } = this.camera.scale.value;
    const view = { right: right.value.toArray(), up: up.value.toArray(), forward: forward.value.toArray() };
    const seen = this.balls ? screenRect(this.balls, eye, view, [x, y], width, height) : whole;
    // The first two frames after a reset fill both full-size pictures, whatever they held.
    if (this.count <= 2) this.worked.clear();
    const kept = this.worked.add(seen);
    this.rect = this.count <= 2 ? whole : kept;
  }

  draw(target: RenderTarget, pass: RunPass): void {
    if (!this.rect) return; // the past there is empty, so there is nothing to show either
    const [x0, y0, x1, y1] = this.rect, { x: width, y: height } = this.camera.size.value, traced = this.traced.value;
    // The small samples that those pixels read, and two more on every side.
    const from = (at: number, size: number, small: number) => Math.max(0, Math.floor((at * small) / size) - 2);
    const to = (at: number, size: number, small: number) => Math.min(small, Math.ceil((at * small) / size) + 2);
    const left = from(x0, width, traced.x), top = from(y0, height, traced.y);
    this.traceFrom.value.set(left, top);
    this.accumulateFrom.value.set(x0, y0);
    const groups = (wide: number, high: number) => [Math.ceil(wide / 8), Math.ceil(high / 8), 1];
    pass(this.name, () => this.renderer.compute(this.traceNode, groups(to(x1, width, traced.x) - left, to(y1, height, traced.y) - top)));
    pass(`${this.name} past`, () => this.renderer.compute(this.accumulateNodes[this.count % 2], groups(x1 - x0, y1 - y0)));
    pass(`${this.name} show`, () => { this.renderer.setRenderTarget(target); this.screens[this.count % 2].render(this.renderer); });
  }
}
