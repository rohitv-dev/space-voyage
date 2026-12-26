import {
  CustomBlending, MeshBasicNodeMaterial, OneFactor, OneMinusSrcAlphaFactor, QuadMesh, RenderTarget, Vector3, Vector4, type Node, type WebGPURenderer,
} from 'three/webgpu';
import { sampler, screenCoordinate, texture, texture3D, textureLoad, uniform, uvec2 } from 'three/tsl';
import { tableSampler } from '../floatTables';
import { ballRim } from '../../physics/ball';
import { displacement } from '../../space/frames';
import { LIGHT_YEAR } from '../../space/units';
import { scale } from '../../space/vec3';
import { smooth } from '../../space/smooth';
import { magneticPole, turnedBy } from '../../world/neutronStars';
import { LEAST_EXPOSURE } from '../post/Finish';
import { handcrafted } from '../../world/handcrafted';
import { UP, type Place } from '../../world/types';
import { axesAbout } from '../../world/directions';
import { axesOf, milkyWayHome } from '../../world/home';
import type { Space } from '../../world/space';
import { cameraRay, Eye, type Camera } from '../Camera';
import { compileQuad } from '../compileQuad';
import type { Lens } from '../blackhole/lightTable';
import type { FrontLens } from '../frontLens';
import type { WebLayer } from '../cells/WebLayer';
import { DRIFT, natureOf } from '../bodies/BodiesLayer';
import { BALL_EDGE, BALL_LIGHT, resolvedShare } from '../bodies/visible';
import type { Layer, Moment, Presence, RunPass, Visited } from '../Layer';
import { StarField, type HomeStars } from '../sky/StarField';
import { SiteSky } from './SiteSky';
import type { TrailLayer } from '../trail/TrailLayer';
import type { WindLayer } from '../wind/WindLayer';
import { lensPicture } from './bare.wgsl';
import { fadeTaken, gatherStars, type Taken } from './gather';
import { COVERS, FADES, nearestSite, rbh1Site, sitesOf, type Site } from './site';

/** The pictures it needs are made from this many horizon radii on, ahead of time. */
const PREPARES = 1000000;
/** Frames the cells must have been full before their stars are gathered, as new ones only then show. */
const SETTLED = 2;
/** How far the eye stays open by a neutron star: the least exposure with a cloud round it and without. */
const OPEN = { bare: 0.9, cloud: 0.6 } as const;
/** How much more light the stars round a rich site give, in full within so many horizon radii. */
const RICH = { gain: 10, full: 300 } as const;

/**
 * A black hole with no disc of its own here, or a neutron star, which bends the sky and the stars around it. Nothing
 * near it has parallax but the stars, so the smooth sky is drawn once from the hole into six views (SiteSky.ts), and each
 * pixel looks up where its bent ray comes from. It shows one hole at a time, the nearest site (site.ts).
 */
export class BareHoleLayer implements Layer {
  private readonly eye = new Eye();
  private readonly stars: StarField;
  private readonly home: HomeStars;
  private readonly presence = uniform(0);
  /** A neutron star in the middle: see lensPicture. */
  private readonly ball = uniform(0);
  private readonly resolved = uniform(0);
  /** A neutron star's axis and how far it has turned, and the pole of its hot spots: see lensPicture. */
  private readonly spin = uniform(new Vector4(0, 1, 0, 0));
  private readonly spot = uniform(new Vector4());
  private readonly magnetar = uniform(0);
  private readonly companionFace = uniform(0);
  private readonly companionDrawn = uniform(new Vector4());
  /** The least exposure the eye may close to in this view (Finish), so that the stars round a neutron star stay. */
  steadies = LEAST_EXPOSURE;
  /** The star beside a small hole or a fed neutron star: its place from the hole and radius, in horizon radii, or no radius for none. */
  private readonly companion = uniform(new Vector4());
  private readonly companionColour = uniform(new Vector3());
  /** As BodiesLayer has its surface: seed and drift, then its axes. */
  private readonly companionSeed = uniform(new Vector4());
  private readonly companionAxes = [uniform(new Vector3()), uniform(new Vector3()), uniform(new Vector3())] as const;
  private drawnCompanion?: Place;
  /** Its hole or star, while its bent sky shows, as of the last update. */
  front?: FrontLens;
  private readonly lensQuad: QuadMesh;
  private readonly sky: SiteSky;
  private gathered = false;
  private filled = 0;
  /** The stars drawn exactly elsewhere when the stars were gathered, and where those are among them. */
  private exact: readonly Visited[] = [];
  private taken: readonly Taken[] = [];
  private density = 1;

