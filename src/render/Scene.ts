import type { WebGPURenderer } from 'three/webgpu';
import { daphnis, handcrafted, nebulae, omega, sagittariusA, saturn, smallHolePlaces, winds } from '../world/handcrafted';
import { oj287, ojJet } from '../world/oj287';
import { quasar, quasarJet, type Jet } from '../world/quasar';
import type { Space } from '../world/space';
import type { Stars } from '../world/stars';
import { BlackHoleLayer, placedDiscs } from './blackhole/BlackHoleLayer';
import { createLightTable, type Lens } from './blackhole/lightTable';
import { useFloatFiltering } from './floatTables';
import { createNoise } from './blackhole/noise';
import { BodiesLayer } from './bodies/BodiesLayer';
import { Camera } from './Camera';
import { StarLayer } from './cells/StarLayer';
import { WebLayer } from './cells/WebLayer';
import type { Layer, Moment, RunPass } from './Layer';
import { NebulaLayer } from './nebula/NebulaLayer';
import { ClusterLayer } from './cluster/ClusterLayer';
import { FieldLayer } from './field/FieldLayer';
import { JetLayer } from './jet/JetLayer';
import { RingsLayer } from './rings/RingsLayer';
import { RipplesLayer } from './ripples/RipplesLayer';
import { BareHoleLayer } from './bare/BareHoleLayer';
import { GalaxyLayer } from './galaxy/GalaxyLayer';
import { Finish } from './post/Finish';
import { PunchLayer } from './punch/PunchLayer';
import type { Detail } from './quality';
import { TrailLayer } from './trail/TrailLayer';
import { StreamLayer } from './stream/StreamLayer';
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
  private readonly nebula: NebulaLayer;
  private readonly cluster: ClusterLayer;
  private readonly bodies: BodiesLayer;
  /** The field lines of a neutron star, which the player switches. */
  readonly field: FieldLayer;
  private readonly rings: RingsLayer;
  readonly finish: Finish;
  private readonly camera = new Camera();
  private readonly layers: readonly Layer[];
  private cut = true;

  /** ofQuasar: the jet of 3C 273, if not the usual one (?jet2). */
  constructor(private readonly renderer: WebGPURenderer, space: Space, stars: Stars, ofQuasar: Jet = quasarJet) {
    useFloatFiltering(renderer.hasFeature('float32-filterable'));
    this.lens = { table: createLightTable(renderer), noise: createNoise(7) };
    // Sagittarius A* is the first: the crowd of stars is its own.
    this.hole = new BlackHoleLayer(renderer, this.camera, this.lens, stars, sagittariusA, placedDiscs(handcrafted.places(), sagittariusA));
    this.galaxy = new GalaxyLayer(renderer, this.camera, this.lens.noise);
    this.web = new WebLayer(renderer, this.camera, space);
    // The trail, a pulsar's cloud, a nebula and a jet never show together: they are far apart, and JetLayer makes way.
    const shared = volumePictures();
    this.trail = new TrailLayer(renderer, this.camera, this.lens.noise, shared);
    this.wind = new WindLayer(renderer, this.camera, this.lens.noise, shared, winds);
    this.nebula = new NebulaLayer(renderer, this.camera, this.lens.noise, shared, nebulae);
    this.bodies = new BodiesLayer(renderer, this.camera, this.lens.noise);
    this.bare = new BareHoleLayer(renderer, this.camera, this.lens, space, this.web, this.trail, this.wind);
    this.field = new FieldLayer(renderer, this.camera, this.lens);
    this.cluster = new ClusterLayer(renderer, this.camera, omega);
    // Beside the quasar's jet: OJ 287's, with a core that glares from afar, and those of the small holes placed by hand,
    // such as SS 433's.
    const jets = smallHolePlaces.flatMap((place) => (
      place.blackHole && place.jet ? [{ key: place.name, place: { ...place, blackHole: place.blackHole }, jet: place.jet, share: 1 }] : []
    ));
    const blazar = { key: oj287.name, place: oj287, jet: ojJet, share: 1, glares: true as const };
    const jet = new JetLayer(renderer, this.camera, quasar, ofQuasar, this.lens, shared, [blazar, ...jets]);
    this.rings = new RingsLayer(renderer, this.camera, this.lens.noise, saturn, daphnis);
    const closePair = handcrafted.places().find((place) => place.pair)!;
    const fedNeutronStar = handcrafted.places().find((place) => place.fed && place.companion)!;
    // Given once all are made. Bodies asks for lensed as it updates, so bare has to stand before it in layers.
    this.bodies.relight = (place) => this.rings.lightOf(place);
    this.bodies.lensed = () => this.bare.lensed;
    // And each asks what bends the view after those that bend it have updated.
    this.hole.ahead = () => [this.bare.front];
    jet.ahead = () => [this.bare.front, this.hole.front];
    this.bodies.ahead = () => this.bare.front ?? this.hole.front;
    this.layers = [this.web, this.galaxy, this.trail, this.wind, new StarLayer(renderer, this.camera, space), this.nebula, this.cluster, this.bare, this.field, this.hole, new PunchLayer(renderer, this.camera), jet, new RipplesLayer(renderer, this.camera, closePair), this.bodies, this.hole.overBodies, jet.overBodies, this.nebula.overBodies, new StreamLayer(renderer, this.camera, fedNeutronStar, this.lens.noise), this.rings];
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
  reset(): void {
    this.cut = true;
    for (const layer of this.layers) layer.reset?.();
  }

  setDetail(detail: Detail): void { for (const layer of this.layers) layer.setDetail?.(detail); }

  /** Builds every shader now, side by side, so nothing stalls later. */
  async prepare(): Promise<void> {
    await Promise.all([...this.layers.map((layer) => layer.prepare(this.finish.target)), this.finish.prepare()]);
    this.bare.warm(this.finish.target);
    this.field.warm(this.finish.target);
  }

  render(moment: Moment, pass: RunPass): void {
    const { renderer, finish } = this;
    this.camera.update(moment.pose, this.cut);
    const presence = this.layers.map((layer) => layer.update(moment));
    this.web.hide(this.galaxy.standIn); // the volume takes the place of the small picture
    for (const layer of this.layers) layer.hideBehind?.(this.bodies.hides); // no need to trace what a planet hides
    const first = Math.max(0, presence.lastIndexOf('cover')); // whatever lies behind it stays hidden
    // A galaxy or jet that is not drawn must not come back with old frames.
    this.layers.forEach((layer, i) => { if (i < first && layer.resetWhenCovered) layer.reset!(); });
    renderer.setRenderTarget(finish.target);
    // Alpha says how much glow may show. A covering black hole sets its own; planets and stars leave it alone.
    const hole = this.layers[first] === this.hole || this.layers[first] === this.bare;
    renderer.setClearColor(0, presence[first] === 'cover' && hole ? 0 : 1);
    renderer.clear();
    renderer.autoClear = false; // layers add to each other
    this.layers.forEach((layer, i) => { if (i >= first && presence[i] !== 'rest') layer.draw(finish.target, pass); });
    renderer.autoClear = true;
    renderer.setRenderTarget(null);
    finish.shade.value = this.cluster.shade;
    pass('finish', () => { finish.measure(this.cut || moment.snap ? -1 : moment.step, this.bare.steadies); finish.draw(); });
    this.cut = false;
  }
}
