import {
  CustomBlending, MeshBasicNodeMaterial, OneFactor, QuadMesh, SrcAlphaFactor, Vector2, Vector3, Vector4, ZeroFactor,
  type Data3DTexture, type Node, type RenderTarget, type WebGPURenderer,
} from 'three/webgpu';
import { Fn, globalId, If, sampler, screenCoordinate, select, texture, texture3D, textureLoad, textureStore, uniform, uvec2, vec2, vec4 } from 'three/tsl';
import { dot, type Vec3 } from '../../space/vec3';
import { GALAXY_SKY } from '../../world/brightness';
import { axesOf } from '../../world/home';
import { smooth } from '../../world/galaxyShape';
import { type Place } from '../../world/types';
import { accumulateLayer } from '../blackhole/accumulate.wgsl';
import { BLUE_SIZE, blueNoiseTexture } from '../blueNoise';
import { cameraRay, Eye, screenOf, type Camera } from '../Camera';
import type { Layer, Moment, Presence, RunPass, StandIn } from '../Layer';
import { clearSky } from '../galaxySky';
import { haltonOffset, tableJitter } from '../jitter';
import { storageTexture } from '../textures';
import { from } from '../view';
import type { Disc } from '../bodies/visible';
import type { Detail } from '../quality';
import { coneFreshnessNode } from './cone';
import { galaxyMotion, showGalaxy, traceGalaxy } from './galaxy.wgsl';
import { VolumeChoice } from './VolumeChoice';


/**
 * How far inside a disc that hides the galaxy, in drawn pixels, tracing and accumulating stop. Ground uncovered at its
 * edge then already has a settled picture. Tracing reaches further, to feed every pixel that still accumulates.
 */
const KEPT_WITHIN = 60, TRACED_WITHIN = 72;
/** The share of a round galaxy's glow that is left well inside it, as eyes adapt to it. */
const INSIDE_ROUND = 0.12;

/** Draws the one galaxy that matters most as a volume of light and dust, from outside or from within. */
export class GalaxyLayer implements Layer {
  private readonly eye = new Eye();
  private readonly aim = { right: uniform(new Vector3()), up: uniform(new Vector3()), forward: uniform(new Vector3()) };
  private readonly oldAim = { right: uniform(new Vector3()), up: uniform(new Vector3()), forward: uniform(new Vector3()) };
  private readonly plan = uniform(new Vector4());
  private readonly build = uniform(new Vector4());
  private readonly steps = uniform(40);
  private readonly presence = uniform(1);
  private readonly brightness = uniform(1);
  /** How near the camera the glow gives way to stars (Space.givesWay). */
  private readonly givesWay = uniform(0);
  private readonly offset = uniform(new Vector2());
  private readonly frame = uniform(0);
  private readonly traced = uniform(new Vector2(1, 1));
  /** Rays nearer to xyz than the cosine w are not traced. */
  private readonly untraced = uniform(new Vector4(0, 0, 0, 2));
  /** The cones whose past is kept, now and a frame ago: axis, and radius in radians (cone.ts). */
  private readonly kept = uniform(new Vector4());
  private readonly keptBefore = uniform(new Vector4());
  private axes?: readonly [Vec3, Vec3, Vec3];
  private readonly small = [storageTexture(), storageTexture()];
  private readonly large = [storageTexture(), storageTexture()];
  private readonly traceNode;
  private readonly accumulateNodes;
  private readonly screens: QuadMesh[];
  private count = 0;
  private drawn?: Place;
  private readonly choice = new VolumeChoice();

  /** The small picture the volume stands in for, if any. */
  standIn: readonly StandIn[] = [];

  constructor(private readonly renderer: WebGPURenderer, private readonly camera: Camera, clouds: Data3DTexture) {
    const [direct, motion] = this.small, noise = texture3D(clouds), { scale, size } = camera;
    // Where each ray starts within its step. Blue noise, as the formula of rayJitter shows as slanted lines in this smooth glow.
    const starts = blueNoiseTexture();
    this.traceNode = Fn(() => {
      const pixel = vec2(globalId.xy);
      const screen = pixel.add(0.5).add(this.offset).div(this.traced).toVar();
      const ray = (cameraRay({ screen, ...this.aim, scale }) as unknown as Node<'vec3'>).toVar();
      textureStore(direct, uvec2(globalId.xy), (traceGalaxy({
        noise, s: sampler(noise), eye: this.eye.now, ray, plan: this.plan, build: this.build, brightness: this.brightness,
        jitter: tableJitter({ still: textureLoad(starts, uvec2(globalId.xy).mod(BLUE_SIZE)).x, frame: this.frame }), maxSteps: this.steps, hidden: this.untraced,
        givesWay: this.givesWay,
      }) as unknown as Node<'vec4'>).toVar());
      textureStore(motion, uvec2(globalId.xy), galaxyMotion({ eye: this.eye.now, ray, screen, oldEye: this.eye.before, ...this.oldAim, scale }));
    })().computeKernel([8, 8]);

    this.accumulateNodes = [0, 1].map((target) => Fn(() => {
      const screen = vec2(globalId.xy).add(0.5).div(size).toVar();
      const ray = (cameraRay({ screen, ...this.aim, scale }) as unknown as Node<'vec3'>).toVar();
      const turned = (screenOf({ ray, ...this.oldAim, scale }) as unknown as Node<'vec2'>).sub(screen).toVar();
      const old = texture(this.large[1 - target]);
      const uncovered = (coneFreshnessNode({ ray, now: this.kept, before: this.keptBefore }) as unknown as Node<'float'>).toVar();
      // Hidden pixels were not traced, so their past is copied. After a reset it is another place's, so it is emptied.
      If(uncovered.lessThan(0), () => {
        const past = textureLoad(this.large[1 - target], uvec2(globalId.xy));
        textureStore(this.large[target], uvec2(globalId.xy), select(this.frame.lessThan(0.5), vec4(0, 0, 0, 1), past));
      }).Else(() => {
        textureStore(this.large[target], uvec2(globalId.xy), accumulateLayer({
          layer: texture(direct), motion: texture(motion), history: old, historySampler: sampler(old),
          pixel: vec2(globalId.xy), offset: this.offset, frame: this.frame, truth: 0, turned, traced: this.traced, trust: 2.5, uncovered,
        }));
      });
    })().computeKernel([8, 8]));

    this.screens = [0, 1].map((target) => {
      const material = new MeshBasicNodeMaterial({
        transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: SrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
        depthTest: false, depthWrite: false,
      });
      material.outputNode = showGalaxy({ stored: textureLoad(this.large[target], screenCoordinate.xy.toIVec2()), presence: this.presence }) as unknown as Node<'vec4'>;
      return new QuadMesh(material);
    });
  }

