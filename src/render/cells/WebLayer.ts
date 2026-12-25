import { float, uniform } from 'three/tsl';
import { Vector3, type RenderTarget, type WebGPURenderer } from 'three/webgpu';
import { displacement } from '../../space/frames';
import { MEGAPARSEC } from '../../space/units';
import { scale } from '../../space/vec3';
import { GALAXY_SKY } from '../../world/brightness';
import { surveys } from '../../world/handcrafted';
import type { Space } from '../../world/space';
import type { Camera } from '../Camera';
import { clearSky } from '../galaxySky';
import type { Layer, Moment, Presence, RunPass, StandIn } from '../Layer';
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
    // Only imagined galaxies may be ring galaxies.
    const withRings = (rings: number) => ({ ...look, extras: { ...look.extras, rings: float(rings) } });
    this.sprites = new CellSprites(renderer, camera, space.galaxies, { ...withRings(1), most: 40000 });
    const real = space.realGalaxies?.blocks;
    if (real) this.real = new CellSprites(renderer, camera, real, { ...withRings(0), most: real.count * real.capacity });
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

  prepare(target: RenderTarget): Promise<unknown> {
    return Promise.all([this.sprites.prepare(target), this.real?.prepare(target)]);
  }

  update({ space, pose, visited, step, snap }: Moment): Presence {
    this.perSecond.value = step > 0 ? 1 / step : 0; // after a jump nothing has moved
    // From inside a galaxy, its own stars outshine them.
    this.clearness.value = clearSky(GALAXY_SKY.points, visited, pose.position);
    this.veil.value = clearSky(GALAXY_SKY.shapes, visited, pose.position);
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