  constructor(
    private readonly renderer: WebGPURenderer, private readonly camera: Camera, lens: Lens, space: Space,
    web: WebLayer, trail: TrailLayer, wind: WindLayer,
  ) {
    const real = space.realStars?.blocks;
    // Room for the stars of one cluster too, the one with most.
    const clusters = handcrafted.places().flatMap(({ cluster }) => (cluster ? cluster.stars().count * cluster.stars().capacity : []));
    const capacity = space.stars.count * space.stars.capacity + (real ? real.count * real.capacity : 0) + Math.max(0, ...clusters);
    this.home = { data: new Float32Array(capacity * 8), capacity, count: 0 };
    this.stars = new StarField(renderer, camera, this.eye, lens, this.home);
    this.sky = new SiteSky(renderer, camera, lens, web, trail, wind);
    // One is always set, so that prepare can draw it.
    this.take(rbh1Site);
    this.sky.look(rbh1Site, []);

    const material = new MeshBasicNodeMaterial({
      transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, depthTest: false, depthWrite: false,
    });
    const { sky } = this, { mean, nearPicture: near, picture } = sky, { core } = sky.nucleus;
    const lut = texture(lens.table), at = screenCoordinate.xy;
    const { now: { right, up, forward }, scale: view, size, pixelAngle } = camera;
    material.outputNode = lensPicture({
      lut, lutSampler: tableSampler(lut), atlas: picture, atlasSampler: sampler(picture), mean: textureLoad(mean, uvec2(0, 0)),
      stars: textureLoad(this.stars.image, at.toIVec2()), eye: this.eye.now,
      direction: cameraRay({ screen: at.div(size), right, up, forward, scale: view }), pixelAngle, presence: this.presence,
      nucleus: near, nucleusSampler: sampler(near), core, x: sky.axes[0], y: sky.axes[1], z: sky.axes[2],
      ball: this.ball, glow: uniform(new Vector3(...BALL_LIGHT)), resolved: this.resolved,
      rimLight: uniform(new Vector3(...BALL_EDGE)), spin: this.spin, spot: this.spot, magnetar: this.magnetar, companionFace: this.companionFace,
      companionDrawn: this.companionDrawn,
      noise: texture3D(lens.noise), noiseSampler: sampler(texture3D(lens.noise)), companion: this.companion,
      companionColour: this.companionColour, companionSeed: this.companionSeed, companionX: this.companionAxes[0],
      companionY: this.companionAxes[1], companionZ: this.companionAxes[2],
    }) as unknown as Node<'vec4'>;
    this.lensQuad = new QuadMesh(material);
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
    const { shine = 0, heated = 0, stretch = 0, tip = 0 } = body!.dwarf ?? {};
    this.companionDrawn.value.set(shine, heated, stretch, tip);
    this.companionSeed.value.set(...seed, (seconds / DRIFT) % 1);
    axesAbout(axis).forEach((one, i) => this.companionAxes[i].value.set(...one));
  }

  /** A neutron star's turning, and the eye held open by it. */
  private lookAtBall({ hole, wind }: Site, seconds: number): void {
    const star = hole.neutronStar;
    if (!star) return;
    this.spin.value.set(...star.axis, turnedBy(star, seconds));
    // Only the star whose spots are known to be many has them shown, about its magnetic poles.
    this.spot.value.set(...magneticPole(star), star.kind === 'fast' ? 0.75 : 0);
    this.magnetar.value = star.kind === 'magnetar' ? 1 : 0;
    // By a cloud, which is bright itself, the eye may close further, and by the star that feeds one, or it washes out.
    this.steadies = hole.fed ? LEAST_EXPOSURE : LEAST_EXPOSURE + ((wind ? OPEN.cloud : OPEN.bare) - LEAST_EXPOSURE) * this.presence.value;
  }

  /** Lifts the stars round a ball or a dark hole as the camera nears, all by the same, to show a rich sky. */
  private enrich({ rich }: Site, distance: number): void {
    const near = rich ? 1 - smooth(Math.log(RICH.full), Math.log(COVERS), Math.log(distance)) : 0;
    this.stars.gain.value = RICH.gain ** near;
  }

  /** Forgets the hole shown, and starts on another. */
  private take(site: Site): void {
    this.sky.take(site);
    this.gathered = false;
    this.filled = 0;
    this.taken = [];
    this.stars.unit.value = site.horizon / LIGHT_YEAR;
  }

