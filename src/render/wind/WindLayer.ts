import { Vector3, Vector4, type Data3DTexture, type Node, type WebGPURenderer } from 'three/webgpu';
import { sampler, texture3D, uniform } from 'three/tsl';
import { LIGHT_YEAR } from '../../space/units';
import { dot, length, scale, type Vec3 } from '../../space/vec3';
import type { Winded } from '../../world/types';
import { WISP_PERIOD, type Tint } from '../../world/wind';
import type { Camera } from '../Camera';
import type { Moment, Presence } from '../Layer';
import type { Detail } from '../quality';
import { from } from '../view';
import { Volume, type Ray, type volumePictures } from '../Volume';
import { VolumeLayer } from '../VolumeLayer';
import { windShare } from './share';
import { traceWind } from './wind.wgsl';

/**
 * To turn down if it costs too much: its resolution as a share of the disc's, and the steps along a ray for each step
 * that the disc of a black hole gets.
 */
const SHARE = 2, STEPS = 1;

/** The rings or arcs, jets and cloud round a young pulsar (world/wind.ts), as a volume: whichever such cloud is nearest. */
export class WindLayer extends VolumeLayer {
  protected readonly volume: Volume;
  private readonly phase = uniform(0);
  /** The axes of the one shown, to which everything traced is turned. */
  readonly axes = [uniform(new Vector3()), uniform(new Vector3()), uniform(new Vector3())] as const;
  /** Its shape, as traceWind takes it. */
  private readonly shape = {
    inner: uniform(new Vector4()), outer: uniform(new Vector4()), rings: uniform(new Vector4()), jet: uniform(new Vector4()),
    jetMore: uniform(new Vector4()), jetWay: uniform(new Vector4()), cloud: uniform(new Vector4()), look: uniform(new Vector4()),
    deep: uniform(new Vector3()), pale: uniform(new Vector3()), line: uniform(new Vector3()), glow: uniform(new Vector3()),
    jetTint: uniform(new Vector3()), inTint: uniform(new Vector3()), midTint: uniform(new Vector3()), outTint: uniform(new Vector3()),
  };
  private place!: Winded;
  /** Follows one ray through it (traceWind), for whoever draws it without past frames. */
  readonly trace: (ray: Omit<Ray, 'eye'> & { readonly eye: Node<'vec3'>; readonly pixel: Node<'float'> }) => Node<'vec4'>;

  constructor(
    renderer: WebGPURenderer, private readonly camera: Camera, clouds: Data3DTexture, pictures: ReturnType<typeof volumePictures>,
    private readonly places: readonly Winded[],
  ) {
    super();
    this.use(places[0]);
    const noise = texture3D(clouds);
    this.trace = ({ eye, ray, pixel, jitter, steps, hidden }) => traceWind({
      noise, s: sampler(noise), eye, ray, pixel, jitter, maxSteps: steps.mul(STEPS), hidden, ...this.shape, phase: this.phase,
    }) as unknown as Node<'vec4'>;
    this.volume = new Volume(renderer, camera, 'wind', (ray) => this.trace({ ...ray, pixel: camera.pixelAngle }), pictures);
  }

  override resize(most: number): void { super.resize(most * SHARE); }
  override setDetail({ share, steps }: Detail): void { super.setDetail({ share: share * SHARE, steps }); }

  /** Takes the shape of another cloud. Only numbers change, so nothing is compiled. */
  private use(place: Winded): void {
    this.place = place;
    const { form, rings: [inner, outer], jet, cloud, tints, axes, near } = place.wind, shape = this.shape;
    axes.forEach((axis, i) => this.axes[i].value.set(...axis));
    shape.inner.value.set(inner.radius, inner.across, inner.thick, inner.height);
    shape.outer.value.set(outer.radius, outer.across, outer.thick, outer.height);
    shape.rings.value.set(inner.light, outer.light, inner.speed, outer.speed);
    shape.jet.value.set(jet.length, jet.width, jet.endWidth, jet.curl);
    shape.jetMore.value.set(jet.light, jet.speed, jet.back, jet.backLight);
    shape.jetWay.value.set(jet.toward, jet.wave, jet.knots, jet.grain);
    shape.cloud.value.set(cloud.across, cloud.half, cloud.cavity, cloud.light);
    shape.look.value.set(form === 'arcs' ? 1 : 0, near, cloud.haze, cloud.grain);
    const tint = (into: { value: Vector3 }, of: Tint) => into.value.set(...of);
    tint(shape.deep, tints.deep);
    tint(shape.pale, tints.pale);
    tint(shape.line, tints.line);
    tint(shape.glow, tints.glow);
    tint(shape.jetTint, tints.jet);
    [shape.inTint, shape.midTint, shape.outTint].forEach((into, i) => tint(into, tints.cloud[i]));
  }

  update({ pose, seconds }: Moment): Presence {
    const fromStar = ({ radius }: Winded, way: Vec3) => scale(way, radius / LIGHT_YEAR);
    let nearest = this.places[0], way = fromStar(nearest, from(nearest, pose.position));
    for (const other of this.places.slice(1)) {
      const its = fromStar(other, from(other, pose.position));
      if (length(its) < length(way)) { nearest = other; way = its; }
    }
    // Nothing of the one before is kept.
    if (nearest !== this.place) { this.use(nearest); this.volume.reset(); }
    const presence = windShare(nearest, pose.position, this.camera.pixelAngle.value);
    if (!presence) { this.volume.reset(); return 'rest'; }
    const [x, y, z] = nearest.wind.axes;
    this.phase.value = (seconds / WISP_PERIOD) % 1;
    // As the ball traceWind begins with.
    const { cloud, jet } = nearest.wind;
    this.volume.within([{ at: [0, 0, 0], radius: Math.max(1.05 * Math.max(cloud.across, cloud.half), 1.35 * jet.length) }]);
    this.volume.look(pose, nearest.wind.axes, [dot(way, x), dot(way, y), dot(way, z)] as Vec3, presence);
    return 'show';
  }
}
