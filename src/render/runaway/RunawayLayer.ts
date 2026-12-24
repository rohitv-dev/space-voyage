import {
  CustomBlending, FloatType, MeshBasicNodeMaterial, NoBlending, OneFactor, OneMinusSrcAlphaFactor, QuadMesh, RenderTarget, RGBAFormat,
  HalfFloatType, SrcAlphaFactor, Vector2, Vector3, Vector4, ZeroFactor, type Node, type WebGPURenderer,
} from 'three/webgpu';
import {
  Fn, globalId, sampler, screenCoordinate, texture, texture3D, textureLoad, textureStore, uniform, uvec2, vec2, vec3, vec4,
} from 'three/tsl';
import { horizonRadiusMetres } from '../../physics/orbits';
import { displacement } from '../../space/frames';
import { LIGHT_YEAR } from '../../space/units';
import { dot, length, scale, type Vec3 } from '../../space/vec3';
import { axesOf } from '../../world/home';
import { leftGalaxy, rbh1, runawayHome } from '../../world/runaway';
import type { Space } from '../../world/space';
import { cameraRay, Eye, type Camera } from '../Camera';
import type { Lens } from '../blackhole/lightTable';
import type { WebLayer } from '../cells/WebLayer';
import { traceGalaxy } from '../galaxy/galaxy.wgsl';
import { shapeUniforms } from '../galaxy/shapeUniforms';
import type { Layer, Moment, Presence, RunPass } from '../Layer';
import { StarField, type HomeStars } from '../sky/StarField';
import { storageTexture } from '../textures';
import type { TrailLayer } from '../trail/TrailLayer';
import { from } from '../view';
import { COLUMNS, FACE, faceCorner, FACE_SCALE, FACES, ROWS } from './atlas';
import { lensPicture, skyMean } from './runaway.wgsl';

/**
 * Distances from the hole, in horizon radii. It covers everything within the first, and fades in from the second. The
 * pictures it needs are made from the third on, ahead of time.
 */
const COVERS = 20000, FADES = 60000, PREPARES = 200000;
/** Frames the cells must have been full before their stars are gathered, as new ones only then show. */
const SETTLED = 2;
/**
 * The trail is traced this often for each view, its steps starting at different depths, or they would show as rings. It
 * gives off light and hides none, so the passes simply add up. One view's pass at most is drawn in a frame of flight.
 */
const PASSES = 4;
const all = () => Array.from({ length: FACES.length * PASSES }, (_, i) => i);

/** A world ray along other axes. */
const turned = (ray: Node<'vec3'>, axes: readonly Vec3[]) =>
  vec3(...(axes.map((axis) => ray.dot(vec3(...axis))) as [Node<'float'>, Node<'float'>, Node<'float'>]));

/**
 * A black hole with no disc, which bends the sky and the stars around it. Nothing near it has parallax but the stars, so
 * the smooth sky is drawn once from the hole into six views, and each pixel looks up where its bent ray comes from.
 */
