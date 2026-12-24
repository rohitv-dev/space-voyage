import {
  CustomBlending, DataTexture, FloatType, Mesh, MeshBasicNodeMaterial, NearestFilter, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera,
  PlaneGeometry, RGBAFormat, Vector3, Vector4, ZeroFactor, type Data3DTexture, type Node, type RenderTarget, type WebGPURenderer,
} from 'three/webgpu';
import { mix, positionGeometry, sampler, screenCoordinate, texture, texture3D, uniform, vec4 } from 'three/tsl';
import { displacement } from '../../space/frames';
import { KM } from '../../space/units';
import { cross, dot, length, normalize, scale, sub, type Vec3 } from '../../space/vec3';
import { KEELER, LEVELS, RINGS, ringSun, ringTable, SATURN_KM, TABLE } from '../../world/saturnRings';
import type { Place } from '../../world/types';
import { boxAround } from '../bodies/visible';
import { cameraRay, type Camera } from '../Camera';
import type { Layer, Moment, Presence, RunPass } from '../Layer';
import { traceRings } from './rings.wgsl';

/** Apparent radius of Saturn, in drawn pixels, from which its rings show, as its own disc takes over from its point. */
const SHOWS = [1, 2] as const;

/** All of Saturn's rings from every distance, and Daphnis in its gap: traced per pixel, over the bodies. */
export class RingsLayer implements Layer {
  private readonly box = uniform(new Vector4());
  private readonly aim = { right: uniform(new Vector3()), up: uniform(new Vector3()), forward: uniform(new Vector3()) };
  private readonly eye = uniform(new Vector4());
  private readonly moonAt = uniform(new Vector3());
  private readonly moonOut = uniform(new Vector3());
  private readonly sun = uniform(new Vector3());
  private readonly presence = uniform(1);
  private readonly mesh: Mesh;
  /** Three.js wants one, though the shader places everything itself. */
  private readonly unused = new OrthographicCamera();
  private light?: Vec3;
  private seen = false;

  /** low: the Sun's height near the gap, in degrees, if not the usual one. */
  constructor(
    private readonly renderer: WebGPURenderer, private readonly camera: Camera, noiseData: Data3DTexture,
    private readonly saturn: Place, private readonly daphnis: Place, private readonly low?: number,
  ) {
    const data = new DataTexture(ringTable(), TABLE, LEVELS, RGBAFormat, FloatType);
    data.minFilter = data.magFilter = NearestFilter; // only ever loaded
    data.needsUpdate = true;
    const noise = texture3D(noiseData), { scale: lens, size, pixelAngle } = camera;
    const traced = traceRings({
      table: texture(data), noise, s: sampler(noise), ray: cameraRay({ screen: screenCoordinate.xy.div(size), ...this.aim, scale: lens }),
      forward: this.aim.forward, eye: this.eye, moon: this.moonAt, moonOut: this.moonOut, sun: this.sun, pixelAngle,
    }) as unknown as Node<'vec4'>;
    const material = new MeshBasicNodeMaterial({
      transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
      depthTest: false, depthWrite: false,
    });
    material.vertexNode = vec4(mix(this.box.xy, this.box.zw, positionGeometry.xy.mul(0.5).add(0.5)), 0, 1);
    material.outputNode = traced.mul(this.presence);
    this.mesh = new Mesh(new PlaneGeometry(2, 2), material);
    this.mesh.frustumCulled = false;
  }

  /** The way to the Sun from Saturn as its ball, rings and moon are lit this frame, for a place these rings belong to. */
  lightOf(place: Place): Vec3 | undefined { return place === this.saturn ? this.light : undefined; }

  async prepare(target: RenderTarget): Promise<void> {
    this.renderer.setRenderTarget(target);
    await this.renderer.compileAsync(this.mesh, this.unused);
    this.renderer.setRenderTarget(null);
  }

  resize(): void {}

  update({ pose }: Moment): Presence {
    this.light = undefined;
    this.seen = false;
    const eye = scale(displacement(this.saturn.position, pose.position), 1 / KM), apart = length(eye);
    const { scale: lens, size } = this.camera;
    const pixels = Math.asin(Math.min(1, SATURN_KM / apart)) / ((2 * lens.value.y) / size.value.y);
    if (pixels <= SHOWS[0]) return 'rest';

    const pole = this.saturn.axis!;
    const moon = scale(displacement(this.saturn.position, this.daphnis.position), 1 / KM);
    const fromMoon = length(sub(eye, moon));
    this.light = ringSun(normalize(displacement(this.saturn.position, this.saturn.body!.sun!)), pole, fromMoon, this.low);

    const box = boxAround(scale(eye, -1 / apart), Math.min(1, (RINGS.to + 500) / apart), pose, {
      scale: [lens.value.x, lens.value.y], size: [size.value.x, size.value.y], density: 1,
    });
    this.seen = !!box;
    if (!box) return 'rest';
    this.box.value.set(...box);
    this.presence.value = Math.min(1, (pixels - SHOWS[0]) / (SHOWS[1] - SHOWS[0]));

    const height = dot(eye, pole), level = sub(eye, scale(pole, height)), out = length(level);
    const x = normalize(level), z = cross(pole, x);
    const local = (v: Vec3): Vec3 => [dot(v, x), dot(v, pole), dot(v, z)];
    for (const key of ['right', 'up', 'forward'] as const) this.aim[key].value.set(...local(this.camera.now[key].value.toArray()));
    // How far the camera has gone round from the moon, the way the rings turn.
    const radial = normalize(moon);
    const angle = Math.atan2(dot(x, cross(pole, radial)), dot(x, radial));
    this.eye.value.set(height, out, out - KEELER.middle, angle);
    const offset = local(sub(moon, eye));
    this.moonAt.value.set(...offset);
    this.moonOut.value.set(...local(radial));
    this.sun.value.set(...local(this.light));
    return 'show';
  }

  draw(target: RenderTarget, pass: RunPass): void {
    if (!this.seen) return;
    pass('rings', () => { this.renderer.setRenderTarget(target); this.renderer.render(this.mesh, this.unused); });
  }
}
