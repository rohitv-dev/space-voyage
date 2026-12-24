import { Vector3, type RenderTarget, type WebGPURenderer } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { horizonRadiusMetres } from '../../physics/orbits';
import { LIGHT_YEAR } from '../../space/units';
import { dot, length, type Vec3 } from '../../space/vec3';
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

type Hole = Place & { readonly blackHole: BlackHole };
/** A hole, and its own axes if its disc does not lie in the world's xz plane. */
interface Turned { readonly place: Hole; readonly axes?: readonly [Vec3, Vec3, Vec3] }

const directions = () => ({ right: uniform(new Vector3()), up: uniform(new Vector3()), forward: uniform(new Vector3()) });

/**
 * A black hole and the crowd of stars around it, whose light it bends. Near it, nothing else needs drawing. One layer
 * serves every hole with a disc, since only one can be near at a time, and one imagined crowd serves them all.
 */
export class BlackHoleLayer implements Layer {
  readonly pass: BlackHolePass;
  private readonly eye = new Eye();
  private readonly view = { now: directions(), before: directions() };
  private readonly stars: StarField;
  // The crowd has its own camera, turned at the other holes so that their sky is not the first one's over again.
  private readonly starEye = new Eye();
  private readonly starView = directions();
  private readonly holes: readonly Turned[];
  private hole: Turned;

  constructor(
    private readonly renderer: WebGPURenderer, private readonly camera: Camera, lens: Lens, stars: Stars, place: Hole,
    others: readonly Turned[] = [],
  ) {
    this.hole = { place };
    this.holes = [this.hole, ...others];
    const starCamera = { now: this.starView, scale: camera.scale, size: camera.size } as Camera;
    this.stars = new StarField(renderer, starCamera, this.starEye, lens, stars);
    this.pass = new BlackHolePass(renderer, camera, this.eye, this.view, lens, this.stars.image);
    this.stars.unit.value = horizonRadiusMetres(place.blackHole.solarMasses) / LIGHT_YEAR;
  }

  resize(most: number, density: number): void {
    this.stars.resize(density);
    this.pass.resize(most);
  }

  async prepare(target: RenderTarget): Promise<void> {
    this.eye.update([0, 0, 30], true);
    this.starEye.update([0, 0, 30], true);
    this.stars.place();
    await this.stars.prepare();
    this.renderer.setRenderTarget(target);
    await this.pass.prepare();
    this.renderer.setRenderTarget(null);
  }

  setDetail({ share, steps }: Detail): void { this.pass.setDetail(share, steps); }

  update({ pose, seconds }: Moment): Presence {
    let near = this.hole, position: Vec3 = [0, 0, 0], lightYears = Infinity;
    for (const hole of this.holes) {
      const way = from(hole.place, pose.position), far = length(way) * (hole.place.radius / LIGHT_YEAR);
      if (far < lightYears) { near = hole; position = way; lightYears = far; }
    }
    if (near !== this.hole) {
      this.hole = near;
      this.pass.reset();
      this.stars.unit.value = horizonRadiusMetres(near.place.blackHole.solarMasses) / LIGHT_YEAR;
    }
    if (lightYears > FADE[1]) { this.pass.reset(); return 'rest'; }
    const { axes } = near, turn = (v: Vec3): Vec3 => (axes ? [dot(v, axes[0]), dot(v, axes[1]), dot(v, axes[2])] : v);
    for (const when of ['now', 'before'] as const) {
      for (const key of ['right', 'up', 'forward'] as const) this.view[when][key].value.set(...turn(this.camera[when][key].value.toArray()));
    }
    this.eye.update(turn(position), this.pass.fresh);
    // A third of a turn about the corner of the axes, for any hole but the first.
    const elsewhere = (v: Vec3): Vec3 => (near === this.holes[0] ? v : [v[1], v[2], v[0]]);
    this.starEye.update(elsewhere(turn(position)), this.pass.fresh);
    for (const key of ['right', 'up', 'forward'] as const) this.starView[key].value.set(...elsewhere(this.view.now[key].value.toArray()));
    this.pass.update(near.place.blackHole, length(position), seconds);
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
