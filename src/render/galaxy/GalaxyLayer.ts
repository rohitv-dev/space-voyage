import { type Data3DTexture, type Node, type RenderTarget, type WebGPURenderer } from 'three/webgpu';
import { sampler, texture3D, uniform } from 'three/tsl';
import { dot, length, sub } from '../../space/vec3';
import { GALAXY_SKY } from '../../world/brightness';
import { axesOf } from '../../world/home';
import { looksOf, smoothShare, smooth } from '../../world/galaxyShape';
import { type Place } from '../../world/types';
import type { Camera } from '../Camera';
import type { Layer, Moment, Presence, RunPass, StandIn } from '../Layer';
import { clearSky } from '../galaxySky';
import { from } from '../view';
import { Volume } from '../Volume';
import type { Disc } from '../bodies/visible';
import type { Detail } from '../quality';
import { traceGalaxy } from './galaxy.wgsl';
import { shapeUniforms } from './shapeUniforms';
import { VolumeChoice } from './VolumeChoice';

/** The share of a round galaxy's glow that is left well inside it, as eyes adapt to it. */
const INSIDE_ROUND = 0.12;
/** The same for a galaxy with a halo, whose disc is also seen edge on from inside: it has to be dimmer still. */
const INSIDE_HALO = 0.08;

/** Draws the one galaxy that matters most as a volume of light and dust, from outside or from within. */
export class GalaxyLayer implements Layer {
  private readonly volume: Volume;
  private readonly shape = shapeUniforms();
  private readonly brightness = uniform(1);
  /** How near the camera the glow gives way to stars (Space.givesWay). */
  private readonly givesWay = uniform(0);
  private drawn?: Place;
  private readonly choice = new VolumeChoice();

  /** The small picture the volume stands in for, if any. */
  standIn: readonly StandIn[] = [];

  constructor(renderer: WebGPURenderer, private readonly camera: Camera, clouds: Data3DTexture) {
    const noise = texture3D(clouds);
    this.volume = new Volume(renderer, camera, 'galaxy', ({ eye, ray, jitter, steps, hidden }) => traceGalaxy({
      noise, s: sampler(noise), eye, ray, ...this.shape.inputs, brightness: this.brightness, jitter, maxSteps: steps, hidden,
      givesWay: this.givesWay,
    }) as unknown as Node<'vec4'>);
  }

  prepare(target: RenderTarget): Promise<void> { return this.volume.prepare(target); }
  resize(most: number): void { this.volume.resize(most); }
  setDetail(detail: Detail): void { this.volume.setDetail(detail); }
  reset(): void { this.volume.reset(); this.choice.reset(); }
  hide(disc: Disc | undefined): void { this.volume.hide(disc); }

  update({ pose, places, visited, space, step }: Moment): Presence {
    const { scale, pixelAngle } = this.camera;
    const chosen = this.choice.choose(places, visited, pose, [scale.value.x, scale.value.y], pixelAngle.value, step);
    this.standIn = chosen?.standIn ?? [];
    if (!chosen) { this.volume.reset(); this.drawn = undefined; return 'rest'; }
    const { galaxy: best, size, presence } = chosen;
    if (best !== this.drawn) this.volume.reset();
    this.drawn = best;

    // Everything is turned to the galaxy's own axes here, so the shader never needs to.
    const { x, y, z } = axesOf(best), way = from(best, pose.position);
    // A shrunk pattern is traced as its full size, seen from as much further off.
    const shrunk = looksOf(best.galaxy).size;
    this.volume.look(pose, [x, y, z], [dot(way, x) / shrunk, dot(way, y) / shrunk, dot(way, z) / shrunk], presence);
    // Eyes adapt to the crowded middle. Without this, the core would fill the whole sky with light.
    // And from inside a galaxy, its own stars outshine every other one, as in WebLayer.
    const clear = clearSky(GALAXY_SKY.shapes, visited, pose.position, best);
    this.givesWay.value = space.givesWay(best) / shrunk ** 2;
    const g = best.galaxy;
    // A round galaxy has no dust to darken it: from inside, its glow is all around, and would drown its stars. So is
    // the smooth light of a galaxy with a halo.
    const all = g.arms ? smoothShare(g) : 1, left = g.halo && g.arms ? INSIDE_HALO : INSIDE_ROUND;
    const round = 1 - all * (1 - left) * (1 - smooth(0.25, 1.6, 1 / size));
    this.brightness.value = 0.36 * (0.07 + 0.93 * smooth(0.02, 0.42, 1 / size)) * round * clear * (g.glow ?? 1);
    this.shape.set(g);
    const { glow, bendZ, toward } = this.shape.inputs;
    // Well inside the companion, eyes adapt to it as to any galaxy.
    const { companion } = g;
    if (companion) {
      const within = length(sub([dot(way, x), dot(way, y), dot(way, z)], companion.at));
      toward.value.w *= 0.07 + 0.93 * smooth(0.02, 0.42, (within * companion.ownSize) / companion.size);
    }
    // From inside a galaxy with a halo, the glow draws in towards the middle and is warmer, or it would be a flat grey.
    const within = g.halo ? 1 - smooth(0.3, 1.1, 1 / size) : 0;
    glow.value.x *= 1 - 0.4 * within;
    glow.value.w *= 1 - 0.5 * within;
    bendZ.value.w *= 1 + 2 * within; // and its dust is lit from all round
    return 'show';
  }

  draw(target: RenderTarget, pass: RunPass): void { this.volume.draw(target, pass); }
}
