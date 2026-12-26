import {
  DataTexture, FloatType, MeshBasicNodeMaterial, QuadMesh, RGBAFormat, Vector2, Vector3,
  Vector4, type Node, type RenderTarget, type WebGPURenderer,
} from 'three/webgpu';
import { sampler, screenCoordinate, texture, texture3D, uniform } from 'three/tsl';
import { tableSampler } from '../floatTables';
import { displacement } from '../../space/frames';
import { LIGHT_YEAR } from '../../space/units';
import { dot, length, scale, type Vec3 } from '../../space/vec3';
import { smooth } from '../../space/smooth';
import { HELIX_POINTS, jetPoints, turnLength, turnsAt } from '../../world/precession';
import { jetKnots, KNOTS, quasarJet, type Jet } from '../../world/quasar';
import { nebulae, winds } from '../../world/handcrafted';
import { runawayTrail } from '../../world/runaway';
import { ADDED_LIGHT } from '../addedLight';
import type { BlackHole, Nebulous, Place } from '../../world/types';
import { cameraRay, type Camera } from '../Camera';
import type { Lens } from '../blackhole/lightTable';
import { compileQuadFor } from '../compileQuad';
import { lensFor, lensUniforms, shadowOf, type FrontLens } from '../frontLens';
import type { Layer, Moment, Presence, RunPass, Visited } from '../Layer';
import type { Detail } from '../quality';
import { from } from '../view';
import { Volume, type volumePictures } from '../Volume';
import { nebulaShare } from '../nebula/share';
import { windShare } from '../wind/share';
import { traceHelix } from './helix.wgsl';
import { coreGlare, traceJet } from './jet.wgsl';

/** Pixels of its length between which the jet fades in. */
const SHOWS = [2, 10] as const;
/** Light-years from which the core's glare fades in, and by which it is at its full strength. */
const SEEN = [6e7, 3e6] as const;
/** Distances from the hole, in jet lengths, between which a jet takes on its strength from far off (Jet.shine). */
const FROM_FAR = [0.03, 8] as const;
/**
 * Point and halo of the glare that marks a corkscrew's source while its disc is too small to see, and the radii of the
 * disc in pixels between which the glare gives way to it.
 */
const SOURCE = { point: 5, halo: 0.12, gives: [3, 14] } as const;
/** Steps for each step that the disc of a black hole gets. */
const STEPS = 0.45;

/** A jet fades in from its galaxy's radius to this share of it less, if it is too faint to see from outside. */
const INWARD = 0.3;
/**
 * No jet of a visited galaxy is taken this near the trail of RBH-1, in light-years, as the two share their pictures
 * (Scene). The trail shows from 3e8 at the very most, a jet from far less.
 */
const CLEAR_OF_TRAIL = 4e8;

type Hole = Place & { readonly blackHole: BlackHole };
/** A hole with a jet, known by its galaxy's lasting key. galaxy, share: a visited one's, and how far its visit shows. */
export interface Source {
  readonly key: string;
  readonly place: Hole;
  readonly jet: Jet;
  readonly galaxy?: Place;
  readonly share: number;
  /** A quasar's core, which glares from afar as 3C 273's does. */
  readonly glares?: true;
}

/** The hole placed by hand and those of the visited galaxies that have a jet. */
export function jetsOf(fixed: Source, visited: readonly Visited[]): readonly Source[] {
  const jets = [fixed];
  for (const { place, hole, stars, share } of visited) {
    if (!hole?.jet || !stars || length(displacement(runawayTrail.position, hole.position)) < CLEAR_OF_TRAIL * LIGHT_YEAR) continue;
    jets.push({ key: stars.key, place: hole as Hole, jet: hole.jet, galaxy: place, share });
  }
  return jets;
}

/**
 * The jet of the nearest black hole that has one, as a volume, and the glare of the quasar's core. One layer serves them
 * all, since only one can be seen at a time. A jet that swings round (Jet.precession) is traced by a volume of its own.
 */
