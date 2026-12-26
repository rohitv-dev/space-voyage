import {
  CustomBlending, MeshBasicNodeMaterial, OneFactor, QuadMesh, Vector2, Vector3, ZeroFactor, type Node, type RenderTarget,
  type WebGPURenderer,
} from 'three/webgpu';
import { screenCoordinate, texture, uniform, vec4 } from 'three/tsl';
import { tableSampler } from '../floatTables';
import { horizonRadiusMetres } from '../../physics/orbits';
import { displacement } from '../../space/frames';
import { LIGHT_YEAR } from '../../space/units';
import { inHorizons } from '../../world/neutronStars';
import { dot, length, scale, type Vec3 } from '../../space/vec3';
import { smooth } from '../../space/smooth';
import { axesAlong } from '../../world/holes';
import { discAcross } from '../../world/precession';
import type { Stars } from '../../world/stars';
import type { BlackHole, Place } from '../../world/types';
import { cameraRay, directions, Eye, turnDirections, type Camera } from '../Camera';
import { compileQuad } from '../compileQuad';
import { lensFor, lensUniforms, type FrontLens } from '../frontLens';
import { coreGlare } from '../jet/jet.wgsl';
import type { Layer, Moment, Presence, RunPass, Visited } from '../Layer';
import type { Detail } from '../quality';
import { StarField } from '../sky/StarField';
import { from } from '../view';
import { COVERS, FADES } from '../bare/site';
import { BlackHolePass } from './BlackHolePass';
import type { Lens } from './lightTable';

/** Distances from the hole, in light-years, between which its own sky gives way to the rest of the galaxy. */
const FADE = [3, 60] as const;

type Hole = Place & { readonly blackHole: BlackHole };
/**
 * A hole with a disc, known by its galaxy's lasting key (Home.key), and its own axes if its disc does not lie in the
 * world's xz plane. galaxy: a visited one's, in which it glares.
 */
export interface Disc {
  readonly key: string;
  readonly place: Hole;
  readonly axes?: readonly [Vec3, Vec3, Vec3];
  /** Or axes that go round with the clock. */
  readonly turning?: (clock: number, seconds: number) => readonly [Vec3, Vec3, Vec3];
  /** A neutron star's radius in horizon radii, which hides what is behind it. */
  readonly ball?: number;
  readonly galaxy?: Place;
  /** A small hole's: BareHoleLayer draws the bent sky and stars round it, and this the disc alone, over them. */
  readonly over?: true;
  /** One inside a cloud (Place.shrouded): drawn alone too, with its shadow. */
  readonly shrouded?: true;
}

/**
 * The discs of the holes placed by hand, but the first, which the layer is made with: each of them that is not bare.
 * A disc's axes are along its hole's axis, and one with a companion is drawn over the sky of BareHoleLayer. So is that of
 * a neutron star that is fed, round its ball.
 */
export function placedDiscs(places: readonly Place[], first: Place): Disc[] {
  const holes: Disc[] = places
    .filter((place): place is Hole => place !== first && !!place.blackHole && !place.blackHole.bare)
    .map((place) => {
      const { jet } = place, precession = jet?.precession;
      return {
        key: place.name, place, axes: place.axis && axesAlong(place.axis), over: (place.companion || place.shrouded) && true, shrouded: place.shrouded,
        // A disc across a jet that swings goes round with it.
        turning: precession && ((clock: number) => discAcross(jet.axes, precession, jet.speed, clock)),
      };
    });
  // A neutron star's place is measured in its own radius, and a disc in the horizon radii of its mass.
  const fed = places.flatMap((place): Disc[] => {
    const { fed, neutronStar: star } = place;
    if (!fed || !star) return [];
    return [{
      key: place.name, place: { ...place, radius: horizonRadiusMetres(star.solarMasses), blackHole: fed.disc }, over: true,
      ball: inHorizons(star), turning: (_clock, seconds) => fed.axes(seconds),
    }];
  });
  return [...holes, ...fed];
}

/** Point and halo of the glare of a visited galaxy's hole that feeds the most. 3C 273's are 25 and 0.35 there. */
const GLARE = { point: 8, halo: 0.15 };
/** The glare fades in from the galaxy's radius to this share of it less, so that from outside nothing changes. */
const INWARD = 0.3;

