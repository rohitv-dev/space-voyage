import { uniform } from 'three/tsl';
import { type RenderTarget, type WebGPURenderer } from 'three/webgpu';
import { length } from '../../space/vec3';
import { smooth } from '../../world/galaxyShape';
import { milkyWay } from '../../world/handcrafted';
import type { Space } from '../../world/space';
import type { Camera } from '../Camera';
import type { Layer, Moment, Presence, RunPass, StandIn } from '../Layer';
import { from } from '../view';
import { CellSprites } from './CellSprites';
import { placeGalaxy, shadeGalaxy } from './web.wgsl';

/** The imagined galaxies of the cosmic web: soft points far away, small spirals and glows nearby. */
export class WebLayer implements Layer {
  private readonly sprites: CellSprites;
  private readonly clearness = uniform(1);
  private readonly perSecond = uniform(0);

  constructor(renderer: WebGPURenderer, camera: Camera, space: Space) {
    this.sprites = new CellSprites(renderer, camera, space.galaxies, {
      most: 40000, place: placeGalaxy, shade: shadeGalaxy, extras: { clearness: this.clearness, perSecond: this.perSecond },
    });
  }

  /** Dims a galaxy while a true volume stands in for it. */
  hide(standIns: readonly StandIn[]): void { this.sprites.hide(standIns); }

  resize(_most: number, density: number): void { this.sprites.resize(density); }
  prepare(target: RenderTarget): Promise<void> { return this.sprites.prepare(target); }

  update({ space, pose, step }: Moment): Presence {
    this.perSecond.value = step > 0 ? 1 / step : 0; // after a jump nothing has moved
    // From inside the Milky Way, its own stars outshine them.
    this.clearness.value = 0.12 + 0.88 * smooth(0.8, 2.5, length(from(milkyWay, pose.position)));
    this.sprites.update(space.galaxiesMoved);
    return 'show';
  }

  draw(target: RenderTarget, pass: RunPass): void { pass('galaxies', () => this.sprites.draw(target)); }
}
