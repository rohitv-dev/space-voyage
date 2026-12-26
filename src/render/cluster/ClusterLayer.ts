import {
  MeshBasicNodeMaterial, QuadMesh, Vector3, type Node, type RenderTarget, type WebGPURenderer,
} from 'three/webgpu';
import { screenCoordinate, uniform, vec4 } from 'three/tsl';
import { displacement } from '../../space/frames';
import { smooth } from '../../space/smooth';
import { LIGHT_YEAR } from '../../space/units';
import { length, scale, sub, type Vec3 } from '../../space/vec3';
import { ADDED_LIGHT } from '../addedLight';
import type { Cluster } from '../../world/cluster';
import { milkyWay } from '../../world/handcrafted';
import type { Place } from '../../world/types';
import { cameraRay, type Camera } from '../Camera';
import { CellSprites } from '../cells/CellSprites';
import { placeStar, shadeStar } from '../cells/StarLayer';
import { compileQuadFor } from '../compileQuad';
import type { Layer, Moment, Presence, RunPass } from '../Layer';
import { glowOf, centreGlowOf, shadeOf } from './glow';
import { clusterGlow } from './glow.wgsl';

/** Light-years between which the whole cluster fades out, as it gets smaller than a pixel. Beyond, the layer rests. */
const GONE = [30000, 60000] as const;

/**
 * A star cluster: its brightest stars as sprites, drawn and smoothed exactly as other stars are (StarLayer), over the
 * smooth glow of the rest. A dark hole in its middle takes both over from close by (bare/).
 */
export class ClusterLayer implements Layer {
  private readonly sprites: CellSprites;
  private readonly quad: QuadMesh;
  private readonly centre = uniform(new Vector3());
  private readonly size = uniform(1);
  private readonly light = uniform(new Vector3());
  private readonly centreGlowSize = uniform(1);
  private readonly centreGlow = uniform(new Vector3());
  private readonly cluster: Cluster;
  private last?: Vec3;
  /** The share of the eye's exposure left to it (Finish.shade). */
  shade = 1;

  constructor(
    private readonly renderer: WebGPURenderer, private readonly camera: Camera, private readonly place: Place,
  ) {
    this.cluster = place.cluster!;
    this.sprites = new CellSprites(renderer, camera, this.cluster.stars(), { place: placeStar, shade: shadeStar, most: this.cluster.shape.drawn });
    const material = new MeshBasicNodeMaterial({ ...ADDED_LIGHT });
    const { now: { right, up, forward }, scale: view, size } = camera;
    const ray = cameraRay({ screen: screenCoordinate.xy.div(size), right, up, forward, scale: view });
    const glow = clusterGlow({ ray, centre: this.centre, size: this.size }) as unknown as Node<'float'>;
    const centreGlow = clusterGlow({ ray, centre: this.centre, size: this.centreGlowSize }) as unknown as Node<'float'>;
    material.outputNode = vec4(this.light.mul(glow).add(this.centreGlow.mul(centreGlow)), 1);
    this.quad = new QuadMesh(material);
  }

  resize(_most: number, density: number): void { this.sprites.resize(density); }

  prepare(target: RenderTarget): Promise<unknown> {
    const quad = compileQuadFor(this.renderer, target, this.quad);
    return Promise.all([quad, this.sprites.prepare(target)]);
  }

  update({ pose, step }: Moment): Presence {
    const off = scale(displacement(this.place.position, pose.position), 1 / LIGHT_YEAR), distance = length(off);
    const presence = 1 - smooth(...GONE, distance);
    this.shade = shadeOf(this.cluster.shape, distance);
    if (!presence) { this.last = undefined; return 'rest'; }
    // As the stars' places are: from the Milky Way's centre.
    const at = scale(displacement(milkyWay.position, pose.position), 1 / LIGHT_YEAR);
    // Its stars never fade with speed: it is one thing, not a passing crowd.
    this.cluster.stars().update(at, 0, step);
    this.sprites.update(step < 0 || !this.last ? [0, 0, 0] : sub(at, this.last));
    this.last = at;
    const glow = glowOf(this.cluster.shape, distance, this.camera.pixelAngle.value);
    this.centre.value.set(-off[0], -off[1], -off[2]);
    this.size.value = glow.size;
    this.light.value.set(...scale(this.cluster.shape.glow.colour, glow.light * presence));
    const { centreGlow } = this.cluster.shape;
    this.centreGlowSize.value = centreGlow.size;
    this.centreGlow.value.set(...scale(centreGlow.colour, centreGlowOf(this.cluster.shape, distance)));
    return 'show';
  }

  draw(target: RenderTarget, pass: RunPass): void {
    pass('cluster', () => {
      this.renderer.setRenderTarget(target);
      this.quad.render(this.renderer);
      this.sprites.draw(target);
    });
  }
}