  resize(most: number, density: number): void {
    this.density = density;
    this.stars.resize(density);
    this.sky.resize(most, density);
  }

  prepare(target: RenderTarget): Promise<unknown> {
    const { renderer } = this;
    const built = [this.stars.prepare(), ...this.sky.prepare()];
    renderer.setRenderTarget(target);
    built.push(compileQuad(renderer, this.lensQuad));
    renderer.setRenderTarget(null);
    return Promise.all(built);
  }

  /** Once all layers are prepared. */
  warm(target: RenderTarget): void {
    const { renderer } = this;
    this.eye.update([0, 0, 30], true);
    this.stars.place();
    // Drawn once for real too, a pixel each, so that the first flight here finds everything in place.
    renderer.autoClear = false;
    this.sky.warm();
    this.stars.draw();
    renderer.setRenderTarget(target);
    this.lensQuad.render(renderer);
    renderer.setRenderTarget(null);
    renderer.autoClear = true;
  }

  update({ pose, space, places, visited, seconds, step, snap }: Moment): Presence {
    const nearest = nearestSite(sitesOf(visited, places), pose.position, PREPARES);
    this.drawnCompanion = undefined;
    this.front = undefined;
    this.steadies = LEAST_EXPOSURE;
    // A resize redraws at once only a sky in view. Out of range it waits, and is then drawn a pass a frame.
    if (!nearest || nearest.distance > FADES) this.sky.resized = false;
    if (!nearest) return 'rest';
    const { site, eye, distance } = nearest;
    // By the key and name: a galaxy forgotten and visited again has new places, but the same hole.
    const { sky } = this;
    if (site.key !== sky.site.key || site.hole.name !== sky.site.hole.name) this.take(site);
    sky.site = site;
    sky.look(site, visited);
    this.eye.update(eye, true);
    // Along the galaxy's axes, as GalaxyLayer has it, so that its grain stays put.
    const { x, y, z } = axesOf(site.galaxy);
    sky.nucleus.set(site, pose.position, [x, y, z]);
    this.ball.value = site.ball;
    // In window pixels, as BodiesLayer has its point.
    this.resolved.value = site.ball
      ? resolvedShare(ballRim(site.ball, distance) / this.camera.pixelAngle.value / Math.min(2, this.density)) : 0;
    sky.atOnce = !!snap || step < 0 || sky.resized;
    this.gather(space, visited);
    // Galaxies that came or went since are in the sky no longer as drawn.
    if (!space.galaxies.filled) sky.redraw();
    const t = Math.min(1, Math.max(0, Math.log(distance / COVERS) / Math.log(FADES / COVERS)));
    const ready = this.gathered && (sky.complete || sky.atOnce);
    this.presence.value = ready ? 1 - t * t * (3 - 2 * t) : 0;
    if (this.presence.value > 0) {
      const { hole, horizon, ball } = site;
      this.front = { hole, horizon, eye, presence: this.presence.value, ball, resolved: this.resolved.value };
    }
    this.lookAtCompanion(site, seconds);
    this.lookAtBall(site, seconds);
    this.enrich(site, distance);
    if (this.presence.value >= 1) return 'cover';
    return this.presence.value > 0 || sky.waiting ? 'show' : 'rest';
  }

  /** Takes the stars of the home around the hole, once its cells are full, and again if they were refilled. */
  private gather({ stars, realStars }: Space, visited: Moment['visited']): void {
    const { key, home, hole, cluster } = this.sky.site;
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
    // A cluster's blocks have been placed by ClusterLayer, which is updated first.
    const streams = [stars, ...(ours && realStars ? [realStars.blocks] : []), ...(cluster ? [cluster.stars()] : [])];
    const { count, taken } = gatherStars(streams, at, exact, this.home.data);
    this.home.count = count;
    this.exact = exact;
    this.taken = taken;
    this.gathered = true;
    this.stars.refresh();
    fadeTaken(this.home.data, this.taken, () => {}); // all of it is being sent
  }

  draw(target: RenderTarget, pass: RunPass): void {
    this.sky.draw(pass);
    if (!this.presence.value) return;
    this.sky.drawNear(pass);
    pass('lensed stars', () => { this.stars.place(); this.stars.draw(); });
    pass('lens', () => { this.renderer.setRenderTarget(target); this.lensQuad.render(this.renderer); });
  }
}
