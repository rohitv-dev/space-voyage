import type { WebGPURenderer } from 'three/webgpu';
import { horizonRadiusMetres } from '../physics/orbits';
import { LIGHT_YEAR } from '../space/units';
import { length } from '../space/vec3';
import type { Stars } from '../world/stars';
import type { BlackHole } from '../world/types';
import { BlackHolePass } from './blackhole/BlackHolePass';
import { createLightTable, type Lens } from './blackhole/lightTable';
import { createNoise } from './blackhole/noise';
import { Camera } from './Camera';
import { Finish } from './post/Finish';
import { StarField } from './sky/StarField';
import type { View } from './view';

/** Runs one named step of a frame, so that it can be timed. */
export type RunPass = (name: string, run: () => void) => void;

/** Everything that is drawn, in order. */
export class Scene {
  readonly lens: Lens;
  readonly hole: BlackHolePass;
  readonly finish: Finish;
  private readonly camera = new Camera();
  private readonly stars: StarField;
  private cut = true;

  constructor(private readonly renderer: WebGPURenderer, stars: Stars) {
    this.lens = { table: createLightTable(renderer), noise: createNoise(7) };
    this.stars = new StarField(renderer, this.camera, this.lens, stars);
    this.hole = new BlackHolePass(renderer, this.camera, this.lens, this.stars.image);
    this.finish = new Finish(renderer);
  }

  /** most: the largest share of the size that the disc will be traced at. density: drawn pixels per window pixel. */
  resize(width: number, height: number, most: number, density: number): void {
    this.camera.size.value.set(width, height);
    this.stars.resize(density);
    this.hole.resize(most);
    this.finish.resize(width, height);
    this.cut = true;
  }

  /** Builds every shader now, so nothing stalls later. */
  async prepare(): Promise<void> {
    this.stars.place();
    await this.stars.prepare();
    await this.hole.prepare();
    await this.finish.prepare();
  }

  /** seconds: the time in the world. step: seconds since the last frame, or negative after a jump. */
  render(blackHole: BlackHole, view: View, seconds: number, step: number, pass: RunPass): void {
    const { renderer, stars, hole, finish } = this;
    this.camera.update(view, hole.fresh);
    stars.unit.value = horizonRadiusMetres(blackHole.solarMasses) / LIGHT_YEAR;
    hole.update(blackHole, length(view.position), seconds);
    pass('stars', () => { stars.place(); stars.draw(); });
    pass('disc', () => hole.trace());
    pass('past frames', () => hole.accumulate());
    pass('ring and sky', () => {
      renderer.setRenderTarget(finish.target);
      hole.draw();
      renderer.setRenderTarget(null);
    });
    pass('finish', () => { finish.measure(this.cut ? -1 : step); finish.draw(); });
    this.cut = false;
  }
}