export class JetLayer implements Layer {
  private readonly volume: Volume;
  /** For the jets that draw corkscrews, if one was placed. */
  private readonly helix?: Volume;
  private readonly cone = uniform(new Vector3());
  /** A corkscrew's points, worked out once a frame for all rays (jetPoints). */
  private readonly points = new DataTexture(new Float32Array(HELIX_POINTS * 4), HELIX_POINTS, 1, RGBAFormat, FloatType);
  /** The companion that hides what lies behind it: see traceHelix. */
  private readonly star = uniform(new Vector4());
  private readonly screen: QuadMesh;
  private readonly toward = uniform(new Vector3(0, 0, -1));
  private readonly widths = uniform(new Vector2(1, 1));
  private readonly strength = uniform(new Vector2());
  private readonly shadow = uniform(0);
  private readonly lens = lensUniforms();
  /** The shadow of a hole in front of the jet, along its axes, and the cosine of its radius. */
  private readonly shade = uniform(new Vector4(0, 0, 0, 2));
  /** The lenses that may stand in front, the first one first (frontLens.ts). */
  ahead: () => readonly (FrontLens | undefined)[] = () => [];
  private jetShows = false;
  /** How far the jet shows, 0..1. */
  private jetShare = 0;
  private glares = false;
  private readonly quasar: Source;
  private source: Source;
  private readonly knots = new DataTexture(new Float32Array(KNOTS * 4), KNOTS, 1, RGBAFormat, FloatType);
  private readonly shape = uniform(new Vector4());
  private readonly speed = uniform(0);
  private readonly disc = uniform(0);
  private readonly unit = uniform(1);
  private readonly jetTint = uniform(new Vector3(1, 1, 1));
  private readonly fade = uniform(0);
  private readonly hush = uniform(0);
  private readonly back = uniform(1);
  private readonly soft = uniform(0);

  constructor(
    private readonly renderer: WebGPURenderer, private readonly camera: Camera,
    quasar: Hole, jet: Jet, { table, noise: noiseData }: Lens, pictures: ReturnType<typeof volumePictures>,
    /** Other holes placed by hand that have a jet. */
    private readonly placed: readonly Source[] = [],
  ) {
    this.source = this.quasar = { key: 'g:3c273', place: quasar, jet, share: 1 };
    this.take(this.source);
    const noise = texture3D(noiseData);
    this.volume = new Volume(renderer, camera, 'jet', ({ eye, ray, jitter, steps, hidden }) => traceJet({
      knots: texture(this.knots), noise, noiseSampler: sampler(noise), eye, ray, pixel: camera.pixelAngle, jitter, maxSteps: steps.mul(STEPS), hidden,
      shape: this.shape, speed: this.speed, disc: this.disc, unit: this.unit, tint: this.jetTint, fade: this.fade, hush: this.hush, back: this.back, shade: this.shade, soft: this.soft,
    }) as unknown as Node<'vec4'>, pictures, true);
    if (placed.some((source) => source.jet.precession)) {
      this.helix = new Volume(renderer, camera, 'jet', ({ eye, ray, hidden }) => traceHelix({
        points: texture(this.points), eye, ray, pixel: camera.pixelAngle, hidden, shape: this.shape, helix: this.cone, disc: this.disc,
        star: this.star, speed: this.speed,
      }) as unknown as Node<'vec4'>, pictures, true);
    }
    const material = new MeshBasicNodeMaterial({ ...ADDED_LIGHT });
    const ray = cameraRay({ screen: screenCoordinate.xy.div(camera.size), ...camera.now, scale: camera.scale });
    const lut = texture(table);
    material.outputNode = coreGlare({
      lut, lutSampler: tableSampler(lut), ray, toward: this.toward, right: camera.now.right, up: camera.now.up, widths: this.widths,
      strength: this.strength, hole: this.shadow, eye: this.lens.eye, front: this.lens.front,
      near: this.lens.near, far: this.lens.far, pixelAngle: camera.pixelAngle,
    }) as unknown as Node<'vec4'>;
    this.screen = new QuadMesh(material);
  }

  /** The key of the galaxy whose jet it shows, or showed last. */
  get shown(): string { return this.source.key; }

  /** Sets all that the volume is traced with from one hole and its jet. */
  private take({ place, jet }: Source): void {
    const radius = place.radius / LIGHT_YEAR;
    this.knots.image.data!.set(jet.knots ?? jetKnots(jet.seed));
    this.knots.needsUpdate = true;
    this.shape.value.set(jet.length, jet.opening, 1.1 * radius, jet.strength);
    this.speed.value = jet.speed;
    this.disc.value = place.blackHole.discOuter * 0.75 * radius;
    this.unit.value = jet.length / quasarJet.length;
    this.jetTint.value.set(...(jet.tint ?? [1, 1, 1]));
    this.fade.value = jet.fade ?? 0;
    this.hush.value = jet.hush ?? 0;
    this.back.value = jet.back ?? 1;
    this.soft.value = jet.soft ? 1 : 0;
  }

  private get volumes(): Volume[] { return this.helix ? [this.volume, this.helix] : [this.volume]; }

  prepare(target: RenderTarget): Promise<unknown> {
    const volumes = this.volumes.map((volume) => volume.prepare(target));
    const glare = compileQuadFor(this.renderer, target, this.screen);
    return Promise.all([...volumes, glare]);
  }