/** The holes placed by hand, those of the visited galaxies that have a disc, and a lit lone one among the places. */
export function discsOf(fixed: readonly Disc[], visited: readonly Visited[], places: readonly Place[] = []): readonly Disc[] {
  const discs = [...fixed];
  // As beside a star, its disc alone goes over the sky that BareHoleLayer bends.
  for (const place of places) {
    if (!place.unseen || !place.blackHole || place.blackHole.bare) continue;
    discs.push({ key: place.name, place: place as Hole, axes: axesAlong(place.axis!), over: true });
  }
  for (const { place, hole, stars } of visited) {
    if (!hole?.blackHole || hole.blackHole.bare) continue;
    // Beside a star: a disc alone, over its sky, as Cygnus X-1's.
    if (hole.companion) discs.push({ key: hole.name, place: hole as Hole, axes: axesAlong(hole.axis!), over: true });
    if (!stars) continue;
    discs.push({ key: stars.key, place: hole as Hole, axes: axesAlong(hole.axis!), galaxy: place });
  }
  return discs;
}

/**
 * A black hole and the crowd of stars around it, whose light it bends. Near it, nothing else needs drawing. One layer
 * serves every hole with a disc, since only one can be near at a time, and one imagined crowd serves them all. From
 * further off, inside its galaxy, a visited one's hole glares as a point. A small hole's disc is drawn alone (Disc.over).
 */
export class BlackHoleLayer implements Layer {
  readonly pass: BlackHolePass;
  private readonly eye = new Eye();
  private readonly view = { now: directions(), before: directions() };
  private readonly stars: StarField;
  // The crowd has its own camera, turned at the other holes so that their sky is not the first one's over again.
  private readonly starEye = new Eye();
  private readonly starView = directions();
  private readonly fixed: readonly Disc[];
  private hole: Disc;
  private readonly glare: QuadMesh;
  private readonly toward = uniform(new Vector3(0, 0, -1));
  private readonly widths = uniform(new Vector2(1, 1));
  private readonly strength = uniform(new Vector2());
  private readonly tint = uniform(new Vector3(1, 1, 1));
  private near = false;
  /** A small hole's disc with its star beyond it: drawn after the bodies, or the star would be painted over it. */
  private inFrontOfStar = false;
  private glares = false;
  private readonly inFront = lensUniforms();
  /** Its own hole, while it bends the sky itself, as of the last update. */
  front?: FrontLens;
  /** The lenses that may stand in front of its glare (frontLens.ts). */
  ahead: () => readonly (FrontLens | undefined)[] = () => [];

  constructor(
    private readonly renderer: WebGPURenderer, private readonly camera: Camera, lens: Lens, stars: Stars, place: Hole,
    others: readonly Disc[] = [],
  ) {
    this.hole = { key: '', place };
    this.fixed = [this.hole, ...others];
    const starCamera = { now: this.starView, scale: camera.scale, size: camera.size } as Camera;
    this.stars = new StarField(renderer, starCamera, this.starEye, lens, stars);
    this.pass = new BlackHolePass(renderer, camera, this.eye, this.view, lens, this.stars.image);
    this.stars.unit.value = horizonRadiusMetres(place.blackHole.solarMasses) / LIGHT_YEAR;

    const material = new MeshBasicNodeMaterial({
      transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
      depthTest: false, depthWrite: false,
    });
    const { right, up } = camera.now;
    const ray = cameraRay({ screen: screenCoordinate.xy.div(camera.size), ...camera.now, scale: camera.scale });
    const lut = texture(lens.table);
    const light = coreGlare({
      lut, lutSampler: tableSampler(lut), ray, toward: this.toward, right, up, widths: this.widths, strength: this.strength,
      hole: uniform(0), eye: this.inFront.eye, front: this.inFront.front,
      near: this.inFront.near, far: this.inFront.far, pixelAngle: camera.pixelAngle,
    }) as unknown as Node<'vec4'>;
    material.outputNode = light.mul(vec4(this.tint, 1));
    this.glare = new QuadMesh(material);
  }

  /** The key of the galaxy whose hole it shows, or showed last. */
  get shown(): string { return this.hole.key; }

  resize(most: number, density: number): void {
    this.stars.resize(density);
    this.pass.resize(most);
  }

  prepare(target: RenderTarget): Promise<unknown> {
    const stars = this.stars.prepare();
    this.renderer.setRenderTarget(target);
    const rest = [this.pass.prepare(), compileQuad(this.renderer, this.glare)];
    this.renderer.setRenderTarget(null);
    return Promise.all([stars, ...rest]);
  }

  // Not when covered: only the jet, bodies and rings lie over it, and update resets it once it is far.
  reset(): void { this.pass.reset(); }

  setDetail({ share, steps }: Detail): void { this.pass.setDetail(share, steps); }

