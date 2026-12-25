import type { WebGPURenderer } from 'three/webgpu';
import { crab, cygnusX1, daphnis, sagittariusA, saturn } from '../world/handcrafted';
import { axesAlong } from '../world/holes';
import { quasar, quasarJet } from '../world/quasar';
import type { Space } from '../world/space';
import type { Stars } from '../world/stars';
import { BlackHoleLayer } from './blackhole/BlackHoleLayer';
import { createLightTable, type Lens } from './blackhole/lightTable';
import { createNoise } from './blackhole/noise';
import { BodiesLayer } from './bodies/BodiesLayer';
import { Camera } from './Camera';
import { StarLayer } from './cells/StarLayer';
import { WebLayer } from './cells/WebLayer';
import type { Layer, Moment, RunPass } from './Layer';
import { JetLayer } from './jet/JetLayer';
import { RingsLayer } from './rings/RingsLayer';
import { BareHoleLayer } from './bare/BareHoleLayer';
import { GalaxyLayer } from './galaxy/GalaxyLayer';
import { Finish } from './post/Finish';
import type { Detail } from './quality';
import { TrailLayer } from './trail/TrailLayer';
import { volumePictures } from './Volume';
import { WindLayer } from './wind/WindLayer';

/** Everything that is drawn: a list of layers, furthest first, then the finish that turns their light into a picture. */
export class Scene {
  readonly lens: Lens;
  readonly hole: BlackHoleLayer;
  readonly galaxy: GalaxyLayer;
  private readonly web: WebLayer;
  private readonly trail: TrailLayer;
  private readonly wind: WindLayer;
  private readonly bare: BareHoleLayer;
  private readonly bodies: BodiesLayer;
  private readonly jet: JetLayer;
  private readonly rings: RingsLayer;
  readonly finish: Finish;
  private readonly camera = new Camera();
  private readonly layers: readonly Layer[];
  private cut = true;

  constructor(private readonly renderer: WebGPURenderer, space: Space, stars: Stars) {
    this.lens = { table: createLightTable(renderer), noise: createNoise(7) };
    this.hole = new BlackHoleLayer(renderer, this.camera, this.lens, stars, sagittariusA, [
      { key: 'g:3c273', place: quasar, axes: quasarJet.axes },
      { key: 'cygnus-x1', place: cygnusX1 as typeof sagittariusA, axes: axesAlong(cygnusX1.axis!), over: true },
    ]);
    this.galaxy = new GalaxyLayer(renderer, this.camera, this.lens.noise);
    this.web = new WebLayer(renderer, this.camera, space);
    // The trail, the Crab's cloud and a jet never show together: they are far apart, and JetLayer makes way for the cloud.
    const shared = volumePictures();
    this.trail = new TrailLayer(renderer, this.camera, this.lens.noise, shared);
    this.wind = new WindLayer(renderer, this.camera, this.lens.noise, shared, crab);
    this.bodies = new BodiesLayer(renderer, this.camera, this.lens.noise);
    this.bare = new BareHoleLayer(renderer, this.camera, this.lens, space, this.web, this.trail, this.wind);
    this.jet = new JetLayer(renderer, this.camera, quasar, quasarJet, this.lens.noise, shared);
    this.rings = new RingsLayer(renderer, this.camera, this.lens.noise, saturn, daphnis);
    this.bodies.relight = (place) => this.rings.lightOf(place);
    this.bodies.lensed = () => this.bare.lensed;
    this.layers = [this.web, this.galaxy, this.trail, this.wind, new StarLayer(renderer, this.camera, space), this.bare, this.hole, this.jet, this.bodies, this.rings];
    this.finish = new Finish(renderer);
  }

  /** most: the largest share of the size that heavy effects will be drawn at. density: drawn pixels per window pixel. */
  resize(width: number, height: number, most: number, density: number): void {
    this.camera.size.value.set(width, height);
    for (const layer of this.layers) layer.resize(most, density);
    this.finish.resize(width, height);
    this.cut = true;
  }

  /** Forgets past frames, after a jump. */
  reset(): void { this.cut = true; this.hole.pass.reset(); this.galaxy.reset(); this.trail.reset(); this.wind.reset(); this.jet.reset(); this.bodies.reset(); }

  setDetail(detail: Detail): void { for (const layer of this.layers) layer.setDetail?.(detail); }

  /** Builds every shader now, so nothing stalls later. */
  async prepare(): Promise<void> {
    for (const layer of this.layers) await layer.prepare(this.finish.target);
    await this.finish.prepare();
  }

  render(moment: Moment, pass: RunPass): void {
    const { renderer, finish } = this;
    this.camera.update(moment.pose, this.cut);
    const presence = this.layers.map((layer) => layer.update(moment));
    this.web.hide(this.galaxy.standIn); // the volume takes the place of the small picture
    this.galaxy.hide(this.bodies.hides); // no need to trace what a planet hides
    this.trail.hide(this.bodies.hides);
    this.wind.hide(this.bodies.hides);
    const first = Math.max(0, presence.lastIndexOf('cover')); // whatever lies behind it stays hidden
    // A galaxy or jet that is not drawn must not come back with old frames.
    if (first > this.layers.indexOf(this.galaxy)) this.galaxy.reset();
    if (first > this.layers.indexOf(this.trail)) this.trail.reset();
    if (first > this.layers.indexOf(this.wind)) this.wind.reset();
    if (first > this.layers.indexOf(this.jet)) this.jet.reset();
    renderer.setRenderTarget(finish.target);
    // Alpha says how much glow may show. A covering black hole sets its own; planets and stars leave it alone.
    const hole = this.layers[first] === this.hole || this.layers[first] === this.bare;
    renderer.setClearColor(0, presence[first] === 'cover' && hole ? 0 : 1);
    renderer.clear();
    renderer.autoClear = false; // layers add to each other
    this.layers.forEach((layer, i) => { if (i >= first && presence[i] !== 'rest') layer.draw(finish.target, pass); });
    renderer.autoClear = true;
    renderer.setRenderTarget(null);
    pass('finish', () => { finish.measure(this.cut || moment.snap ? -1 : moment.step, this.bare.steadies); finish.draw(); });
    this.cut = false;
  }
}