  resize(most: number): void { for (const volume of this.volumes) volume.resize(most); }
  setDetail(detail: Detail): void { for (const volume of this.volumes) volume.setDetail(detail); }
  readonly resetWhenCovered = true;
  reset(): void { for (const volume of this.volumes) volume.reset(); }

  /** The volume that traces the jet taken. */
  private get traced(): Volume { return this.source.jet.precession ? this.helix! : this.volume; }

  update({ pose, places, visited, clock }: Moment): Presence {
    const fromHole = ({ place }: Source) => scale(from(place, pose.position), place.radius / LIGHT_YEAR);
    let nearest = this.quasar, way = fromHole(nearest), apart = length(way);
    const { pixelAngle } = this.camera;
    // A placed jet too small to show must not take the layer from a farther one that would.
    const placed = this.placed.filter((one) => one.jet.length / length(fromHole(one)) / pixelAngle.value > SHOWS[0]);
    for (const other of [...placed, ...jetsOf(this.quasar, visited).slice(1)]) {
      const its = fromHole(other), far = length(its);
      if (far < apart) { nearest = other; way = its; apart = far; }
    }
    // By the key: a galaxy forgotten and visited again has new places, but the same jet.
    if (nearest.key !== this.source.key) {
      this.take(nearest);
      this.reset();
    }
    this.source = nearest;
    const { jet, galaxy, share } = nearest;
    const inside = jet.inside && galaxy ? smooth(0, 1, (1 - length(from(galaxy, pose.position))) / INWARD) : 1;
    // A pulsar's cloud and a nebula use the same pictures, so no jet shows beside one. The web round NGC 1275 is 40 kpc
    // across and counts as a nebula: it hides jets within about 20 Mpc of it.
    const clouded = winds.some((place) => windShare(place, pose.position, pixelAngle.value) > 0)
      || nebulae.some((place) => nebulaShare(place, pose.position, pixelAngle.value) > 0)
      || places?.some((place) => place.nebula && place.origin === 'imagined' && nebulaShare(place as Nebulous, pose.position, pixelAngle.value) > 0);
    const presence = clouded ? 0 : smooth(...SHOWS, jet.length / apart / pixelAngle.value) * share * inside;
    this.jetShows = presence > 0;
    this.jetShare = presence;
    if (this.jetShows) {
      const [x, y, z] = jet.axes;
      // By the distance in jet lengths, evenly in its logarithm, so that nothing jumps on the way in.
      const away = smooth(0, 1, Math.log(apart / jet.length / FROM_FAR[0]) / Math.log(FROM_FAR[1] / FROM_FAR[0]));
      this.shape.value.w = jet.strength * (1 + ((jet.shine ?? 1) - 1) * away);
      const { precession } = jet;
      if (precession) this.swing(nearest, precession, clock);
      // As the cylinder traceJet keeps to. A corkscrew has none so simple.
      const size = this.shape.value.x, wide = this.shape.value.y * size * 9 + this.shape.value.z * 8;
      this.volume.within([{ at: [0, 0, 0], radius: Math.hypot(1.15 * size, wide) }]);
      this.traced.look(pose, jet.axes, [dot(way, x), dot(way, y), dot(way, z)] as Vec3, presence);
      const lens = lensFor(nearest.place, ...this.ahead());
      if (lens) {
        const { toward, cosine } = shadowOf(lens);
        this.shade.value.set(dot(toward, x), dot(toward, y), dot(toward, z), cosine);
      } else this.shade.value.set(0, 0, 0, 2);
    }
    // They share their pictures: one that does not show forgets every frame (volumePictures).
    for (const volume of this.volumes) if (!this.jetShows || volume !== this.traced) volume.reset();
    this.lookForGlare(pose);
    return this.jetShows || this.glares ? 'show' : 'rest';
  }

  /** Sets where a corkscrew and the star beside it are now. */
  private swing({ place, jet }: Source, precession: NonNullable<Jet['precession']>, clock: number): void {
    const turns = turnsAt(precession, clock);
    this.cone.value.set(precession.angle, turns, turnLength(precession, jet.speed));
    jetPoints(precession, jet.speed, turns, jet.length, this.points.image.data as Float32Array);
    this.points.needsUpdate = true;
    const { companion } = place;
    if (!companion) return void this.star.value.set(0, 0, 0, 0);
    const to = scale(displacement(place.position, companion.position), 1 / LIGHT_YEAR), [x, y, z] = jet.axes;
    this.star.value.set(dot(to, x), dot(to, y), dot(to, z), companion.radius / LIGHT_YEAR);
  }

