import {
  CustomBlending, FloatType, MeshBasicNodeMaterial, NoBlending, OneFactor, OneMinusSrcAlphaFactor, QuadMesh, RenderTarget, RGBAFormat,
  HalfFloatType, SrcAlphaFactor, Vector2, Vector3, Vector4, ZeroFactor, type Node, type WebGPURenderer,
} from 'three/webgpu';
import {
  Fn, globalId, sampler, screenCoordinate, texture, texture3D, textureLoad, textureStore, uniform, uvec2, vec2, vec3, vec4,
} from 'three/tsl';
import { ballRim } from '../../physics/ball';
import { displacement } from '../../space/frames';
import { LIGHT_YEAR } from '../../space/units';
import { add, dot, scale, type Vec3 } from '../../space/vec3';
import { sidesOf } from '../../world/directions';
import { smooth } from '../../world/galaxyShape';
import { turnedBy } from '../../world/neutronStars';
import { LEAST_EXPOSURE } from '../post/Finish';
import { UP, type Place } from '../../world/types';
import { axesOf as axesAbout } from '../../world/directions';
import { milkyWay } from '../../world/handcrafted';
import { axesOf, milkyWayHome } from '../../world/home';
import { runawayHome } from '../../world/runaway';
import { fullGivesWay, type Space } from '../../world/space';
import { cameraRay, Eye, type Camera } from '../Camera';
import { BLUE_SIZE, blueNoiseTexture } from '../blueNoise';
import { haltonOffset } from '../jitter';
import type { Lens } from '../blackhole/lightTable';
import type { WebLayer } from '../cells/WebLayer';
import { traceGalaxy } from '../galaxy/galaxy.wgsl';
import { DRIFT, natureOf } from '../bodies/BodiesLayer';
import { BALL_EDGE, BALL_LIGHT, resolvedShare } from '../bodies/visible';
import { nucleusUniforms } from '../galaxy/nucleus';
import { seeGalaxy } from '../galaxy/seen';
import { shapeUniforms } from '../galaxy/shapeUniforms';
import type { Layer, Moment, Presence, RunPass, Visited } from '../Layer';
import { StarField, type HomeStars } from '../sky/StarField';
import { storageTexture } from '../textures';
import type { TrailLayer } from '../trail/TrailLayer';
import type { WindLayer } from '../wind/WindLayer';
import { from } from '../view';
import { COLUMNS, FACE, faceCorner, FACE_SCALE, FACES, NEAR_FACE, ROWS } from './atlas';
import { lensPicture, nucleusSky, skyMean } from './bare.wgsl';
import { fadeTaken, gatherStars, type Taken } from './gather';
import { COVERS, FADES, nearestSite, rbh1Site, sitesOf, type Site } from './site';

/** The pictures it needs are made from this many horizon radii on, ahead of time. */
const PREPARES = 1000000;
/** Frames the cells must have been full before their stars are gathered, as new ones only then show. */
const SETTLED = 2;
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
/** How far the eye stays open by a neutron star: the least exposure with a cloud round it and without. */
const OPEN = { bare: 0.9, cloud: 0.6 } as const;
/** How much more light the stars round a rich site give, in full within so many horizon radii. */
const RICH = { gain: 10, full: 300 } as const;
/** Degrees between a neutron star's axis and its magnetic pole. Chosen. */
const SPOT_LEAN = 42;

/** A world ray along other axes. */
const turned = (ray: Node<'vec3'>, [x, y, z]: readonly Node<'vec3'>[]) => vec3(ray.dot(x), ray.dot(y), ray.dot(z));

/**
 * A black hole with no disc of its own here, or a neutron star, which bends the sky and the stars around it. Nothing
 * near it has parallax but the stars, so the smooth sky is drawn once from the hole into six views, and each pixel looks
 * up where its bent ray comes from. It shows one hole at a time, the nearest site (site.ts).
 */
