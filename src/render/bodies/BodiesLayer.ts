import {
  CustomBlending, Mesh, MeshBasicNodeMaterial, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, PlaneGeometry, SrcAlphaFactor, Vector2, Vector3, Vector4,
  ZeroFactor, type Data3DTexture, type Node, type RenderTarget, type WebGPURenderer,
} from 'three/webgpu';
import { mix, positionGeometry, sampler, screenCoordinate, texture, texture3D, uniform, vec4, vec3 } from 'three/tsl';
import { cross, dot, normalize, scale, sub, type Vec3 } from '../../space/vec3';
import { turnAt, turnedAxes } from '../../world/clock';
import { axesAbout } from '../../world/directions';
import { seededRandom } from '../../world/random';
import { UP, type Body, type Place, type Storm, type Surface } from '../../world/types';
import { cameraRay, type Camera, directions, turnDirections } from '../Camera';
import { inShadow, type FrontLens } from '../frontLens';
import type { Layer, Moment, Presence, RunPass } from '../Layer';
import { ease, type Detail } from '../quality';
import { dwarf } from './dwarf.wgsl';
import { earth } from './earth.wgsl';
import { gas } from './gas.wgsl';
import { io } from './io.wgsl';
import { rock } from './rock.wgsl';
import { point, star } from './star.wgsl';
import { sunLight, sunVeil } from './sun.wgsl';
import { sunShares, SunValues } from './SunValues';
import { world } from './worlds.wgsl';
import { character, hidingDisc, visibleBodies, type Box, type HidingDisc, type Shown } from './visible';

/** Seconds for the detail of rocky ground to go from all to none, so that nothing appears or vanishes at once. */
const EASING = 1.5;
/** Seconds for a star's grains to drift through one repeat of the noise. */
export const DRIFT = 600;

/** What stays the same about a body: its own axes, and numbers from its seed. */
interface Nature { readonly axes: readonly [Vec3, Vec3, Vec3]; readonly seed: Vec3 }

export function natureOf({ axis: y = UP, body }: Place): Nature {
  const random = seededRandom(body!.seed);
  return { axes: axesAbout(y), seed: [random(), random(), random()] };
}

/** Draws stars, planets and moons as perfect balls, solved per pixel, and as soft points when far away. */
export class BodiesLayer implements Layer {
  // One set of values, filled in anew for each body.
  private readonly box = uniform(new Vector4());
  private readonly aim = directions();
  private readonly toward = uniform(new Vector3());
  private readonly sun = uniform(new Vector3());
  private readonly colour = uniform(new Vector3());
  private readonly seed = uniform(new Vector3());
  private readonly ball = uniform(new Vector4());
  private readonly rings = uniform(new Vector2());
  /** For gas planets alone: a great storm's longitude, latitude and half-widths, or all 0; its colour and how far it has turned. */
  private readonly storm = uniform(new Vector4());
  private readonly tint = uniform(new Vector4());
  private readonly spot = uniform(new Vector2());
  private readonly softness = uniform(1);
  /** For the rocky worlds of other stars alone: see Surface. */
  private readonly starlight = uniform(new Vector3());
  private readonly look = uniform(new Vector4());
  private readonly more = uniform(new Vector4());
  private readonly rough = uniform(0);
  /** Bumps and pairs, as in Detail: what is drawn now, and what it is easing towards. */
  private readonly ground = uniform(new Vector2(1, 1));
  private readonly goal = new Vector2(1, 1);
  private cut = true;

  private readonly discs: Record<Body['kind'], Mesh>;
  /** For white dwarfs, in place of discs.star. */
  private readonly dwarf: Mesh;
  private readonly stretch = uniform(0);
  private readonly tip = uniform(0);
  private readonly hot = uniform(new Vector4());
  private readonly point: Mesh;
  /** For a star with a look, in place of discs.star once it is large enough to show it. */
  private readonly detailed: Mesh;
  /** Drawn after it, into the frame's alpha alone: how much glow may show there. */
  private readonly veil: Mesh;
  private readonly values = new SunValues();
  private seconds = 0;
  private readonly natures = new WeakMap<Place, Nature>();
  /** Three.js wants one, though the shader places everything itself. */
  private readonly unused = new OrthographicCamera();
  private density = 1;
  private drift = 0;
  private clock = 0;
  private shown: Shown[] = [];
  /** The way to the Sun for a planet whose rings are lit their own way, in space. */
  relight: (place: Place) => Vec3 | undefined = () => undefined;
  /** The star that the bent sky beside a small black hole draws now, which is not drawn here too. */
  lensed: () => Place | undefined = () => undefined;
  /** The hole or neutron star in front, if one bends the view (frontLens.ts). */
  ahead: () => FrontLens | undefined = () => undefined;