  /**
   * The compact object of a corkscrew, which both jets leave: without a point there, they would meet at nothing seen.
   * Whether it shows: not once its disc can be seen, nor behind the star beside it.
   */
  private lookForSource(pose: Moment['pose']): boolean {
    const { place } = this.source, { companion } = place, pixel = this.camera.pixelAngle.value;
    const way = scale(from(place, pose.position), place.radius / LIGHT_YEAR), apart = length(way);
    const toward = scale(way, -1 / apart);
    const disc = (place.blackHole.discOuter * place.radius) / LIGHT_YEAR / apart / pixel;
    const [first, last] = SOURCE.gives;
    // With its jet, so that it never comes or goes at once.
    let seen = this.jetShare * (1 - smooth(0, 1, Math.log(disc / first) / Math.log(last / first)));
    if (companion) {
      const star = scale(displacement(pose.position, companion.position), 1 / LIGHT_YEAR), along = dot(star, toward);
      const miss = Math.hypot(...star.map((v, i) => v - along * toward[i])) / (companion.radius / LIGHT_YEAR);
      if (along > 0 && along < apart) seen *= smooth(0.97, 1.03, miss);
    }
    this.glares = seen > 0;
    if (!this.glares) return false;
    this.toward.value.set(...toward);
    this.widths.value.set(2.6 * pixel, 22 * pixel);
    this.strength.value.set(SOURCE.point * seen, SOURCE.halo * seen);
    this.shadow.value = 0;
    this.lens.set(lensFor(place, ...this.ahead()), toward, this.widths.value.x);
    return true;
  }

  /** The quasars' alone, the nearer of them: the other holes with jets are far fainter, and glare in BlackHoleLayer. */
  private lookForGlare(pose: Moment['pose']): void {
    if (this.jetShows && this.source.jet.precession && this.lookForSource(pose)) return;
    const fromCore = ({ place }: Source) => scale(from(place, pose.position), place.radius / LIGHT_YEAR);
    const core = this.placed.filter((one) => one.glares)
      .reduce((best, one) => (length(fromCore(one)) < length(fromCore(best)) ? one : best), this.quasar);
    const { place } = core, { pixelAngle } = this.camera;
    const way = fromCore(core), apart = length(way);
    // The core outshines its galaxy from far off. Once the disc is large enough to see, only a soft halo is left.
    const near = smooth(0, 1, Math.log(SEEN[0] / apart) / Math.log(SEEN[0] / SEEN[1]));
    this.glares = near > 0;
    if (this.glares) {
      const radius = place.radius / LIGHT_YEAR / apart;
      const disc = place.blackHole.discOuter * radius, pixel = pixelAngle.value;
      const resolved = smooth(0, 1, Math.log(disc / pixel / 2) / Math.log(40));
      // Wider as it nears, so that arriving is blinding before the eye adapts.
      const closer = smooth(0, 1, Math.log(1e6 / apart) / Math.log(1e6));
      const toward = scale(way, -1 / apart);
      this.toward.value.set(...toward);
      this.widths.value.set((2.6 + 1.2 * closer) * pixel, Math.max((22 + 6 * closer) * pixel, 0.8 * disc));
      // Seen from among its own galaxy's stars, the eye is used to it, and the galaxy shows round it.
      const among = smooth(0, 1, Math.log(4e5 / apart) / Math.log(8));
      this.strength.value.set((60 - 35 * among) * near * (1 - resolved), near * (1.1 - 0.75 * among) * (1 - 0.9 * resolved));
      this.shadow.value = resolved > 0 ? 2.6 * radius : 0;
      this.lens.set(lensFor(place, ...this.ahead()), toward, this.widths.value.x);
    }
  }

  /**
   * A corkscrew is drawn after the bodies, or the star beside it would be painted over it even from behind; its shader
   * hides what the star covers. This is that second place among the layers, to stand after them.
   */
  readonly overBodies: Layer = {
    resize: () => {},
    prepare: () => Promise.resolve(),
    update: () => (this.source.jet.precession && (this.jetShows || this.glares) ? 'show' : 'rest'),
    draw: (target, pass) => this.paint(target, pass),
  };

  draw(target: RenderTarget, pass: RunPass): void {
    if (!this.source.jet.precession) this.paint(target, pass);
  }

  private paint(target: RenderTarget, pass: RunPass): void {
    if (this.jetShows) this.traced.draw(target, pass);
    if (this.glares) pass('glare', () => { this.renderer.setRenderTarget(target); this.screen.render(this.renderer); });
  }
}