  async prepare(target: RenderTarget): Promise<void> {
    this.renderer.compute(this.traceNode, [1, 1, 1]);
    for (const node of this.accumulateNodes) this.renderer.compute(node, [1, 1, 1]);
    this.renderer.setRenderTarget(target);
    for (const screen of this.screens) await this.renderer.compileAsync(screen, screen.camera);
    this.renderer.setRenderTarget(null);
  }

  resize(most: number): void {
    const { x: width, y: height } = this.camera.size.value;
    for (const image of this.large) image.setSize(width, height, 1);
    for (const image of this.small) image.setSize(Math.ceil(width * most), Math.ceil(height * most), 1);
    this.setDetail({ share: most, steps: this.steps.value });
    this.count = 0;
  }

  setDetail({ share, steps }: Pick<Detail, 'share' | 'steps'>): void {
    const { x, y } = this.camera.size.value, room = this.small[0].image as { width: number; height: number };
    this.traced.value.set(Math.min(room.width, Math.round(x * share)), Math.min(room.height, Math.round(y * share)));
    this.steps.value = steps * 1.1; // this number is meant for the disc of the black hole
  }

  reset(): void { this.count = 0; this.choice.reset(); }

  /** Leaves out what a solid disc hides, seen along the last update's axes. */
  hide(disc: Disc | undefined): void {
    const [x, y, z] = disc && this.axes ? this.axes.map((axis) => dot(disc.toward, axis)) : [0, 0, 0];
    // A pixel's angle is largest in the middle of the picture, so towards the edges the margin is only wider.
    const radius = (within: number) => (disc && this.axes ? Math.max(0, disc.radius - within * this.camera.pixelAngle.value) : 0);
    const traced = radius(TRACED_WITHIN);
    this.untraced.value.set(x, y, z, traced > 0 ? Math.cos(traced) : 2);
    this.keptBefore.value.copy(this.kept.value);
    this.kept.value.set(x, y, z, radius(KEPT_WITHIN));
  }

  update({ pose, places, visited, space, step }: Moment): Presence {
    const { scale, pixelAngle } = this.camera;
    const chosen = this.choice.choose(places, visited, pose, [scale.value.x, scale.value.y], pixelAngle.value, step);
    this.standIn = chosen?.standIn ?? [];
    if (!chosen) { this.count = 0; this.drawn = undefined; return 'rest'; }
    const { galaxy: best, size, presence } = chosen;
    if (best !== this.drawn) this.count = 0;
    this.drawn = best;
    const cut = this.count === 0;
    this.presence.value = presence;

    // Everything is turned to the galaxy's own axes here, so the shader never needs to.
    const { x, y, z } = axesOf(best), axes = (this.axes = [x, y, z]), local = (v: Vec3): Vec3 => [dot(v, axes[0]), dot(v, axes[1]), dot(v, axes[2])];
    this.eye.update(local(from(best, pose.position)), cut);
    for (const key of ['right', 'up', 'forward'] as const) {
      this.oldAim[key].value.copy(this.aim[key].value);
      this.aim[key].value.set(...local(pose[key]));
      if (cut) this.oldAim[key].value.copy(this.aim[key].value);
    }
    // Eyes adapt to the crowded middle. Without this, the core would fill the whole sky with light.
    // And from inside a galaxy, its own stars outshine every other one, as in WebLayer.
    const clear = clearSky(GALAXY_SKY.shapes, visited, pose.position, best);
    this.givesWay.value = space.givesWay(best);
    const g = best.galaxy;
    // A round galaxy has no dust to darken it: from inside, its glow is all around, and would drown its stars.
    const round = g.arms ? 1 : INSIDE_ROUND + (1 - INSIDE_ROUND) * smooth(0.25, 1.6, 1 / size);
    this.brightness.value = 0.36 * (0.07 + 0.93 * smooth(0.02, 0.42, 1 / size)) * round * clear * (g.glow ?? 1);
    this.plan.value.set(g.arms, 1 / Math.tan(g.pitch), g.turn, g.seed);
    this.build.value.set(g.disc, g.thickness, g.bulge, g.bar);
    this.offset.value.set(...haltonOffset(this.count));
    this.frame.value = this.count++;
    return 'show';
  }

  draw(target: RenderTarget, pass: RunPass): void {
    const groups = ({ x, y }: Vector2) => [Math.ceil(x / 8), Math.ceil(y / 8), 1];
    pass('galaxy', () => this.renderer.compute(this.traceNode, groups(this.traced.value)));
    pass('galaxy past', () => this.renderer.compute(this.accumulateNodes[this.count % 2], groups(this.camera.size.value)));
    pass('galaxy show', () => { this.renderer.setRenderTarget(target); this.screens[this.count % 2].render(this.renderer); });
  }
}
