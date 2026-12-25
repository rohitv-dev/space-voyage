import { MathUtils, Vector3, Vector4, type Data3DTexture, type WebGPURenderer, type Node } from 'three/webgpu';
import { sampler, texture, texture3D, uniform } from 'three/tsl';
import { dot, length, type Vec3 } from '../../space/vec3';
import { NEBULA_FORMS, nebulaAxes, type NebulaShape } from '../../world/nebula';
import { seededRandom } from '../../world/random';
import type { Nebulous } from '../../world/types';
import type { Camera } from '../Camera';
import type { Moment, Presence } from '../Layer';
import type { Detail } from '../quality';
import { from } from '../view';
import { Volume, type volumePictures } from '../Volume';
import { VolumeLayer } from '../VolumeLayer';
import { traceNebula } from './nebula.wgsl';
import { nebulaShare } from './share';
import { nebulaTables } from './tables';

/**
 * To turn down if it costs too much: its resolution as a share of the disc's, and the steps along a ray for each step
 * that the disc of a black hole gets.
 */
const SHARE = 1.5, STEPS = 1.6;
/**
 * The share of that resolution left to the dear forms: from among them, where all is soft, and from outside. It eases
 * from the one to the other between 0.7 and 1.2 of the cloud's bound.
 */
const CHEAPER: Partial<Record<NebulaShape['form'], readonly [within: number, outside: number]>> = {
  lobes: [0.8, 1], shells: [0.75, 1], towers: [0.4, 0.8], threads: [0.8, 1],
};

/** A cloud of gas and dust (world/nebula.ts), as a volume: whichever nebula is nearest, counted in its own sizes. */
export class NebulaLayer extends VolumeLayer {
  protected readonly volume: Volume;
  private readonly shape = {
    form: uniform(0), bound: uniform(1), seed: uniform(new Vector3()), halo: uniform(new Vector4(1, 0, 1, 0)),
    n0: uniform(new Vector4()), n1: uniform(new Vector4()), n2: uniform(new Vector4()), n3: uniform(new Vector4()),
    t0: uniform(new Vector3()), t1: uniform(new Vector3()), t2: uniform(new Vector3()), t3: uniform(new Vector3()), t4: uniform(new Vector3()),
  };
  private place!: Nebulous;

  constructor(
    renderer: WebGPURenderer, private readonly camera: Camera, clouds: Data3DTexture, pictures: ReturnType<typeof volumePictures>,
    private readonly places: readonly Nebulous[],
  ) {
    super();
    this.use(places[0]);
    const noise = texture3D(clouds);
    const { ends, knots, balls } = nebulaTables();
    this.volume = new Volume(renderer, camera, 'nebula', ({ eye, ray, jitter, steps, hidden }) => traceNebula({
      noise, s: sampler(noise), ends: texture(ends), knots: texture(knots), balls: texture(balls), eye, ray, pixel: camera.pixelAngle, jitter, maxSteps: steps.mul(STEPS), hidden, ...this.shape,
    }) as unknown as Node<'vec4'>, pictures);
  }

  override resize(most: number): void { super.resize(most * SHARE); }
  override setDetail({ share, steps }: Detail): void { super.setDetail({ share: share * SHARE, steps }); }

  /** Takes the shape of another nebula. Only numbers change, so nothing is compiled. */
  private use(place: Nebulous): void {
    this.place = place;
    const { form, bound, numbers, tints, halo, seed } = place.nebula, shape = this.shape, random = seededRandom(seed);
    shape.form.value = NEBULA_FORMS.indexOf(form);
    shape.bound.value = bound;
    shape.seed.value.set(random(), random(), random());
    shape.halo.value.set(halo.radius, halo.light, halo.core, halo.shine);
    [shape.n0, shape.n1, shape.n2, shape.n3].forEach((into, i) => into.value.set(...numbers[i]));
    [shape.t0, shape.t1, shape.t2, shape.t3, shape.t4].forEach((into, i) => into.value.set(...tints[i]));
  }

  update({ pose }: Moment): Presence {
    const inSizes = (place: Nebulous) => from(place, pose.position);
    let nearest = this.places[0], way = inSizes(nearest);
    for (const other of this.places.slice(1)) {
      const its = inSizes(other);
      if (length(its) < length(way)) { nearest = other; way = its; }
    }
    // Nothing of the one before is kept.
    if (nearest !== this.place) { this.use(nearest); this.volume.reset(); }
    const [within, outside] = CHEAPER[this.place.nebula.form] ?? [1, 1];
    this.volume.scale(within + (outside - within) * MathUtils.smoothstep(length(way) / this.place.nebula.bound, 0.7, 1.2));
    // The thin rungs of two cones would trail copies of themselves, as a jet would.
    this.volume.lines.value = Number(this.place.nebula.form === 'bicone');
    const presence = nebulaShare(nearest, pose.position, this.camera.pixelAngle.value);
    if (!presence) { this.volume.reset(); return 'rest'; }
    // Turning axes carry the past frames with them, so gas that goes round stays sharp.
    const axes = nebulaAxes(nearest.nebula, nearest.position), [x, y, z] = axes;
    this.volume.look(pose, axes, [dot(way, x), dot(way, y), dot(way, z)] as Vec3, presence);
    return 'show';
  }
}
