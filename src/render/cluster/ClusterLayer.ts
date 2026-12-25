import {
  CustomBlending, MeshBasicNodeMaterial, OneFactor, QuadMesh, Vector3, ZeroFactor, type Node, type RenderTarget, type WebGPURenderer,
} from 'three/webgpu';
import { screenCoordinate, uniform, vec4 } from 'three/tsl';
import { displacement } from '../../space/frames';
import { smooth } from '../../space/smooth';
import { LIGHT_YEAR } from '../../space/units';
import { length, scale, sub, type Vec3 } from '../../space/vec3';
import type { Cluster } from '../../world/cluster';
import { milkyWay } from '../../world/handcrafted';
import type { Place } from '../../world/types';
import { cameraRay, type Camera } from '../Camera';
import { CellSprites } from '../cells/CellSprites';
import { placeStar, shadeStar } from '../cells/StarLayer';
import { compileQuad } from '../compileQuad';
import type { Layer, Moment, Presence, RunPass } from '../Layer';
import { glowOf, heartOf } from './glow';
import { clusterGlow } from './glow.wgsl';

/** Light-years between which the whole cluster fades out, as it gets smaller than a pixel. Beyond, the layer rests. */
export const GONE = [30000, 60000] as const;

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
  private readonly heartSize = uniform(1);
  private readonly heart = uniform(new Vector3());
  private readonly cluster: Cluster;
  private last?: Vec3;

  constructor(
    private readonly renderer: WebGPURenderer, private readonly camera: Camera, private readonly place: Place,
  ) {
    this.cluster = place.cluster!;
    this.sprites = new CellSprites(renderer, camera, this.cluster.stars(), { place: placeStar, shade: shadeStar, most: this.cluster.shape.drawn });
    const material = new MeshBasicNodeMaterial({
      transparent: true, depthTest: false, depthWrite: false,
      // Light adds up. Alpha says how much glow may show, and stays as it is.
      blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
    });
    const { now: { right, up, forward }, scale: view, size } = camera;
    const ray = cameraRay({ screen: screenCoordinate.xy.div(size), right, up, forward, scale: view });
    const glow = clusterGlow({ ray, centre: this.centre, size: this.size }) as unknown as Node<'float'>;
    const heart = clusterGlow({ ray, centre: this.centre, size: this.heartSize }) as unknown as Node<'float'>;
    material.outputNode = vec4(this.light.mul(glow).add(this.heart.mul(heart)), 1);
    this.quad = new QuadMesh(material);
  }

  resize(_most: number, density: number): void { this.sprites.resize(density); }

  prepare(target: RenderTarget): Promise<unknown> {
    this.renderer.setRenderTarget(target);
    const quad = compileQuad(this.renderer, this.quad);
    this.renderer.setRenderTarget(null);
    return Promise.all([quad, this.sprites.prepare(target)]);
  }

  update({ pose, step }: Moment): Presence {
    const off = scale(displacement(this.place.position, pose.position), 1 / LIGHT_YEAR), distance = length(off);
    const presence = 1 - smooth(...GONE, distance);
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
    const { heart } = this.cluster.shape;
    this.heartSize.value = heart.size;
    this.heart.value.set(...scale(heart.colour, heartOf(this.cluster.shape, distance)));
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