export class BareHoleLayer implements Layer {
  private readonly eye = new Eye();
  private readonly stars: StarField;
  private readonly home: HomeStars;
  private readonly atlas = new RenderTarget(COLUMNS * FACE, ROWS * FACE, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false });
  private readonly face = { right: uniform(new Vector3()), up: uniform(new Vector3()), forward: uniform(new Vector3()), corner: uniform(new Vector2()) };
  private readonly presence = uniform(0);
  /** A neutron star in the middle: see lensPicture. */
  private readonly ball = uniform(0);
  private readonly resolved = uniform(0);
  /** A neutron star's axis and how far it has turned, and the pole of its hot spots: see lensPicture. */
  private readonly spin = uniform(new Vector4(0, 1, 0, 0));
  private readonly spot = uniform(new Vector4());
  private readonly companionFace = uniform(0);
  /** The least exposure the eye may close to in this view (Finish), so that the stars round a neutron star stay. */
  steadies = LEAST_EXPOSURE;
  /** The star beside a small hole: its place from the hole and radius, in horizon radii, or no radius for none. */
  private readonly companion = uniform(new Vector4());
  private readonly companionColour = uniform(new Vector3());
  /** As BodiesLayer has its surface: seed and drift, then its axes. */
  private readonly companionSeed = uniform(new Vector4());
  private readonly companionAxes = [uniform(new Vector3()), uniform(new Vector3()), uniform(new Vector3())] as const;
  private drawnCompanion?: Place;
  private readonly fill: QuadMesh;
  private readonly galaxy: QuadMesh;
  private readonly trail: QuadMesh;
  private readonly wind: QuadMesh;
  private readonly jitter = uniform(0.5);
  private readonly soft = new RenderTarget(SOFT_FACE, SOFT_FACE, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false });
  private readonly empty: QuadMesh;
  private readonly softGalaxy: QuadMesh;
  private readonly softShow: QuadMesh;
  private readonly softTurn = uniform(0);
  private readonly softOffset = uniform(new Vector2());
  /** The galaxy in the sky: its shape and axes, the hole within it, and how it shows from there. */
  private readonly shape = shapeUniforms();
  private readonly axes = [uniform(new Vector3()), uniform(new Vector3()), uniform(new Vector3())] as const;
  private readonly within = uniform(new Vector3());
  private readonly brightness = uniform(0);
  private readonly givesWay = uniform(0);
  /**
   * The light round the hole is near it, so it shifts as the camera moves: it has small views of its own, from the
   * camera, drawn again only when it has changed enough to see.
   */
  private readonly nucleus = nucleusUniforms();
  private readonly near = storageTexture(COLUMNS * NEAR_FACE, ROWS * NEAR_FACE);
  private readonly nearNode;
  private drawnNear: number[] = [];
  private site!: Site;
  private readonly screen: QuadMesh;
  private readonly meanNode;
  /** Passes still to draw, each view's one after the other. */
  private waiting: number[] = [];
  /** Whether every view has been drawn whole. */
  private complete = false;
  private gathered = false;
  private filled = 0;
  /** The stars drawn exactly elsewhere when the stars were gathered, and where those are among them. */
  private exact: readonly Visited[] = [];
  private taken: readonly Taken[] = [];
  private atOnce = false;
  private resized = false;
  private most = 1;
  private density = 1;

  constructor(
    private readonly renderer: WebGPURenderer, private readonly camera: Camera, lens: Lens, space: Space,
    private readonly web: WebLayer, trail: TrailLayer, wind: WindLayer,
  ) {
    const real = space.realStars?.blocks;
    const capacity = space.stars.count * space.stars.capacity + (real ? real.count * real.capacity : 0);
    this.home = { data: new Float32Array(capacity * 8), capacity, count: 0 };
    this.stars = new StarField(renderer, camera, this.eye, lens, this.home);
    // One is always set, so that prepare can draw it.
    this.take(rbh1Site);
    this.look(rbh1Site, []);

    // Black behind it all.
    const fill = new MeshBasicNodeMaterial({ blending: NoBlending, depthTest: false, depthWrite: false });
    fill.outputNode = vec4(0, 0, 0, 1);
    this.fill = new QuadMesh(fill);
    this.galaxy = new QuadMesh(this.galaxyMaterial(lens));
    const empty = new MeshBasicNodeMaterial({ transparent: true, blending: NoBlending, depthTest: false, depthWrite: false });
    empty.outputNode = vec4(0, 0, 0, 0);
    this.empty = new QuadMesh(empty);
    this.softGalaxy = new QuadMesh(this.softMaterial(lens));
    const show = new MeshBasicNodeMaterial({
      transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: SrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
      depthTest: false, depthWrite: false,
    });
    show.outputNode = texture(this.soft.texture, screenCoordinate.xy.sub(this.face.corner).div(FACE));
    this.softShow = new QuadMesh(show);
    this.trail = new QuadMesh(this.passMaterial(runawayHome.place.trail!.axes, (ray) => trail.trace(ray)));
    this.wind = new QuadMesh(this.passMaterial(wind.axes, (ray) => wind.trace(ray)));

    const mean = storageTexture(1, 1, FloatType), sky = texture(this.atlas.texture);
    this.meanNode = Fn(() => { textureStore(mean, uvec2(globalId.xy), skyMean({ atlas: sky, s: sampler(sky) })).toWriteOnly(); })().compute(1, [1]);

    const { core, disc, aside } = this.nucleus, near = texture(this.near);
    this.nearNode = Fn(() => {
      textureStore(this.near, uvec2(globalId.xy), nucleusSky({
        pixel: vec2(globalId.xy), core, coreDisc: disc, coreAside: aside, x: this.axes[0], y: this.axes[1], z: this.axes[2],
      })).toWriteOnly();
    })().computeKernel([8, 8]);

    const material = new MeshBasicNodeMaterial({
      transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, depthTest: false, depthWrite: false,
    });
    const lut = texture(lens.table), at = screenCoordinate.xy;
    const { now: { right, up, forward }, scale: view, size, pixelAngle } = camera;
    material.outputNode = lensPicture({
      lut, lutSampler: sampler(lut), atlas: sky, atlasSampler: sampler(sky), mean: textureLoad(mean, uvec2(0, 0)),
      stars: textureLoad(this.stars.image, at.toIVec2()), eye: this.eye.now,
      direction: cameraRay({ screen: at.div(size), right, up, forward, scale: view }), pixelAngle, presence: this.presence,
      nucleus: near, nucleusSampler: sampler(near), core, x: this.axes[0], y: this.axes[1], z: this.axes[2],
      ball: this.ball, glow: uniform(new Vector3(...BALL_LIGHT)), resolved: this.resolved,
      rimLight: uniform(new Vector3(...BALL_EDGE)), spin: this.spin, spot: this.spot, companionFace: this.companionFace,
      noise: texture3D(lens.noise), noiseSampler: sampler(texture3D(lens.noise)), companion: this.companion,
      companionColour: this.companionColour, companionSeed: this.companionSeed, companionX: this.companionAxes[0],
      companionY: this.companionAxes[1], companionZ: this.companionAxes[2],
    }) as unknown as Node<'vec4'>;
    this.screen = new QuadMesh(material);
  }

  /** The star that its sky shows, bent, as of the last update. Nothing else may draw it then. */
  get lensed(): Place | undefined { return this.drawnCompanion; }

  /** Once the sky covers the view, the star beside a small hole is part of it. Until then BodiesLayer draws it. */
  private lookAtCompanion({ hole, horizon, companion }: Site, seconds: number): void {
    this.drawnCompanion = this.presence.value >= 1 ? companion : undefined;
    this.companion.value.w = 0;
    if (!this.drawnCompanion) return;
    const { body, radius, axis = UP } = this.drawnCompanion, { seed } = natureOf(this.drawnCompanion);
    const [x, y, z] = scale(displacement(hole.position, this.drawnCompanion.position), 1 / horizon);
    this.companion.value.set(x, y, z, radius / horizon);
    this.companionColour.value.set(...body!.colour);
    this.companionFace.value = body!.face ?? 0;
    this.companionSeed.value.set(...seed, (seconds / DRIFT) % 1);
    axesAbout(axis).forEach((one, i) => this.companionAxes[i].value.set(...one));
  }

  /** A neutron star's turning, and the eye held open by it. */
  private lookAtBall({ hole, wind }: Site, seconds: number): void {
    const star = hole.neutronStar;
    if (!star) return;
    this.spin.value.set(...star.axis, turnedBy(star, seconds));
    // The magnetic pole leans from the axis. Only the star whose spots are known to be many has them shown.
    const side = sidesOf(star.axis)[0], lean = (SPOT_LEAN * Math.PI) / 180;
    this.spot.value.set(...add(scale(star.axis, Math.cos(lean)), scale(side, Math.sin(lean))), star.kind === 'fast' ? 0.75 : 0);
    // By a cloud, which is bright itself, the eye may close further.
    this.steadies = LEAST_EXPOSURE + ((wind ? OPEN.cloud : OPEN.bare) - LEAST_EXPOSURE) * this.presence.value;
  }

  /** Lifts the stars round a ball or a dark hole as the camera nears, all by the same, to show a rich sky. */
  private enrich({ rich }: Site, distance: number): void {
    const near = rich ? 1 - smooth(Math.log(RICH.full), Math.log(COVERS), Math.log(distance)) : 0;
    this.stars.gain.value = RICH.gain ** near;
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

  private all(): number[] { return Array.from({ length: FACES.length * this.passes }, (_, i) => i); }

  /** Forgets the hole shown, and starts on another. */
  private take(site: Site): void {
    this.site = site;
    this.waiting = this.all();
    this.complete = this.gathered = this.resized = false;
    this.filled = 0;
    this.taken = [];
    this.stars.unit.value = site.horizon / LIGHT_YEAR;
    this.brightness.value = 0; // set by look, which then counts as a change
  }

  /** Sets the galaxy's uniforms for the sky from the hole, and draws it again if it shows otherwise by now. */
  private look({ hole, home, galaxy, trail }: Site, visited: Moment['visited']): void {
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
    if (Math.abs(seen.brightness - this.brightness.value) <= 0.01 * seen.brightness) return;
    this.brightness.value = seen.brightness;
    this.waiting = this.all();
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
  private passMaterial(along: readonly Vec3[], trace: TrailLayer['trace']): MeshBasicNodeMaterial {
    const material = new MeshBasicNodeMaterial({
      transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
      depthTest: false, depthWrite: false,
    });
    material.outputNode = Fn(() => {
      const axes = along.map((axis) => vec3(...axis));
      const light = trace({
        eye: uniform(new Vector3()), ray: turned(this.faceRay(), axes), pixel: uniform((2 * FACE_SCALE) / FACE),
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
    this.waiting = this.all();
    this.resized = this.complete;
  }

  /** Draws the views of the nucleus if the camera or its strength changed enough. */
  private drawNear(pass: RunPass): void {
    const { core, disc, aside } = this.nucleus;
    if (!core.value.w) return;
    const now = [core.value, disc.value, aside.value].flatMap((v) => v.toArray());
    // Light-years, and shares of the strengths.
    if (now.every((value, i) => Math.abs(value - this.drawnNear[i]) <= 0.004)) return;
    this.drawnNear = now;
    pass('nucleus sky', () => this.renderer.compute(this.nearNode, [(COLUMNS * NEAR_FACE) / 8, (ROWS * NEAR_FACE) / 8, 1]));
  }

  async prepare(target: RenderTarget): Promise<void> {
    const { renderer, atlas } = this;
    this.eye.update([0, 0, 30], true);
    this.stars.place(); // builds the compute shaders now
    await this.stars.prepare();
    renderer.compute(this.meanNode);
    renderer.compute(this.nearNode, [1, 1, 1]);
    // Drawn for real, a pixel each: compiling ahead misses these, and the first flight here would stall.
    renderer.autoClear = false;
    atlas.viewport.set(0, 0, 1, 1);
    atlas.scissor.set(0, 0, 1, 1);
    atlas.scissorTest = true;
    renderer.setRenderTarget(atlas);
    for (const quad of [this.fill, this.galaxy, this.softShow, this.trail, this.wind]) quad.render(renderer);
    this.soft.viewport.set(0, 0, 1, 1);
    this.soft.scissor.set(0, 0, 1, 1);
    this.soft.scissorTest = true;
    renderer.setRenderTarget(this.soft);
    for (const quad of [this.empty, this.softGalaxy]) quad.render(renderer);
    this.soft.viewport.set(0, 0, SOFT_FACE, SOFT_FACE);
    this.soft.scissorTest = false;
    this.stars.draw();
    renderer.setRenderTarget(target);
    this.screen.render(renderer);
    renderer.setRenderTarget(null);
    renderer.autoClear = true;
  }

  update({ pose, space, places, visited, seconds, step, snap }: Moment): Presence {
    const nearest = nearestSite(sitesOf(visited, places), pose.position, PREPARES);
    this.drawnCompanion = undefined;
    this.steadies = LEAST_EXPOSURE;
    if (!nearest) return 'rest';
    const { site, eye, distance } = nearest;
    // By the key and name: a galaxy forgotten and visited again has new places, but the same hole.
    if (site.key !== this.site.key || site.hole.name !== this.site.hole.name) this.take(site);
    this.site = site;
    this.look(site, visited);
    this.eye.update(eye, true);
    // Along the galaxy's axes, as GalaxyLayer has it, so that its grain stays put.
    const { x, y, z } = axesOf(site.galaxy);
    this.nucleus.set(site, pose.position, [x, y, z]);
    this.ball.value = site.ball;
    // In window pixels, as BodiesLayer has its point.
    this.resolved.value = site.ball
      ? resolvedShare(ballRim(site.ball, distance) / this.camera.pixelAngle.value / Math.min(2, this.density)) : 0;
    this.atOnce = !!snap || step < 0 || this.resized;
    this.gather(space, visited);
    // Galaxies that came or went since are in the sky no longer as drawn.
    if (!space.galaxies.filled) this.waiting = this.all();
    const t = Math.min(1, Math.max(0, Math.log(distance / COVERS) / Math.log(FADES / COVERS)));
    const ready = this.gathered && (this.complete || this.atOnce);
    this.presence.value = ready ? 1 - t * t * (3 - 2 * t) : 0;
    this.lookAtCompanion(site, seconds);
    this.lookAtBall(site, seconds);
    this.enrich(site, distance);
    if (this.presence.value >= 1) return 'cover';
    return this.presence.value > 0 || this.waiting.length ? 'show' : 'rest';
  }

  /** Takes the stars of the home around the hole, once its cells are full, and again if they were refilled. */
  private gather({ stars, realStars }: Space, visited: Moment['visited']): void {
    const { key, home, hole } = this.site;
    // A star drawn exactly elsewhere must not be drawn here too.
    fadeTaken(this.home.data, this.taken, (index) => this.stars.changed(index));
    if (stars.of !== key || !stars.filled) {
      if (stars.of !== key) this.gathered = false;
      this.filled = 0;
      return;
    }
    // The real stars are in the Milky Way. Visited stars of the home are drawn exactly.
    const ours = key === milkyWayHome.key;
    const exact = visited.filter(({ kind, found: { id } }) => kind === 'star' && ((id.from === 'cells' && id.of) || milkyWayHome.key) === key);
    if (this.gathered && exact.some((one) => !this.exact.includes(one))) this.filled = SETTLED - 1;
    if (++this.filled !== SETTLED) return;
    const at = scale(displacement(home.position, hole.position), 1 / LIGHT_YEAR);
    const streams = ours && realStars ? [stars, realStars.blocks] : [stars];
    const { count, taken } = gatherStars(streams, at, exact, this.home.data);
    this.home.count = count;
    this.exact = exact;
    this.taken = taken;
    this.gathered = true;
    this.stars.refresh();
    fadeTaken(this.home.data, this.taken, () => {}); // all of it is being sent
  }

  /**
   * Draws one pass of one view of the sky from the hole, the first with what lies behind its volume. The galaxies are drawn
   * by their own layer, as if the camera looked there.
   */
  private drawPass(n: number): void {
    const { renderer, camera, atlas, face, passes } = this, i = Math.floor(n / passes), { forward, right, up } = FACES[i];
    const [x, y] = faceCorner(i);
    const softened = this.softened, lead = softened ? SOFT - 1 : 0, k = n % passes, m = k - lead;
    face.right.value.set(...right); face.up.value.set(...up); face.forward.value.set(...forward);
    face.corner.value.set(x, y);
    if (softened && k <= lead) {
      this.softTurn.value = k / SOFT;
      this.softOffset.value.set(...haltonOffset(k));
      renderer.setRenderTarget(this.soft);
      if (!k) this.empty.render(renderer);
      this.softGalaxy.render(renderer);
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
    atlas.viewport.set(x, y, FACE, FACE);
    atlas.scissor.set(x, y, FACE, FACE);
    atlas.scissorTest = true;
    renderer.setRenderTarget(atlas);
    if (m === 0) {
      this.fill.render(renderer);
      // A point's light is counted per pixel, and these pixels span more sky than the screen's.
      this.web.resize(this.most, this.density * (kept.pixelAngle / camera.pixelAngle.value));
      this.web.draw(atlas, (_, run) => run());
      this.web.resize(this.most, this.density);
      renderer.setRenderTarget(atlas);
      (softened ? this.softShow : this.galaxy).render(renderer);
    }
    if (this.site.trail) this.trail.render(renderer);
    if (this.site.wind) this.wind.render(renderer);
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
    this.drawNear(pass);
    pass('lensed stars', () => { this.stars.place(); this.stars.draw(); });
    pass('lens', () => { this.renderer.setRenderTarget(target); this.screen.render(this.renderer); });
  }
}
