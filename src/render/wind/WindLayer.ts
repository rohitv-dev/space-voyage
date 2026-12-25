import { Vector4, type Data3DTexture, type Node, type RenderTarget, type WebGPURenderer } from 'three/webgpu';
import { sampler, texture3D, uniform } from 'three/tsl';
import { LIGHT_YEAR } from '../../space/units';
import { dot, scale, type Vec3 } from '../../space/vec3';
import type { Place } from '../../world/types';
import { WISP_PERIOD, type Wind } from '../../world/wind';
import type { Disc } from '../bodies/visible';
import type { Camera } from '../Camera';
import type { Layer, Moment, Presence, RunPass } from '../Layer';
import type { Detail } from '../quality';
import { from } from '../view';
import { Volume, type Ray, type volumePictures } from '../Volume';
import { windShare } from './share';
import { traceWind } from './wind.wgsl';

/**
 * To turn down if it costs too much: its resolution as a share of the disc's, and the steps along a ray for each step
 * that the disc of a black hole gets.
 */
const SHARE = 2, STEPS = 1;

/** The rings, jets and cloud round a young pulsar (world/wind.ts), as a volume. */
export class WindLayer implements Layer {
  private readonly volume: Volume;
  private readonly phase = uniform(0);
  /** Its own axes, to which everything traced is turned. */
  readonly axes: Wind['axes'];
  /** Follows one ray through it (traceWind), for whoever draws it without past frames. */
  readonly trace: (ray: Omit<Ray, 'eye'> & { readonly eye: Node<'vec3'>; readonly pixel: Node<'float'> }) => Node<'vec4'>;

  constructor(
    renderer: WebGPURenderer, private readonly camera: Camera, clouds: Data3DTexture, pictures: ReturnType<typeof volumePictures>,
    private readonly place: Place & { readonly wind: Wind },
  ) {
    const { rings: [inner, outer], jet, cloud, axes } = place.wind;
    this.axes = axes;
    const four = (x: number, y: number, z: number, w: number) => uniform(new Vector4(x, y, z, w));
    const shape = {
      inner: four(inner.radius, inner.across, inner.thick, inner.height), outer: four(outer.radius, outer.across, outer.thick, outer.height),
      rings: four(inner.light, outer.light, inner.speed, outer.speed), jet: four(jet.length, jet.width, jet.endWidth, jet.curl),
      jetMore: four(jet.light, jet.speed, jet.back, jet.backLight), cloud: four(cloud.across, cloud.half, cloud.cavity, cloud.light),
    };
    const noise = texture3D(clouds);
    this.trace = ({ eye, ray, pixel, jitter, steps, hidden }) => traceWind({
      noise, s: sampler(noise), eye, ray, pixel, jitter, maxSteps: steps.mul(STEPS), hidden, ...shape, phase: this.phase,
    }) as unknown as Node<'vec4'>;
    this.volume = new Volume(renderer, camera, 'wind', (ray) => this.trace({ ...ray, pixel: camera.pixelAngle }), pictures);
  }

  prepare(target: RenderTarget): Promise<void> { return this.volume.prepare(target); }
  resize(most: number): void { this.volume.resize(most * SHARE); }
  setDetail({ share, steps }: Detail): void { this.volume.setDetail({ share: share * SHARE, steps }); }
  reset(): void { this.volume.reset(); }
  hide(disc: Disc | undefined): void { this.volume.hide(disc); }

  update({ pose, seconds }: Moment): Presence {
    const presence = windShare(this.place, pose.position, this.camera.pixelAngle.value);
    if (!presence) { this.volume.reset(); return 'rest'; }
    const way = scale(from(this.place, pose.position), this.place.radius / LIGHT_YEAR);
    const [x, y, z] = this.axes;
    this.phase.value = (seconds / WISP_PERIOD) % 1;
    this.volume.look(pose, this.axes, [dot(way, x), dot(way, y), dot(way, z)] as Vec3, presence);
    return 'show';
  }

  draw(target: RenderTarget, pass: RunPass): void { this.volume.draw(target, pass); }
}
