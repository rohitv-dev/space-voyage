import { uniform } from 'three/tsl';
import { Vector4, type RenderTarget, type WebGPURenderer } from 'three/webgpu';
import { length, type Vec3 } from '../../space/vec3';
import { smooth } from '../../world/galaxyShape';
import { milkyWay } from '../../world/handcrafted';
import type { Space } from '../../world/space';
import type { Camera } from '../Camera';
import type { Layer, Moment, Presence, RunPass } from '../Layer';
import { from } from '../view';
import { CellSprites } from './CellSprites';
import { placeGalaxy, shadeGalaxy } from './web.wgsl';

/** The imagined galaxies of the cosmic web: soft points far away, small spirals and glows nearby. */
export class WebLayer implements Layer {
  private readonly sprites: CellSprites;
  /** A point measured from the camera, and a radius around it, in megaparsecs. */
  private readonly hidden = uniform(new Vector4());
  private readonly hiddenShare = uniform(0);
  private readonly clearness = uniform(1);

  constructor(renderer: WebGPURenderer, camera: Camera, space: Space) {
    this.sprites = new CellSprites(renderer, camera, space.galaxies, {
      most: 40000, place: placeGalaxy, shade: shadeGalaxy, extras: { hidden: this.hidden, hiddenShare: this.hiddenShare, clearness: this.clearness },
    });
  }

  /** Dims the galaxies within a distance of a point, while a true volume stands in for one. All in megaparsecs. */
  hide(offset: Vec3, radius: number, share: number): void {
    this.hidden.value.set(...offset, radius);
    this.hiddenShare.value = share;
  }

  resize(_most: number, density: number): void { this.sprites.resize(density); }
  prepare(target: RenderTarget): Promise<void> { return this.sprites.prepare(target); }

  update({ space, pose }: Moment): Presence {
    // From inside the Milky Way, its own stars outshine them.
    this.clearness.value = 0.12 + 0.88 * smooth(0.8, 2.5, length(from(milkyWay, pose.position)));
    this.sprites.update(space.galaxiesMoved);
    return 'show';
  }

  draw(target: RenderTarget, pass: RunPass): void { pass('galaxies', () => this.sprites.draw(target)); }
}
