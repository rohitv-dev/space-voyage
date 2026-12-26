import { MeshBasicNodeMaterial, QuadMesh, Vector3, type Node, type RenderTarget, type WebGPURenderer } from 'three/webgpu';
import { screenCoordinate, uniform } from 'three/tsl';
import { displacement } from '../../space/frames';
import { smooth } from '../../space/smooth';
import { length, normalize, scale } from '../../space/vec3';
import { UP, type Place } from '../../world/types';
import { cameraRay, type Camera } from '../Camera';
import { ADDED_LIGHT } from '../addedLight';
import { compileQuadFor } from '../compileQuad';
import type { Layer, Moment, Presence, RunPass } from '../Layer';
import { ripples } from './ripples.wgsl';

/** They show as the two stars come to be this many pixels apart, fully at the second. */
const SHOWS = [20, 90] as const;

/** The waves that a close pair of dense stars sends out, added under the stars. */
export class RipplesLayer implements Layer {
  private readonly eye = uniform(new Vector3());
  private readonly star = uniform(new Vector3());
  private readonly normal = uniform(new Vector3());
  private readonly shows = uniform(0);
  private readonly screen: QuadMesh;

  /** place: a pair. */
  constructor(private readonly renderer: WebGPURenderer, private readonly camera: Camera, private readonly place: Place) {
    const ray = cameraRay({ screen: screenCoordinate.xy.div(camera.size), ...camera.now, scale: camera.scale });
    const material = new MeshBasicNodeMaterial({ ...ADDED_LIGHT });
    material.outputNode = ripples({
      ray, pixelAngle: camera.pixelAngle, eye: this.eye, star: this.star, normal: this.normal, shows: this.shows,
    }) as unknown as Node<'vec4'>;
    this.screen = new QuadMesh(material);
  }

  resize(): void {}

  prepare(target: RenderTarget): Promise<unknown> {
    return compileQuadFor(this.renderer, target, this.screen);
  }

  update({ pose }: Moment): Presence {
    const { place } = this, apart = place.radius;
    const eye = scale(displacement(place.position, pose.position), 1 / apart);
    const shows = smooth(...SHOWS, 1 / Math.max(length(eye), 1e-3) / this.camera.pixelAngle.value);
    this.shows.value = shows;
    if (shows <= 0) return 'rest';
    this.eye.value.set(...eye);
    this.star.value.set(...normalize(displacement(place.position, place.pair![0].position)));
    this.normal.value.set(...(place.axis ?? UP));
    return 'show';
  }

  draw(target: RenderTarget, pass: RunPass): void {
    pass('ripples', () => { this.renderer.setRenderTarget(target); this.screen.render(this.renderer); });
  }
}