export class RunawayLayer implements Layer {
  private readonly eye = new Eye();
  private readonly stars: StarField;
  private readonly home: HomeStars;
  private readonly atlas = new RenderTarget(COLUMNS * FACE, ROWS * FACE, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false });
  private readonly face = { right: uniform(new Vector3()), up: uniform(new Vector3()), forward: uniform(new Vector3()), corner: uniform(new Vector2()) };
  private readonly presence = uniform(0);
  private readonly fill: QuadMesh;
  private readonly galaxy: QuadMesh;
  private readonly trail: QuadMesh;
  private readonly jitter = uniform(0.5);
  private readonly screen: QuadMesh;
  private readonly meanNode;
  /** Passes still to draw, each view's one after the other. */
  private waiting = all();
  /** Whether every view has been drawn whole. */
  private complete = false;
  private gathered = false;
  private filled = 0;
  private atOnce = false;
  private resized = false;
  private most = 1;
  private density = 1;

  constructor(
    private readonly renderer: WebGPURenderer, private readonly camera: Camera, lens: Lens, space: Space,
    private readonly web: WebLayer, trail: TrailLayer,
  ) {
    const capacity = space.stars.count * space.stars.capacity;
    this.home = { data: new Float32Array(capacity * 8), capacity, count: 0 };
    this.stars = new StarField(renderer, camera, this.eye, lens, this.home);
    this.stars.unit.value = horizonRadiusMetres(rbh1.blackHole!.solarMasses) / LIGHT_YEAR;

    // Black behind it all.
    const fill = new MeshBasicNodeMaterial({ blending: NoBlending, depthTest: false, depthWrite: false });
    fill.outputNode = vec4(0, 0, 0, 1);
    this.fill = new QuadMesh(fill);
    this.galaxy = new QuadMesh(this.galaxyMaterial(lens));
    this.trail = new QuadMesh(this.trailMaterial(trail));

    const mean = storageTexture(1, 1, FloatType), sky = texture(this.atlas.texture);
    this.meanNode = Fn(() => { textureStore(mean, uvec2(globalId.xy), skyMean({ atlas: sky, s: sampler(sky) })).toWriteOnly(); })().compute(1, [1]);

    const material = new MeshBasicNodeMaterial({
      transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, depthTest: false, depthWrite: false,
    });
    const lut = texture(lens.table), at = screenCoordinate.xy;
    const { now: { right, up, forward }, scale: view, size, pixelAngle } = camera;
    material.outputNode = lensPicture({
      lut, lutSampler: sampler(lut), atlas: sky, atlasSampler: sampler(sky), mean: textureLoad(mean, uvec2(0, 0)),
      stars: textureLoad(this.stars.image, at.toIVec2()), eye: this.eye.now,
      direction: cameraRay({ screen: at.div(size), right, up, forward, scale: view }), pixelAngle, presence: this.presence,
    }) as unknown as Node<'vec4'>;
    this.screen = new QuadMesh(material);
  }

  /** A ray of the view being drawn, in world axes. */
  private faceRay(): Node<'vec3'> {
    const { right, up, forward, corner } = this.face;
    const screen = screenCoordinate.xy.sub(corner).div(FACE);
    return cameraRay({ screen, right, up, forward, scale: vec2(FACE_SCALE, FACE_SCALE) }) as unknown as Node<'vec3'>;
  }

  /** The galaxy it left, over the far galaxies. */
  private galaxyMaterial(lens: Lens): MeshBasicNodeMaterial {
    const noise = texture3D(lens.noise), { x, y, z } = axesOf(leftGalaxy), axes = [x, y, z], galaxy = leftGalaxy.galaxy;
    const at = from(leftGalaxy, rbh1.position), shape = shapeUniforms();
    shape.set(galaxy);
    shape.inputs.spiral.value = 0; // no far picture's arms here
    const material = new MeshBasicNodeMaterial({
      transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: SrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
      depthTest: false, depthWrite: false,
    });
    material.outputNode = Fn(() => traceGalaxy({
      noise, s: sampler(noise), eye: uniform(new Vector3(...(axes.map((axis) => dot(at, axis)) as [number, number, number]))),
      ray: turned(this.faceRay(), axes),
      ...shape.inputs,
      // As GalaxyLayer has it, for a galaxy as small as this one looks from here.
      brightness: uniform(0.36), jitter: uniform(0.5), maxSteps: uniform(120), hidden: uniform(new Vector4(0, 0, 0, 2)), givesWay: uniform(0),
    }) as unknown as Node<'vec4'>)();
    return material;
  }

  /** One pass of the trail and its shock. */
  private trailMaterial(trail: TrailLayer): MeshBasicNodeMaterial {
    const material = new MeshBasicNodeMaterial({
      transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
      depthTest: false, depthWrite: false,
    });
    material.outputNode = Fn(() => {
      const light = trail.trace({
        eye: uniform(new Vector3()), ray: turned(this.faceRay(), runawayHome.place.trail!.axes), pixel: uniform((2 * FACE_SCALE) / FACE),
        jitter: this.jitter, steps: uniform(120), hidden: uniform(new Vector4(0, 0, 0, 2)),
      }).toVar();
      return vec4(light.xyz.div(PASSES), 1);
    })();
    return material;
  }

  resize(most: number, density: number): void {
    this.most = most;
    this.density = density;
    this.stars.resize(density);
    // The galaxies' points are drawn for the screen's pixels. A sky in use is redrawn at once, as the change stalls anyway.
    this.waiting = all();
    this.resized = this.complete;
  }

  async prepare(target: RenderTarget): Promise<void> {
    const { renderer, atlas } = this;
    this.eye.update([0, 0, 30], true);
    this.stars.place(); // builds the compute shaders now
    await this.stars.prepare();
    renderer.compute(this.meanNode);
    // Drawn for real, a pixel each: compiling ahead misses these, and the first flight here would stall.
    renderer.autoClear = false;
    atlas.viewport.set(0, 0, 1, 1);
    atlas.scissor.set(0, 0, 1, 1);
    atlas.scissorTest = true;
    renderer.setRenderTarget(atlas);
    for (const quad of [this.fill, this.galaxy, this.trail]) quad.render(renderer);
    this.stars.draw();
    renderer.setRenderTarget(target);
    this.screen.render(renderer);
    renderer.setRenderTarget(null);
    renderer.autoClear = true;
  }

  update({ pose, space, step, snap }: Moment): Presence {
    const position = from(rbh1, pose.position), distance = length(position);
    if (distance > PREPARES) return 'rest';
    this.eye.update(position, true);
    this.atOnce = !!snap || step < 0 || this.resized;
    this.gather(space);
    // Galaxies that came or went since are in the sky no longer as drawn.
    if (!space.galaxies.filled) this.waiting = all();
    const t = Math.min(1, Math.max(0, Math.log(distance / COVERS) / Math.log(FADES / COVERS)));
    const ready = this.gathered && (this.complete || this.atOnce);
    this.presence.value = ready ? 1 - t * t * (3 - 2 * t) : 0;
    if (this.presence.value >= 1) return 'cover';
    return this.presence.value > 0 || this.waiting.length ? 'show' : 'rest';
  }

  /** Takes the stars of the home around the hole, once its cells are full, and again if they were refilled. */
  private gather({ stars, home }: Space): void {
    if (stars.of !== runawayHome.key || !stars.filled) {
      if (stars.of !== runawayHome.key) this.gathered = false;
      this.filled = 0;
      return;
    }
    if (++this.filled !== SETTLED) return;
    const [x, y, z] = scale(displacement(home.place.position, rbh1.position), 1 / LIGHT_YEAR);
    const { data } = this.home;
    let count = 0;
    stars.find([x, y, z], false, (dx, dy, dz, _distance, values, start) => {
      data.set([dx, dy, dz, values[start + 3], values[start + 4], stars.reachAt(start)], 8 * count++);
      return Infinity; // none is the one looked for
    });
    this.home.count = count;
    this.gathered = true;
    this.stars.refresh();
  }

  /**
   * Draws one pass of one view of the sky from the hole, the first with what lies behind the trail. The galaxies are drawn
   * by their own layer, as if the camera looked there.
   */
  private drawPass(n: number): void {
    const { renderer, camera, atlas, face } = this, i = Math.floor(n / PASSES), { forward, right, up } = FACES[i];
    const [x, y] = faceCorner(i);
    this.jitter.value = ((n % PASSES) + 0.5) / PASSES;
    const kept = {
      right: camera.now.right.value.clone(), up: camera.now.up.value.clone(), forward: camera.now.forward.value.clone(),
      scale: camera.scale.value.clone(), size: camera.size.value.clone(), pixelAngle: camera.pixelAngle.value,
    };
    camera.now.right.value.set(...right); camera.now.up.value.set(...up); camera.now.forward.value.set(...forward);
    camera.scale.value.set(FACE_SCALE, FACE_SCALE);
    camera.size.value.set(FACE, FACE);
    camera.pixelAngle.value = (2 * FACE_SCALE) / FACE;
    face.right.value.set(...right); face.up.value.set(...up); face.forward.value.set(...forward);
    face.corner.value.set(x, y);
    atlas.viewport.set(x, y, FACE, FACE);
    atlas.scissor.set(x, y, FACE, FACE);
    atlas.scissorTest = true;
    renderer.setRenderTarget(atlas);
    if (n % PASSES === 0) {
      this.fill.render(renderer);
      // A point's light is counted per pixel, and these pixels span more sky than the screen's.
      this.web.resize(this.most, this.density * (kept.pixelAngle / camera.pixelAngle.value));
      this.web.draw(atlas, (_, run) => run());
      this.web.resize(this.most, this.density);
      renderer.setRenderTarget(atlas);
      this.galaxy.render(renderer);
    }
    this.trail.render(renderer);
    camera.now.right.value.copy(kept.right); camera.now.up.value.copy(kept.up); camera.now.forward.value.copy(kept.forward);
    camera.scale.value.copy(kept.scale);
    camera.size.value.copy(kept.size);
    camera.pixelAngle.value = kept.pixelAngle;
  }

  draw(target: RenderTarget, pass: RunPass): void {
    if (this.waiting.length) {
      const now = this.waiting.splice(0, this.atOnce ? this.waiting.length : 1);
      pass('hole sky', () => {
        for (const n of now) this.drawPass(n);
        if (!this.waiting.length) this.renderer.compute(this.meanNode);
      });
      this.complete ||= !this.waiting.length;
      this.resized = false;
    }
    if (!this.presence.value) return;
    pass('lensed stars', () => { this.stars.place(); this.stars.draw(); });
    pass('lens', () => { this.renderer.setRenderTarget(target); this.screen.render(this.renderer); });
  }
}
