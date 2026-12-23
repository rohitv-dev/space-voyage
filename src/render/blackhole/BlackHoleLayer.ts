import type { RenderTarget, WebGPURenderer } from 'three/webgpu';
import { horizonRadiusMetres } from '../../physics/orbits';
import { LIGHT_YEAR } from '../../space/units';
import { length } from '../../space/vec3';
import type { Stars } from '../../world/stars';
import type { BlackHole, Place } from '../../world/types';
import { Eye, type Camera } from '../Camera';
import type { Layer, Moment, Presence, RunPass } from '../Layer';
import type { Detail } from '../quality';
import { StarField } from '../sky/StarField';
import { from } from '../view';
import { BlackHolePass } from './BlackHolePass';
import type { Lens } from './lightTable';

/** Distances from the hole, in light-years, between which its own sky gives way to the rest of the galaxy. */
const FADE = [3, 60] as const;

/** A black hole and the crowd of stars around it, whose light it bends. Near it, nothing else needs drawing. */
export class BlackHoleLayer implements Layer {
  readonly pass: BlackHolePass;
  private readonly eye = new Eye();
  private readonly stars: StarField;
  private readonly unit: number;

  constructor(private readonly renderer: WebGPURenderer, camera: Camera, lens: Lens, stars: Stars, private readonly place: Place & { readonly blackHole: BlackHole }) {
    this.stars = new StarField(renderer, camera, this.eye, lens, stars);
    this.pass = new BlackHolePass(renderer, camera, this.eye, lens, this.stars.image);
    this.unit = horizonRadiusMetres(place.blackHole.solarMasses) / LIGHT_YEAR;
    this.stars.unit.value = this.unit;
  }

  resize(most: number, density: number): void {
    this.stars.resize(density);
    this.pass.resize(most);
  }

  async prepare(target: RenderTarget): Promise<void> {
    this.eye.update([0, 0, 30], true);
    this.stars.place();
    await this.stars.prepare();
    this.renderer.setRenderTarget(target);
    await this.pass.prepare();
    this.renderer.setRenderTarget(null);
  }

  setDetail({ share, steps }: Detail): void { this.pass.setDetail(share, steps); }

  update({ pose, seconds }: Moment): Presence {
    const position = from(this.place, pose.position), distance = length(position);
    const lightYears = distance * this.unit;
    if (lightYears > FADE[1]) { this.pass.reset(); return 'rest'; }
    this.eye.update(position, this.pass.fresh);
    this.pass.update(this.place.blackHole, distance, seconds);
    const t = Math.max(0, Math.log(lightYears / FADE[0]) / Math.log(FADE[1] / FADE[0]));
    this.pass.presence.value = 1 - t * t * (3 - 2 * t);
    return t > 0 ? 'show' : 'cover';
  }

  draw(target: RenderTarget, pass: RunPass): void {
    pass('stars', () => { this.stars.place(); this.stars.draw(); });
    pass('disc', () => this.pass.trace());
    pass('past frames', () => this.pass.accumulate());
    pass('ring and sky', () => { this.renderer.setRenderTarget(target); this.pass.draw(); });
  }
}
