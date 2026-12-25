import {
  CustomBlending, MeshBasicNodeMaterial, OneFactor, OneMinusSrcAlphaFactor, QuadMesh, Vector2, Vector3, Vector4, ZeroFactor, type Node,
  type RenderTarget, type WebGPURenderer,
} from 'three/webgpu';
import { screenCoordinate, uniform } from 'three/tsl';
import { horizonRadiusMetres } from '../../physics/orbits';
import { smooth } from '../../space/smooth';
import { add, dot, length, normalize, scale, sub, type Vec3 } from '../../space/vec3';
import { flares, lastCrossing, OJ, oj287, ojAxes, secondAt, splashLight } from '../../world/oj287';
import { cameraRay, type Camera } from '../Camera';
import { compileQuad } from '../compileQuad';
import type { Layer, Moment, Presence, RunPass } from '../Layer';
import { from } from '../view';
import { bead, fires, splash } from './punch.wgsl';

/** Distances from the first hole, in its horizon radii, between which both fade out. */
const FADE = [400, 900] as const;
/** The black disc of a hole with no spin looks this many horizon radii wide, from its middle. */
const SHADOW = 2.6;
/** The second hole is never drawn with a smaller black disc than this, in window pixels: it is far too small to see. */
const LEAST = 7;
/** The light across the middle of a splash at its brightest. */
const BRIGHT = 1.4;

/**
 * Whether a point is in sight past the first hole and its disc, 0..1. eye and at: from the hole, in its radii, in its
 * axes. An approximation: the disc hides by its radius alone, and no light is bent.
 */
export function inSight(eye: Vec3, at: Vec3): number {
  const way = sub(at, eye), far = length(way), ray = scale(way, 1 / far), outer = oj287.blackHole.discOuter;
  let seen = 1;
  if (eye[1] * at[1] < 0) {
    const hit = add(eye, scale(ray, (-eye[1] / way[1]) * far));
    seen = 0.15 + 0.85 * smooth(0.35 * outer, outer, Math.hypot(hit[0], hit[2]));
  }
  const along = -dot(eye, ray);
  if (along > 0 && along < far) seen *= smooth(0.9 * SHADOW, 1.1 * SHADOW, length(add(eye, scale(ray, along))));
  return seen;
}

/** The second hole of OJ 287, the splashes where it goes through the disc and the fire left there, laid over the first one's picture. */
export class PunchLayer implements Layer {
  private readonly toward = uniform(new Vector3(0, 0, -1));
  private readonly radius = uniform(0);
  private readonly shows = uniform(0);
  private readonly eye = uniform(new Vector3());
  private readonly at = uniform(new Vector3());
  private readonly shape = uniform(new Vector4());
  private readonly light = uniform(0);
  private readonly fireAt = [uniform(new Vector3()), uniform(new Vector3())] as const;
  private readonly fireLight = uniform(new Vector2());
  private readonly burning: QuadMesh;
  private readonly ball: QuadMesh;
  private readonly splashed: QuadMesh;

  constructor(private readonly renderer: WebGPURenderer, private readonly camera: Camera) {
    const ray = cameraRay({ screen: screenCoordinate.xy.div(camera.size), ...camera.now, scale: camera.scale });
    const quad = (output: unknown) => {
      // Premultiplied, leaving the glow's share alone.
      const material = new MeshBasicNodeMaterial({
        transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
        depthTest: false, depthWrite: false,
      });
      material.outputNode = output as Node<'vec4'>;
      return new QuadMesh(material);
    };
    const [x, y, z] = ojAxes.map((axis) => uniform(new Vector3(...axis)));
    this.splashed = quad(splash({ ray, x, y, z, eye: this.eye, at: this.at, shape: this.shape, light: this.light }));
    const [first, second] = this.fireAt;
    this.burning = quad(fires({ ray, x, y, z, eye: this.eye, first, second, light: this.fireLight, pixel: camera.pixelAngle }));
    this.ball = quad(bead({ ray, toward: this.toward, radius: this.radius, pixel: camera.pixelAngle, shows: this.shows }));
  }

  resize(): void {}

  prepare(target: RenderTarget): Promise<unknown> {
    this.renderer.setRenderTarget(target);
    const quads = [this.splashed, this.burning, this.ball].map((quad) => compileQuad(this.renderer, quad));
    this.renderer.setRenderTarget(null);
    return Promise.all(quads);
  }

  update({ pose, clock }: Moment): Presence {
    this.shows.value = this.light.value = 0;
    this.fireLight.value.set(0, 0);
    const way = from(oj287, pose.position), apart = length(way);
    if (apart >= FADE[1]) return 'rest';
    const near = 1 - smooth(...FADE, apart);
    const [x, y, z] = ojAxes, own = (v: Vec3): Vec3 => [dot(v, x), dot(v, y), dot(v, z)];
    const eye = own(way), second = secondAt(clock);

    const offset = sub(second, eye), far = length(offset), outward = normalize(offset);
    this.toward.value.set(...add(add(scale(x, outward[0]), scale(y, outward[1])), scale(z, outward[2])));
    const real = (SHADOW * horizonRadiusMetres(OJ.solarMasses)) / oj287.radius / far;
    this.radius.value = Math.max(real, LEAST * this.camera.pixelAngle.value);
    this.shows.value = near * inSight(eye, second);

    this.eye.value.set(...eye);
    const lights = flares(clock).map(({ at, light }, i) => {
      this.fireAt[i]!.value.set(...at);
      // As the splash: only the first hole's black disc hides it.
      return light * near * inSight(eye, at);
    });
    this.fireLight.value.set(lights[0]!, lights[1]!);

    const { age, at } = lastCrossing(clock), bright = splashLight(age);
    if (bright > 0) {
      // It spreads as it fades.
      const grown = smooth(0, 16, age);
      const width = 1 + 1.6 * grown, height = 1.8 + 3.4 * grown;
      this.at.value.set(...at);
      this.shape.value.set(width, height, 0.9 * height, oj287.blackHole.discOuter);
      // The disc's own hiding is in the shader: here only the first hole's black disc, by the crossing's spot.
      this.light.value = BRIGHT * bright * near * inSight([eye[0], Math.abs(eye[1]), eye[2]], [at[0], 0, at[2]]);
    }
    return this.shows.value > 0 || this.light.value > 0 || this.burns ? 'show' : 'rest';
  }

  private get burns(): boolean { return this.fireLight.value.x > 0 || this.fireLight.value.y > 0; }

  draw(target: RenderTarget, pass: RunPass): void {
    pass('punch', () => {
      this.renderer.setRenderTarget(target);
      if (this.light.value > 0) this.splashed.render(this.renderer);
      if (this.burns) this.burning.render(this.renderer);
      if (this.shows.value > 0) this.ball.render(this.renderer);
    });
  }
}