  constructor(private readonly renderer: WebGPURenderer, private readonly camera: Camera, clouds: Data3DTexture) {
    const noise = texture3D(clouds), { aim, toward, sun, colour, seed, ball, rings } = this, { scale, size, pixelAngle } = camera;
    const geometry = new PlaneGeometry(2, 2);
    const mesh = (output: unknown) => {
      const material = new MeshBasicNodeMaterial({
        transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
        depthTest: false, depthWrite: false,
      });
      material.vertexNode = vec4(mix(this.box.xy, this.box.zw, positionGeometry.xy.mul(0.5).add(0.5)), 0, 1);
      material.outputNode = output as Node<'vec4'>;
      const made = new Mesh(geometry, material);
      made.frustumCulled = false;
      return made;
    };
    const disc = (look: typeof earth) => mesh(look({
      noise, s: sampler(noise), ray: cameraRay({ screen: screenCoordinate.xy.div(size), ...aim, scale }), forward: aim.forward,
      toward, sun, colour, seed, ball, pixelAngle, rings, groundDetail: this.ground,
    }));
    const other = mesh(world({
      noise, s: sampler(noise), ray: cameraRay({ screen: screenCoordinate.xy.div(size), ...aim, scale }), forward: aim.forward,
      toward, sun, colour, seed, ball, pixelAngle, groundDetail: this.ground,
      starlight: this.starlight, look: this.look, more: this.more, rough: this.rough,
    }));
    const clouded = mesh(gas({
      noise, s: sampler(noise), ray: cameraRay({ screen: screenCoordinate.xy.div(size), ...aim, scale }), forward: aim.forward,
      toward, sun, colour, seed, ball, pixelAngle, rings, groundDetail: this.ground, storm: this.storm, tint: this.tint,
    }));
    this.discs = { star: disc(star), earth: disc(earth), rock: disc(rock), io: disc(io), gas: clouded, world: other };
    this.dwarf = mesh(dwarf({
      noise, s: sampler(noise), ray: cameraRay({ screen: screenCoordinate.xy.div(size), ...aim, scale }), forward: aim.forward,
      toward, sun, pole: vec3(0, 1, 0), colour, ball, pixelAngle, light: rings, stretch: this.stretch, tip: this.tip, hot: this.hot,
    }));
    const { table, rim, power, made, face, gas: flames, corona, loop, flare, under, counts, look, activity, time } = this.values;
    this.detailed = mesh(sunLight({
      noise, s: sampler(noise), table: texture(table), ray: cameraRay({ screen: screenCoordinate.xy.div(size), ...aim, scale }), forward: aim.forward,
      toward, colour, seed, ball, pixelAngle, rim, power, made, face, gas: flames, coronaTone: corona, loopTone: loop, flareTone: flare, underTone: under, counts, look, activity, time,
    }));
    this.veil = mesh(sunVeil({
      ray: cameraRay({ screen: screenCoordinate.xy.div(size), ...aim, scale }), forward: aim.forward, toward, ball, pixelAngle, shares: this.values.shares,
    }));
    const alpha = this.veil.material as MeshBasicNodeMaterial;
    [alpha.blendSrc, alpha.blendDst, alpha.blendSrcAlpha, alpha.blendDstAlpha] = [ZeroFactor, OneFactor, ZeroFactor, SrcAlphaFactor];
    this.point = mesh(point({ pixel: screenCoordinate.xy, spot: this.spot, light: colour, softness: this.softness }));
  }

  prepare(target: RenderTarget): Promise<unknown> {
    this.renderer.setRenderTarget(target);
    const draws = [this.point, this.dwarf, this.detailed, this.veil, ...Object.values(this.discs)].map((mesh) => this.renderer.compileAsync(mesh, this.unused));
    this.renderer.setRenderTarget(null);
    return Promise.all(draws);
  }

  /** What nothing behind can be seen through, as of the last update. */
  get hides(): HidingDisc | undefined { return hidingDisc(this.shown); }

  /** Limited in the same way as the stars. */
  resize(_most: number, density: number): void { this.density = Math.min(4, density * density); }

  setDetail({ bumps, pairs }: Detail): void { this.goal.set(bumps, pairs); }

  /** Takes the wanted detail at once in the next frame, when the view is new anyway. */
  // Not when covered: only the rings lie over it, and it keeps what it was easing.
  reset(): void { this.cut = true; }

