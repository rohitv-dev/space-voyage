import {
  CustomBlending, FloatType, MeshBasicNodeMaterial, NoBlending, OneFactor, QuadMesh, RenderTarget, RGBAFormat, HalfFloatType, SrcAlphaFactor, Vector2, Vector3, Vector4, ZeroFactor, type Node, type WebGPURenderer,
} from 'three/webgpu';
import {
  Fn, globalId, sampler, screenCoordinate, texture, texture3D, textureLoad, textureStore, uniform, uvec2, vec2, vec3, vec4,
} from 'three/tsl';
import { dot, type Vec3 } from '../../space/vec3';
import { milkyWay } from '../../world/handcrafted';
import { axesOf } from '../../world/home';
import { runawayHome } from '../../world/runaway';
import { fullGivesWay } from '../../world/space';
import { cameraRay, type Camera } from '../Camera';
import { BLUE_SIZE, blueNoiseTexture } from '../blueNoise';
import { ADDED_LIGHT } from '../addedLight';
import { compileQuad } from '../compileQuad';
import { haltonOffset } from '../jitter';
import type { Lens } from '../blackhole/lightTable';
import type { WebLayer } from '../cells/WebLayer';
import { traceGalaxy } from '../galaxy/galaxy.wgsl';
import { nucleusUniforms } from '../galaxy/nucleus';
import { seeGalaxy } from '../galaxy/seen';
import { shapeUniforms } from '../galaxy/shapeUniforms';
import type { Moment, RunPass } from '../Layer';
import { storageTexture } from '../textures';
import { glowOf } from '../cluster/glow';
import { clusterGlow } from '../cluster/glow.wgsl';
import type { TrailLayer } from '../trail/TrailLayer';
import type { WindLayer } from '../wind/WindLayer';
import { from } from '../view';
import { COLUMNS, FACE, faceCorner, FACE_SCALE, FACES, NEAR_FACE, ROWS } from './atlas';
import { nucleusSky, skyMean } from './bare.wgsl';
import type { Site } from './site';

/**
 * A volume in the sky, the trail or a pulsar's cloud, is traced this often for each view, its steps starting at different depths, or they would show as rings. It
 * gives off light and hides none, so the passes simply add up. One view's pass at most is drawn in a frame of flight.
 */
const PASSES = 4;
/**
 * The Milky Way is seen from inside, where its noise is finer than a step: traced once, it breaks into streaks. So its
 * sky is averaged over this many passes, each starting elsewhere in the step, as GalaxyLayer averages over frames. They
 * are traced smaller, into a picture of their own, and laid into the view with the last, so no view is ever seen half done.
 */
const SOFT = 6, SOFT_FACE = 960;
/**
 * Seen from its middle, another galaxy fills the sky, and a view traced in one frame takes about 20 ms. So it is drawn a
 * square at a time, this many to a side, into a picture of its own, and copied into its place with the last, so that a sky in
 * use never shows half done.
 */
const SPLIT = 2;

/** A world ray along other axes. */
const turned = (ray: Node<'vec3'>, [x, y, z]: readonly Node<'vec3'>[]) => vec3(ray.dot(x), ray.dot(y), ray.dot(z));

/**
 * The sky round a site as seen from its middle, in six views (atlas.ts), with the near views of the light round a hole.
 * BareHoleLayer bends it. It is drawn a pass at a time, and again only when it has changed.
 */