  update({ pose, seconds, visited, places, clock }: Moment): Presence {
    const discs = discsOf(this.fixed, visited, places);
    let near = discs[0], position: Vec3 = [0, 0, 0], lightYears = Infinity;
    for (const hole of discs) {
      const way = from(hole.place, pose.position), far = length(way) * (hole.place.radius / LIGHT_YEAR);
      // A small one out of range must not take the place of a galaxy's, which glares from further off.
      if (hole.over && length(way) > FADES) continue;
      if (far < lightYears) { near = hole; position = way; lightYears = far; }
    }
    // By the key: a galaxy forgotten and visited again has new places, but the same hole.
    if (near.key !== this.hole.key) {
      this.pass.reset();
      this.stars.unit.value = horizonRadiusMetres(near.place.blackHole.solarMasses) / LIGHT_YEAR;
    }
    this.hole = near;
    // A small hole goes by its horizon radii, as its sky does.
    const far = near.over ? length(position) : lightYears, [inner, outer] = near.over ? [COVERS, FADES] : FADE;
    const t = Math.max(0, Math.log(far / inner) / Math.log(outer / inner));
    const presence = far > outer ? 0 : 1 - t * t * (3 - 2 * t);
    this.lookForGlare(near, position, pose.position, 1 - presence);
    this.near = far <= outer;
    const { companion } = near.place;
    this.inFrontOfStar = this.near && !!near.over && !!companion
      && length(displacement(pose.position, companion.position)) > length(displacement(pose.position, near.place.position));
    const horizon = near.place.radius;
    this.front = !near.over && presence > 0 ? { hole: near.place, horizon, eye: position, presence, ball: 0, resolved: 0 } : undefined;
    this.pass.over.value = near.over ? (near.shrouded ? 2 : 1) : 0;
    this.pass.ball.value = near.ball ?? 0;
    if (!this.near) { this.pass.reset(); return this.glares ? 'show' : 'rest'; }
    const axes = near.turning?.(clock, seconds) ?? near.axes, turn = (v: Vec3): Vec3 => (axes ? [dot(v, axes[0]), dot(v, axes[1]), dot(v, axes[2])] : v);
    for (const when of ['now', 'before'] as const) {
      turnDirections(this.view[when], this.camera[when], turn);
    }
    this.eye.update(turn(position), this.pass.fresh);
    // A third of a turn about the corner of the axes, for any hole but the first.
    const elsewhere = (v: Vec3): Vec3 => (near.key === this.fixed[0].key ? v : [v[1], v[2], v[0]]);
    this.starEye.update(elsewhere(turn(position)), this.pass.fresh);
    turnDirections(this.starView, this.view.now, elsewhere);
    this.pass.update(near.place.blackHole, length(position), seconds);
    this.pass.presence.value = presence;
    return t > 0 || near.over ? 'show' : 'cover';
  }

  /** eye: from the hole, in its radii. share: what the disc's own picture leaves to the glare, 0..1. */
  private lookForGlare({ galaxy, place }: Disc, eye: Vec3, at: Moment['pose']['position'], share: number): void {
    const { galaxyLook } = place.blackHole;
    const inside = galaxy && galaxyLook ? smooth(0, 1, (1 - length(from(galaxy, at))) / INWARD) : 0;
    const strength = inside * share * (galaxyLook?.glare ?? 0);
    this.glares = strength > 0;
    if (!this.glares) return;
    const pixel = this.camera.pixelAngle.value, toward = scale(eye, -1 / length(eye));
    this.inFront.set(lensFor(place, ...this.ahead()), toward, 2.6 * pixel);
    this.toward.value.set(...toward);
    this.widths.value.set(2.6 * pixel, 22 * pixel);
    this.strength.value.set(GLARE.point * strength, GLARE.halo * strength);
    this.tint.value.set(...galaxyLook!.glareTint);
  }

  /** The second place among the layers, after the bodies, for a disc in front of its star. */
  readonly overBodies: Layer = {
    resize: () => {},
    prepare: () => Promise.resolve(),
    update: () => (this.inFrontOfStar ? 'show' : 'rest'),
    draw: (target, pass) => this.paint(target, pass),
  };

  draw(target: RenderTarget, pass: RunPass): void {
    if (!this.inFrontOfStar) this.paint(target, pass);
  }

  private paint(target: RenderTarget, pass: RunPass): void {
    const glare = () => { if (this.glares) pass('hole glare', () => { this.renderer.setRenderTarget(target); this.glare.render(this.renderer); }); };
    if (!this.near) return glare();
    if (!this.hole.over) pass('stars', () => { this.stars.place(); this.stars.draw(); });
    pass('disc', () => this.pass.trace());
    pass('past frames', () => this.pass.accumulate());
    pass('ring and sky', () => { this.renderer.setRenderTarget(target); this.pass.draw(); });
    glare();
  }
}