  update({ pose, places, visited, seconds, clock, step }: Moment): Presence {
    this.clock = clock;
    this.seconds = seconds;
    const most = this.cut || step < 0 ? 1 : step / EASING, { value } = this.ground;
    value.set(ease(value.x, this.goal.x, most), ease(value.y, this.goal.y, most));
    this.cut = false;
    const { scale, size } = this.camera;
    this.drift = (seconds / DRIFT) % 1;
    const lens = { scale: [scale.value.x, scale.value.y], size: [size.value.x, size.value.y], density: this.density } as const;
    const shares = new Map(visited.map((one) => [one.place, one.share])), lensed = this.lensed();
    if (lensed) shares.set(lensed, 0);
    const front = this.ahead();
    // A point far behind a hole is not seen in its shadow. It is not bent, though.
    this.shown = visibleBodies(places, pose, lens, shares)
      .filter((one) => !front || one.discBox || !inShadow(front, pose.position, one.place.position));
    if (!this.shown.length) return 'rest';
    // Bodies are drawn furthest first, so one that covers hides none in front of it.
    return this.shown.some((one) => one.covers) ? 'cover' : 'show';
  }

  draw(target: RenderTarget, pass: RunPass): void {
    pass('planets', () => {
      this.renderer.setRenderTarget(target);
      for (const one of this.shown) {
        if (one.discBox) this.drawDisc(one, one.discBox);
        if (one.pointBox) this.drawPoint(one, one.pointBox);
      }
    });
  }

  private drawDisc({ place, body, toward, distance, pixels, sun, disc }: Shown, box: Box): void {
    let nature = this.natures.get(place);
    if (!nature) this.natures.set(place, (nature = natureOf(place)));
    // Everything is turned to the body's own axes here, so the shader never needs to.
    const { seed } = nature;
    let { axes } = nature;
    // Ground, clouds and storms turn with the axes. The light and the rings stay where they are.
    if (body.day) axes = turnedAxes(axes, body.day, this.clock);
    // A world that faces its star turns with it: x stays under the star.
    if (body.locked) {
      const y = axes[1], x = normalize(sub(sun, scale(y, dot(sun, y))));
      axes = [x, y, cross(x, y)];
    }
    const local = (v: Vec3): Vec3 => [dot(v, axes[0]), dot(v, axes[1]), dot(v, axes[2])];
    turnDirections(this.aim, this.camera.now, local);
    this.toward.value.set(...local(toward));
    this.sun.value.set(...local((body.ownRings && this.relight(place)) || sun));
    this.colour.value.set(...body.colour);
    this.seed.value.set(...seed);
    const own = body.kind === 'star' ? this.drift : body.kind === 'world' ? Number(body.locked ?? false) : body.kind === 'io' ? body.meridian ?? 0 : character(place);
    this.ball.value.set(distance, Math.asin(Math.min(1, 1 / distance)), disc, own);
    if (body.surface) this.describe(body.surface);
    if (body.storm) this.brew(body.storm); else this.storm.value.set(0, 0, 0, 0);
    const [inner, outer] = body.rings ?? [0, 0];
    this.rings.value.set(body.ownRings ? -inner : inner, outer); // below 0: drawn by RingsLayer
    if (body.kind === 'star') this.rings.value.set(body.face ?? 0, 0);
    if (body.dwarf) {
      this.rings.value.set(body.dwarf.shine, body.dwarf.heated ?? 0);
      // With a tip there is no stretch, and the shader reads from it how the two are joined.
      this.stretch.value = body.dwarf.joined ?? body.dwarf.stretch ?? 0;
      this.tip.value = body.dwarf.tip ?? 0;
      this.hot.value.set(...(body.dwarf.hot ?? [0.66, 0.79, 1]), body.dwarf.bands ?? 0);
    }
    // In window pixels, as the other handovers go by.
    const across = pixels / Math.sqrt(this.density), detailed = body.look && sunShares(across)[0] > 0;
    if (detailed) this.values.describe(body.look!, across, this.clock, this.seconds);
    this.render(body.dwarf ? this.dwarf : detailed ? this.detailed : this.discs[body.kind], box);
    if (detailed) this.render(this.veil, box);
  }

  /** The shader takes the ground's own colour, not that of the soft point, which has the starlight in it. */
  private describe({ ground, starlight, heat, ice, sea, dunes, haze, craters, pale, cracks, roughness }: Surface): void {
    this.colour.value.set(...ground);
    this.starlight.value.set(...starlight);
    this.look.value.set(heat, ice, sea, dunes);
    this.more.value.set(haze, craters, pale, cracks);
    this.rough.value = roughness;
  }

  private brew({ latitude, longitude, size, colour, turn }: Storm): void {
    this.storm.value.set((longitude * Math.PI) / 180, (latitude * Math.PI) / 180, ...size);
    this.tint.value.set(...colour, turnAt(turn, this.clock));
  }

  private drawPoint({ light, spot, softness }: Shown, box: Box): void {
    // The light is spread over the point's width, so softer points are not brighter.
    this.colour.value.set(...light).multiplyScalar((0.5 * this.density) / (softness * softness));
    this.spot.value.set(...spot);
    this.softness.value = softness;
    this.render(this.point, box);
  }

  private render(mesh: Mesh, box: Box): void {
    this.box.value.set(...box);
    this.renderer.render(mesh, this.unused);
  }
}
