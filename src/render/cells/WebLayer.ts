import { uniform } from 'three/tsl';
import { Vector3, type RenderTarget, type WebGPURenderer } from 'three/webgpu';
import { displacement } from '../../space/frames';
import { MEGAPARSEC } from '../../space/units';
import { length, scale } from '../../space/vec3';
import { clearOf, GALAXY_SKY } from '../../world/brightness';
import { milkyWay, surveys } from '../../world/handcrafted';
import type { Space } from '../../world/space';
import type { Camera } from '../Camera';
import type { Layer, Moment, Presence, RunPass, StandIn } from '../Layer';
import { from } from '../view';
import { CellSprites } from './CellSprites';
import { Hush } from './voidSky';
import { placeGalaxy, shadeGalaxy } from './web.wgsl';

/** The galaxies, imagined ones of the cosmic web and real ones: soft points far away, small spirals and glows nearby. */
export class WebLayer implements Layer {
  private readonly sprites: CellSprites;
  private readonly real?: CellSprites;
  private readonly clearness = uniform(1);
  private readonly veil = uniform(1);
  private readonly voidWay = uniform(new Vector3());
  private readonly perSecond = uniform(0);
  private readonly hush = new Hush();
  private readonly voidDepth = uniform(0);
  private readonly voidRadius = uniform(1);

  constructor(renderer: WebGPURenderer, camera: Camera, private readonly space: Space) {
    const look = {
      place: placeGalaxy, shade: shadeGalaxy,
      extras: {
        clearness: this.clearness, perSecond: this.perSecond, voidDepth: this.voidDepth, voidRadius: this.voidRadius,
        voidWay: this.voidWay, veil: this.veil,
      },
    };
    this.sprites = new CellSprites(renderer, camera, space.galaxies, { ...look, most: 40000 });
    const real = space.realGalaxies?.blocks;
    if (real) this.real = new CellSprites(renderer, camera, real, { ...look, most: real.count * real.capacity });
  }

  /** Dims a galaxy while a true volume stands in for it. */
  hide(standIns: readonly StandIn[]): void {
    this.sprites.hide(standIns); // each leaves out its own
    this.real?.hide(standIns);
  }

  resize(_most: number, density: number): void {
    this.sprites.resize(density);
    this.real?.resize(density);
  }

  async prepare(target: RenderTarget): Promise<void> {
    await this.sprites.prepare(target);
    await this.real?.prepare(target);
  }

  update({ space, pose, step, snap }: Moment): Presence {
    this.perSecond.value = step > 0 ? 1 / step : 0; // after a jump nothing has moved
    // From inside the Milky Way, its own stars outshine them.
    const radii = length(from(milkyWay, pose.position));
    this.clearness.value = clearOf(GALAXY_SKY.points, radii);
    this.veil.value = clearOf(GALAXY_SKY.shapes, radii);
    this.hush.update(surveys, pose.position, snap ? -1 : step);
    this.voidDepth.value = this.hush.depth;
    this.voidRadius.value = this.hush.radius;
    const { centre } = this.hush;
    if (centre) this.voidWay.value.set(...scale(displacement(pose.position, centre), 1 / MEGAPARSEC));
    this.sprites.update(space.galaxiesMoved);
    this.real?.update(space.galaxiesMoved);
    return 'show';
  }

  draw(target: RenderTarget, pass: RunPass): void {
    pass('galaxies', () => {
      this.sprites.draw(target);
      if (this.space.realGalaxies?.blocks.showing) this.real!.draw(target);
    });
  }
}
