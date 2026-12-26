import { type Data3DTexture, type Node, type RenderTarget, type WebGPURenderer } from 'three/webgpu';
import { sampler, texture3D, uniform } from 'three/tsl';
import { dot } from '../../space/vec3';
import { axesOf } from '../../world/home';
import { nearestSite, sitesOf } from '../bare/site';
import { type Place } from '../../world/types';
import type { Camera } from '../Camera';
import type { Layer, Moment, Presence, RunPass, StandIn } from '../Layer';
import { from } from '../view';
import { Volume } from '../Volume';
import type { HidingDisc } from '../bodies/visible';
import type { Detail } from '../quality';
import { traceGalaxy } from './galaxy.wgsl';
import { galaxyBalls } from './balls';
import { nucleusUniforms } from './nucleus';
import { seeGalaxy } from './seen';
import { shapeUniforms } from './shapeUniforms';
import { VolumeChoice } from './VolumeChoice';

/** Draws the one galaxy that matters most as a volume of light and dust, from outside or from within. */
export class GalaxyLayer implements Layer {
  private readonly volume: Volume;
  private readonly shape = shapeUniforms();
  private readonly brightness = uniform(1);
  /** How near the camera the glow gives way to stars (Space.givesWay). */
  private readonly givesWay = uniform(0);
  /** The light round its black hole, if it has one drawn. */
  private readonly nucleus = nucleusUniforms();
  private drawn?: Place;
  private readonly choice = new VolumeChoice();

  /** The small picture the volume stands in for, if any. */
  standIn: readonly StandIn[] = [];

  constructor(renderer: WebGPURenderer, private readonly camera: Camera, clouds: Data3DTexture) {
    const noise = texture3D(clouds);
    this.volume = new Volume(renderer, camera, 'galaxy', ({ eye, ray, jitter, steps, hidden }) => traceGalaxy({
      noise, s: sampler(noise), eye, ray, ...this.shape.inputs, brightness: this.brightness, jitter, maxSteps: steps, hidden,
      givesWay: this.givesWay, core: this.nucleus.core, coreDisc: this.nucleus.disc, coreAside: this.nucleus.aside,
    }) as unknown as Node<'vec4'>);
  }

  prepare(target: RenderTarget): Promise<unknown> { return this.volume.prepare(target); }
  resize(most: number): void { this.volume.resize(most); }
  setDetail(detail: Detail): void { this.volume.setDetail(detail); }
  readonly resetWhenCovered = true;
  reset(): void { this.volume.reset(); this.choice.reset(); }
  hideBehind(disc: HidingDisc | undefined): void { this.volume.hide(disc); }

  update({ pose, places, visited, space, step }: Moment): Presence {
    const { scale, pixelAngle } = this.camera;
    const chosen = this.choice.choose(places, visited, pose, [scale.value.x, scale.value.y], pixelAngle.value, step);
    this.standIn = chosen?.standIn ?? [];
    if (!chosen) { this.volume.reset(); this.drawn = undefined; return 'rest'; }
    const { galaxy: best, presence } = chosen;
    if (best !== this.drawn) this.volume.reset();
    this.drawn = best;

    // Everything is turned to the galaxy's own axes here, so the shader never needs to.
    const { x, y, z } = axesOf(best), way = from(best, pose.position);
    const seen = seeGalaxy(this.shape, best, [dot(way, x), dot(way, y), dot(way, z)], visited, pose.position, space.givesWay(best));
    this.brightness.value = seen.brightness;
    this.givesWay.value = seen.givesWay;
    // A small hole nearby must not put out the light round the one at the centre.
    const holes = sitesOf(visited).filter((site) => !site.trail && !site.companion && !site.cluster && site.galaxy === best);
    this.nucleus.set(nearestSite(holes, pose.position, Infinity)?.site, pose.position, [x, y, z]);
    // The haze of a nucleus has no edge.
    this.volume.within(this.nucleus.core.value.w > 0 ? undefined : galaxyBalls(best.galaxy!, seen.eye));
    this.volume.look(pose, [x, y, z], seen.eye, presence);
    return 'show';
  }

  draw(target: RenderTarget, pass: RunPass): void { this.volume.draw(target, pass); }
}
