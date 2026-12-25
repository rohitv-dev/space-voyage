import { DataTexture, FloatType, RGBAFormat, type Data3DTexture, type Node, type RenderTarget, type WebGPURenderer } from 'three/webgpu';
import { sampler, texture, texture3D, uniform, vec3, vec4 } from 'three/tsl';
import { LIGHT_YEAR } from '../../space/units';
import { length, type Vec3 } from '../../space/vec3';
import { smooth } from '../../world/galaxyShape';
import { ROWS, runawayTrail, STRETCHES, TRAIL_LENGTH, trailRoom, trailShape } from '../../world/runaway';
import type { Disc } from '../bodies/visible';
import type { Camera } from '../Camera';
import type { Layer, Moment, Presence, RunPass } from '../Layer';
import type { Detail } from '../quality';
import { from } from '../view';
import { Volume, type Ray, type volumePictures } from '../Volume';
import { traceTrail } from './trail.wgsl';

/** The surface brightness of a middling stretch of the trail. Faint, as it is. */
const BRIGHTNESS = 0.07;
/** Pixels of its length between which it fades in. Smaller, and it rests. */
const SHOWS = [2, 10] as const;
/**
 * From outside, where it is a faint line among galaxies, it is shown this much brighter, as a longer exposure would. It
 * comes in between these distances from its line, in light-years. The hole's sky is drawn without it.
 */
const EXPOSURE = 3, EXPOSED = [6000, 45000] as const;

/** The trail of RBH-1 as a volume of starlight and gas, with the shock ahead of the hole. */
export class TrailLayer implements Layer {
  private readonly volume: Volume;
  private readonly exposure = uniform(1);
  /** Follows one ray through the trail and its shock (traceTrail), for whoever draws it without past frames. */
  readonly trace: (ray: Omit<Ray, 'eye'> & { readonly eye: Node<'vec3'>; readonly pixel: Node<'float'> }) => Node<'vec4'>;

  constructor(
    renderer: WebGPURenderer, private readonly camera: Camera, clouds: Data3DTexture, pictures: ReturnType<typeof volumePictures>,
  ) {
    const table = new DataTexture(trailShape.table, STRETCHES, ROWS, RGBAFormat, FloatType);
    table.needsUpdate = true;
    const noise = texture3D(clouds), brightness = uniform(BRIGHTNESS);
    this.trace = ({ eye, ray, pixel, jitter, steps, hidden }) => traceTrail({
      table: texture(table), noise, s: sampler(noise), eye, ray, pixel, jitter, maxSteps: steps, brightness, hidden,
    }) as unknown as Node<'vec4'>;
    this.volume = new Volume(renderer, camera, 'trail', (ray) => {
      const light = this.trace({ ...ray, pixel: camera.pixelAngle });
      return light.mul(vec4(vec3(this.exposure), 1));
    }, pictures);
  }

  prepare(target: RenderTarget): Promise<void> { return this.volume.prepare(target); }
  resize(most: number): void { this.volume.resize(most); }
  setDetail(detail: Detail): void { this.volume.setDetail(detail); }
  reset(): void { this.volume.reset(); }
  hide(disc: Disc | undefined): void { this.volume.hide(disc); }

  update({ pose }: Moment): Presence {
    // From its middle, in half-lengths.
    const way = from(runawayTrail, pose.position), apart = length(way);
    const pixels = (2 * Math.atan(1 / apart)) / this.camera.pixelAngle.value;
    const presence = smooth(...SHOWS, pixels);
    if (!presence) { this.volume.reset(); return 'rest'; }
    const off = trailRoom(trailShape, runawayTrail.position, pose.position) / LIGHT_YEAR;
    this.exposure.value = 1 + (EXPOSURE - 1) * smooth(...EXPOSED, off);
    const axes = trailShape.axes, half = TRAIL_LENGTH / 2;
    const [x, y, z] = axes.map((axis): number => (way[0] * axis[0] + way[1] * axis[1] + way[2] * axis[2]) * half);
    this.volume.look(pose, axes, [x + half, y, z] as Vec3, presence);
    return 'show';
  }

  draw(target: RenderTarget, pass: RunPass): void { this.volume.draw(target, pass); }
}
