import {
  CustomBlending, Data3DTexture, DataTexture, FloatType, MeshBasicNodeMaterial, OneFactor, QuadMesh, RGBAFormat, Vector2, Vector3,
  Vector4, ZeroFactor, type Node, type RenderTarget, type WebGPURenderer,
} from 'three/webgpu';
import { sampler, screenCoordinate, texture, texture3D, uniform } from 'three/tsl';
import { LIGHT_YEAR } from '../../space/units';
import { dot, length, scale, type Vec3 } from '../../space/vec3';
import { smooth } from '../../world/galaxyShape';
import { jetKnots, KNOTS, type Jet } from '../../world/quasar';
import type { BlackHole, Place } from '../../world/types';
import { cameraRay, type Camera } from '../Camera';
import type { Layer, Moment, Presence, RunPass } from '../Layer';
import type { Detail } from '../quality';
import { from } from '../view';
import { Volume, type volumePictures } from '../Volume';
import { coreGlare, traceJet } from './jet.wgsl';

/** Pixels of its length between which the jet fades in. */
const SHOWS = [2, 10] as const;
/** Light-years from which the core's glare fades in, and by which it is at its full strength. */
const SEEN = [6e7, 3e6] as const;
/** Steps for each step that the disc of a black hole gets. */
const STEPS = 0.45;

/** The jet of a black hole, as a volume, and the glare of the core it comes from. */
export class JetLayer implements Layer {
  private readonly volume: Volume;
  private readonly screen: QuadMesh;
  private readonly toward = uniform(new Vector3(0, 0, -1));
  private readonly widths = uniform(new Vector2(1, 1));
  private readonly strength = uniform(new Vector2());
  private readonly shadow = uniform(0);
  private jetShows = false;
  private glares = false;

  constructor(
    private readonly renderer: WebGPURenderer, private readonly camera: Camera,
    private readonly source: Place & { readonly blackHole: BlackHole }, private readonly jet: Jet, noiseData: Data3DTexture,
    pictures: ReturnType<typeof volumePictures>,
  ) {
    const knots = new DataTexture(jetKnots(jet.seed), KNOTS, 1, RGBAFormat, FloatType);
    knots.needsUpdate = true;
    const noise = texture3D(noiseData);
    const radius = source.radius / LIGHT_YEAR;
    const shape = uniform(new Vector4(jet.length, jet.opening, 1.1 * radius, jet.strength));
    this.volume = new Volume(renderer, camera, 'jet', ({ eye, ray, jitter, steps, hidden }) => traceJet({
      knots: texture(knots), noise, noiseSampler: sampler(noise), eye, ray, pixel: camera.pixelAngle, jitter, maxSteps: steps.mul(STEPS), hidden,
      shape, speed: jet.speed, disc: source.blackHole.discOuter * 0.75 * radius,
    }) as unknown as Node<'vec4'>, pictures);
    const material = new MeshBasicNodeMaterial({
      transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
      depthTest: false, depthWrite: false,
    });
    const ray = cameraRay({ screen: screenCoordinate.xy.div(camera.size), ...camera.now, scale: camera.scale });
    material.outputNode = coreGlare({ ray, toward: this.toward, right: camera.now.right, up: camera.now.up, widths: this.widths, strength: this.strength, hole: this.shadow }) as unknown as Node<'vec4'>;
    this.screen = new QuadMesh(material);
  }

  async prepare(target: RenderTarget): Promise<void> {
    await this.volume.prepare(target);
    this.renderer.setRenderTarget(target);
    await this.renderer.compileAsync(this.screen, this.screen.camera);
    this.renderer.setRenderTarget(null);
  }

  resize(most: number): void { this.volume.resize(most); }
  setDetail(detail: Detail): void { this.volume.setDetail(detail); }
  reset(): void { this.volume.reset(); }

  update({ pose }: Moment): Presence {
    const way = scale(from(this.source, pose.position), this.source.radius / LIGHT_YEAR), apart = length(way);
    const { pixelAngle } = this.camera;
    const presence = smooth(...SHOWS, this.jet.length / apart / pixelAngle.value);
    this.jetShows = presence > 0;
    if (this.jetShows) {
      const [x, y, z] = this.jet.axes;
      this.volume.look(pose, this.jet.axes, [dot(way, x), dot(way, y), dot(way, z)] as Vec3, presence);
    } else this.volume.reset();

    // The core outshines its galaxy from far off. Once the disc is large enough to see, only a soft halo is left.
    const near = smooth(0, 1, Math.log(SEEN[0] / apart) / Math.log(SEEN[0] / SEEN[1]));
    this.glares = near > 0;
    if (this.glares) {
      const radius = this.source.radius / LIGHT_YEAR / apart;
      const disc = this.source.blackHole.discOuter * radius, pixel = pixelAngle.value;
      const resolved = smooth(0, 1, Math.log(disc / pixel / 2) / Math.log(40));
      // Wider as it nears, so that arriving is blinding before the eye adapts.
      const closer = smooth(0, 1, Math.log(1e6 / apart) / Math.log(1e6));
      this.toward.value.set(...scale(way, -1 / apart));
      this.widths.value.set((2.6 + 1.2 * closer) * pixel, Math.max((22 + 6 * closer) * pixel, 0.8 * disc));
      // Seen from among its own galaxy's stars, the eye is used to it, and the galaxy shows round it.
      const among = smooth(0, 1, Math.log(4e5 / apart) / Math.log(8));
      this.strength.value.set((60 - 35 * among) * near * (1 - resolved), near * (1.1 - 0.75 * among) * (1 - 0.9 * resolved));
      this.shadow.value = resolved > 0 ? 2.6 * radius : 0;
    }
    return this.jetShows || this.glares ? 'show' : 'rest';
  }

  draw(target: RenderTarget, pass: RunPass): void {
    if (this.jetShows) this.volume.draw(target, pass);
    if (this.glares) pass('glare', () => { this.renderer.setRenderTarget(target); this.screen.render(this.renderer); });
  }
}