export class SiteSky {
  /** The site whose sky this is. */
  site!: Site;
  /** What the lens reads: the six views, their mean light and the near views. */
  readonly picture;
  readonly mean;
  readonly nearPicture;
  private readonly atlas = new RenderTarget(COLUMNS * FACE, ROWS * FACE, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false });
  private readonly face = { right: uniform(new Vector3()), up: uniform(new Vector3()), forward: uniform(new Vector3()), corner: uniform(new Vector2()) };
  private readonly fillQuad: QuadMesh;
  private readonly galaxyQuad: QuadMesh;
  private readonly trailQuad: QuadMesh;
  private readonly windQuad: QuadMesh;
  /** The glow of a cluster, seen from its middle. */
  private readonly clusterQuad: QuadMesh;
  private readonly clusterSize = uniform(1);
  private readonly clusterLight = uniform(new Vector3());
  private readonly jitter = uniform(0.5);
  private readonly soft = new RenderTarget(SOFT_FACE, SOFT_FACE, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false });
  /** A view drawn in squares, until it is whole. */
  private readonly part = new RenderTarget(FACE, FACE, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false });
  private readonly emptyQuad: QuadMesh;
  private readonly softGalaxyQuad: QuadMesh;
  private readonly softShowQuad: QuadMesh;
  private readonly softTurn = uniform(0);
  private readonly softOffset = uniform(new Vector2());
  /** The galaxy in the sky: its shape and axes, the hole within it, and how it shows from there. */
  private readonly shape = shapeUniforms();
  readonly axes = [uniform(new Vector3()), uniform(new Vector3()), uniform(new Vector3())] as const;
  private readonly within = uniform(new Vector3());
  private readonly brightness = uniform(0);
  /** As the galaxy is to show by now. A view takes it up as it begins, so that its squares match. */
  private wanted = 0;
  private readonly givesWay = uniform(0);
  /**
   * The light round the hole is near it, so it shifts as the camera moves: it has small views of its own, from the
   * camera, drawn again only when it has changed enough to see.
   */
  readonly nucleus = nucleusUniforms();
  private readonly near = storageTexture(COLUMNS * NEAR_FACE, ROWS * NEAR_FACE);
  private readonly nearNode;
  private readonly meanNode;
  private drawnNear: number[] = [];
  /** Passes still to draw, each view's one after the other. */
  private queue: number[] = [];
  /** Whether every view has been drawn whole. */
  complete = false;
  /** Whether all that waits is to be drawn in this frame. */
  atOnce = false;
  /** A sky in use was resized, so it is drawn again at once. */
  resized = false;
  private readonly place = new Vector2();
  private most = 1;
  private density = 1;

  constructor(
    private readonly renderer: WebGPURenderer, private readonly camera: Camera, lens: Lens,
    private readonly web: WebLayer, trail: TrailLayer, wind: WindLayer,
  ) {
    // Black behind it all.
    const fill = new MeshBasicNodeMaterial({ blending: NoBlending, depthTest: false, depthWrite: false });
    fill.outputNode = vec4(0, 0, 0, 1);
    this.fillQuad = new QuadMesh(fill);
    this.galaxyQuad = new QuadMesh(this.galaxyMaterial(lens));
    const empty = new MeshBasicNodeMaterial({ transparent: true, blending: NoBlending, depthTest: false, depthWrite: false });
    empty.outputNode = vec4(0, 0, 0, 0);
    this.emptyQuad = new QuadMesh(empty);
    this.softGalaxyQuad = new QuadMesh(this.softMaterial(lens));
    const show = new MeshBasicNodeMaterial({
      transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: SrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
      depthTest: false, depthWrite: false,
    });
    show.outputNode = texture(this.soft.texture, screenCoordinate.xy.sub(this.face.corner).div(FACE));
    this.softShowQuad = new QuadMesh(show);
    this.trailQuad = new QuadMesh(this.passMaterial(runawayHome.place.trail!.axes.map((axis) => vec3(...axis)), (ray) => trail.trace(ray)));
    this.windQuad = new QuadMesh(this.passMaterial(wind.axes, (ray) => wind.trace(ray)));
    this.clusterQuad = new QuadMesh(this.clusterMaterial());

    const mean = this.mean = storageTexture(1, 1, FloatType), sky = this.picture = texture(this.atlas.texture);
    this.meanNode = Fn(() => { textureStore(mean, uvec2(globalId.xy), skyMean({ atlas: sky, s: sampler(sky) })).toWriteOnly(); })().compute(1, [1]);

    const { core, disc, aside } = this.nucleus;
    this.nearPicture = texture(this.near);
    this.nearNode = Fn(() => {
      textureStore(this.near, uvec2(globalId.xy), nucleusSky({
        pixel: vec2(globalId.xy), core, coreDisc: disc, coreAside: aside, x: this.axes[0], y: this.axes[1], z: this.axes[2],
      })).toWriteOnly();
    })().computeKernel([8, 8]);
  }

  get waiting(): number { return this.queue.length; }

  /**
   * Draws every view again, one step to a frame. Where views are drawn in squares, one begun is finished first and the
   * others follow it in turn, or a sky that changes every frame would only ever draw its first square.
   */
  redraw(): void {
    const all = this.all(), [next] = this.queue;
    if (next === undefined || this.squares === 1) { this.queue = all; return; }
    const each = all.length / FACES.length, from = Math.ceil(next / each) * each;
    this.queue = [...this.queue.slice(0, (each - (next % each)) % each), ...all.slice(from), ...all.slice(0, from)];
  }

  /** Forgets the sky drawn, and starts on that of another site. */
  take(site: Site): void {
    this.site = site;
    this.queue = this.all();
    this.complete = this.resized = false;
    this.wanted = 0; // set by look, which then counts as a change
  }

  // The galaxies' points are drawn for the screen's pixels. A sky in use is redrawn at once, as the change stalls anyway.
  resize(most: number, density: number): void {
    this.most = most;
    this.density = density;
    this.redraw();
    this.resized = this.complete;
  }

  /** A ray of the view being drawn, in world axes. */
  private faceRay(): Node<'vec3'> {
    const { right, up, forward, corner } = this.face;
    const screen = screenCoordinate.xy.sub(corner).div(FACE);
    return cameraRay({ screen, right, up, forward, scale: vec2(FACE_SCALE, FACE_SCALE) }) as unknown as Node<'vec3'>;
  }

  /** Whether its sky is the Milky Way from inside (SOFT). */
  private get softened(): boolean { return this.site.galaxy === milkyWay && !this.site.trail; }

  /** Passes to each view: a volume takes several, and so does a softened sky, before the first of those. */
  private get passes(): number { return (this.site.trail || this.site.wind ? PASSES : 1) + (this.softened ? SOFT - 1 : 0); }

  /** Squares each view is drawn in. Where there are more than one, there is one pass. */
  private get squares(): number { return this.softened || this.site.trail || this.site.wind ? 1 : SPLIT * SPLIT; }

  private all(): number[] { return Array.from({ length: FACES.length * this.passes * this.squares }, (_, i) => i); }

  /** Sets the galaxy's uniforms for the sky from the hole, and draws it again if it shows otherwise by now. */
  look({ hole, home, galaxy, trail }: Site, visited: Moment['visited']): void {
    const { x, y, z } = axesOf(galaxy), way = from(galaxy, hole.position), eye: Vec3 = [dot(way, x), dot(way, y), dot(way, z)];
    [x, y, z].forEach((axis, i) => this.axes[i].value.set(...axis));
    let seen = { eye, brightness: 0.36, givesWay: 0 }; // as GalaxyLayer has it, for a galaxy as small as RBH-1's looks from there
    if (trail) {
      this.shape.set(galaxy.galaxy);
      this.shape.inputs.spiral.value = 0; // no far picture's arms here
    } else {
      // As it will be once the stars have come, which they have when it shows.
      seen = seeGalaxy(this.shape, galaxy, eye, visited, hole.position, galaxy === home ? fullGivesWay(galaxy) : 0);
    }
    this.within.value.set(...seen.eye);
    this.givesWay.value = seen.givesWay;
    // Other galaxies visited dim it.
    if (Math.abs(seen.brightness - this.wanted) <= 0.01 * seen.brightness) return;
    this.wanted = seen.brightness;
    this.redraw();
  }

  /** The site's galaxy, over the far galaxies. */
  private galaxyMaterial(lens: Lens): MeshBasicNodeMaterial {
    const noise = texture3D(lens.noise);
    const material = new MeshBasicNodeMaterial({
      transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: SrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
      depthTest: false, depthWrite: false,
    });
    material.outputNode = Fn(() => traceGalaxy({
      noise, s: sampler(noise), eye: this.within, ray: turned(this.faceRay(), this.axes), ...this.shape.inputs,
      brightness: this.brightness, jitter: uniform(0.5), maxSteps: uniform(120), hidden: uniform(new Vector4(0, 0, 0, 2)),
      givesWay: this.givesWay,
      // The nucleus is not in these views, which are from the hole alone: the lens adds it (bare.wgsl.ts).
      core: vec4(0, 0, 0, 0), coreDisc: vec4(0, 0, 0, 0), coreAside: vec4(0, 0, 0, 0),
    }) as unknown as Node<'vec4'>)();
    return material;
  }

  /** One of the SOFT passes of the galaxy, added into the small picture. Blue noise spreads where the rays start. */
  private softMaterial(lens: Lens): MeshBasicNodeMaterial {
    const noise = texture3D(lens.noise), starts = blueNoiseTexture();
    const material = new MeshBasicNodeMaterial({
      transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor,
      depthTest: false, depthWrite: false,
    });
    const { right, up, forward } = this.face;
    material.outputNode = Fn(() => {
      const screen = screenCoordinate.xy.add(this.softOffset).div(SOFT_FACE);
      const ray = cameraRay({ screen, right, up, forward, scale: vec2(FACE_SCALE, FACE_SCALE) }) as unknown as Node<'vec3'>;
      return (traceGalaxy({
        noise, s: sampler(noise), eye: this.within, ray: turned(ray, this.axes), ...this.shape.inputs,
        brightness: this.brightness, jitter: textureLoad(starts, uvec2(screenCoordinate.xy).mod(BLUE_SIZE)).x.add(this.softTurn).fract(),
        maxSteps: uniform(120), hidden: uniform(new Vector4(0, 0, 0, 2)), givesWay: this.givesWay,
        core: vec4(0, 0, 0, 0), coreDisc: vec4(0, 0, 0, 0), coreAside: vec4(0, 0, 0, 0),
      }) as unknown as Node<'vec4'>).div(SOFT);
    })();
    return material;
  }

  /** One pass of a volume seen from the middle: the trail and its shock, or a pulsar's cloud. */
  private passMaterial(along: readonly Node<'vec3'>[], trace: TrailLayer['trace']): MeshBasicNodeMaterial {
    const material = new MeshBasicNodeMaterial({ ...ADDED_LIGHT });
    material.outputNode = Fn(() => {
      const light = trace({
        eye: uniform(new Vector3()), ray: turned(this.faceRay(), along), pixel: uniform((2 * FACE_SCALE) / FACE),
        jitter: this.jitter, steps: uniform(120), hidden: uniform(new Vector4(0, 0, 0, 2)),
      }).toVar();
      return vec4(light.xyz.div(PASSES), 1);
    })();
    return material;
  }

  private clusterMaterial(): MeshBasicNodeMaterial {
    const material = new MeshBasicNodeMaterial({ ...ADDED_LIGHT });
    material.outputNode = Fn(() => {
      const glow = clusterGlow({ ray: this.faceRay(), centre: vec3(0, 0, 0), size: this.clusterSize }) as unknown as Node<'float'>;
      return vec4(this.clusterLight.mul(glow), 1);
    })();
    return material;
  }

  /** Draws the views of the nucleus if the camera or its strength changed enough. */
  drawNear(pass: RunPass): void {
    const { core, disc, aside } = this.nucleus;
    if (!core.value.w) return;
    const now = [core.value, disc.value, aside.value].flatMap((v) => v.toArray());
    // Light-years, and shares of the strengths.
    if (now.every((value, i) => Math.abs(value - this.drawnNear[i]) <= 0.004)) return;
    this.drawnNear = now;
    pass('nucleus sky', () => this.renderer.compute(this.nearNode, [(COLUMNS * NEAR_FACE) / 8, (ROWS * NEAR_FACE) / 8, 1]));
  }

  /** Starts compiling what draws the sky. Leaves a render target of its own set. */
  prepare(): Promise<unknown>[] {
    const { renderer } = this;
    const built: Promise<unknown>[] = [renderer.compileComputeAsync([this.meanNode, this.nearNode])];
    const into = (to: RenderTarget, quads: readonly QuadMesh[]) => {
      renderer.setRenderTarget(to);
      for (const quad of quads) built.push(compileQuad(renderer, quad));
    };
    into(this.atlas, [this.fillQuad, this.galaxyQuad, this.softShowQuad, this.trailQuad, this.windQuad, this.clusterQuad]);
    into(this.soft, [this.emptyQuad, this.softGalaxyQuad]);
    return built;
  }

  /** Draws a pixel of everything, with autoClear off (BareHoleLayer.warm). */
  warm(): void {
    const { renderer, atlas, part } = this;
    renderer.compute(this.meanNode);
    // The picture for squares is made now, and copied once, over what is drawn next.
    part.viewport.set(0, 0, 1, 1);
    part.scissor.set(0, 0, 1, 1);
    part.scissorTest = true;
    renderer.setRenderTarget(part);
    this.fillQuad.render(renderer);
    renderer.copyTextureToTexture(part.texture, atlas.texture);
    atlas.viewport.set(0, 0, 1, 1);
    atlas.scissor.set(0, 0, 1, 1);
    atlas.scissorTest = true;
    renderer.setRenderTarget(atlas);
    for (const quad of [this.fillQuad, this.galaxyQuad, this.softShowQuad, this.trailQuad, this.windQuad, this.clusterQuad]) quad.render(renderer);
    this.soft.viewport.set(0, 0, 1, 1);
    this.soft.scissor.set(0, 0, 1, 1);
    this.soft.scissorTest = true;
    renderer.setRenderTarget(this.soft);
    for (const quad of [this.emptyQuad, this.softGalaxyQuad]) quad.render(renderer);
    this.soft.viewport.set(0, 0, SOFT_FACE, SOFT_FACE);
    this.soft.scissorTest = false;
  }

  /** One step of what waits, or all of it at once, and then their mean light. */
  draw(pass: RunPass): void {
    if (!this.queue.length) return;
    const now = this.queue.splice(0, this.atOnce ? this.queue.length : 1);
    pass('hole sky', () => {
      for (const n of now) this.drawPass(n);
      if (!this.queue.length) this.renderer.compute(this.meanNode);
    });
    this.complete ||= !this.queue.length;
    this.resized = false;
  }

  /**
   * Draws one pass of one view of the sky from the hole, the first with what lies behind its volume. The galaxies are drawn
   * by their own layer, as if the camera looked there.
   */
  private drawPass(n: number): void {
    const { renderer, camera, atlas, face, passes, squares } = this, each = passes * squares, i = Math.floor(n / each), { forward, right, up } = FACES[i];
    const [left, top] = faceCorner(i), target = squares > 1 ? this.part : atlas, [x, y] = squares > 1 ? [0, 0] : [left, top];
    if (n % each === 0) this.brightness.value = this.wanted;
    const softened = this.softened, lead = softened ? SOFT - 1 : 0, square = squares > 1 ? n % each : 0, k = squares > 1 ? 0 : n % each, m = k - lead;
    face.right.value.set(...right); face.up.value.set(...up); face.forward.value.set(...forward);
    face.corner.value.set(x, y);
    if (softened && k <= lead) {
      this.softTurn.value = k / SOFT;
      this.softOffset.value.set(...haltonOffset(k));
      renderer.setRenderTarget(this.soft);
      if (!k) this.emptyQuad.render(renderer);
      this.softGalaxyQuad.render(renderer);
      if (m < 0) return;
    }
    this.jitter.value = (m + 0.5) / (passes - lead);
    const kept = {
      right: camera.now.right.value.clone(), up: camera.now.up.value.clone(), forward: camera.now.forward.value.clone(),
      scale: camera.scale.value.clone(), size: camera.size.value.clone(), pixelAngle: camera.pixelAngle.value,
    };
    camera.now.right.value.set(...right); camera.now.up.value.set(...up); camera.now.forward.value.set(...forward);
    camera.scale.value.set(FACE_SCALE, FACE_SCALE);
    camera.size.value.set(FACE, FACE);
    camera.pixelAngle.value = (2 * FACE_SCALE) / FACE;
    target.viewport.set(x, y, FACE, FACE);
    const side = squares > 1 ? FACE / SPLIT : FACE;
    target.scissor.set(x + (square % SPLIT) * side, y + Math.floor(square / SPLIT) * side, side, side);
    target.scissorTest = true;
    renderer.setRenderTarget(target);
    if (m === 0) {
      this.fillQuad.render(renderer);
      // A point's light is counted per pixel, and these pixels span more sky than the screen's.
      this.web.resize(this.most, this.density * (kept.pixelAngle / camera.pixelAngle.value));
      this.web.draw(target, (_, run) => run());
      this.web.resize(this.most, this.density);
      renderer.setRenderTarget(target);
      (softened ? this.softShowQuad : this.galaxyQuad).render(renderer);
      const { cluster } = this.site;
      if (cluster) {
        const glow = glowOf(cluster.shape, 0, camera.pixelAngle.value);
        this.clusterSize.value = glow.size;
        this.clusterLight.value.set(...cluster.shape.glow.colour).multiplyScalar(glow.light);
        this.clusterQuad.render(renderer);
      }
    }
    if (this.site.trail) this.trailQuad.render(renderer);
    if (this.site.wind) this.windQuad.render(renderer);
    camera.now.right.value.copy(kept.right); camera.now.up.value.copy(kept.up); camera.now.forward.value.copy(kept.forward);
    camera.scale.value.copy(kept.scale);
    camera.size.value.copy(kept.size);
    camera.pixelAngle.value = kept.pixelAngle;
    if (squares > 1 && square === squares - 1) renderer.copyTextureToTexture(this.part.texture, atlas.texture, null, this.place.set(left, top));
  }
}
