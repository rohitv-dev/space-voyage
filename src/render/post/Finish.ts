import {
  HalfFloatType, MeshBasicNodeMaterial, QuadMesh, RenderTarget, RGBAFormat, StorageBufferAttribute,
  type Node, type StorageTexture, type WebGPURenderer,
} from 'three/webgpu';
import { Fn, float, globalId, sampler, screenCoordinate, screenUV, storage, texture, textureLoad, textureStore, uint, uniform, uvec2, vec2, vec4 } from 'three/tsl';
import { Vector4 } from 'three/webgpu';
import type { WarpLook } from '../../flight/warpJump';
import { compileQuad } from '../compileQuad';
import { storageTexture } from '../textures';
import { develop, meter, shrink, spread } from './post.wgsl';
import { warpLight } from './warp.wgsl';

const LEVELS = 6;
const SPREAD = 0.86; // how far the glow reaches
const GLOW = 0.8; // how strong it is
/** The furthest the eye closes before anything very bright, unless a view asks for less. */
export const LEAST_EXPOSURE = 0.3;

/** Turns the scene's light into the final picture: bloom, eye adaptation, filmic curve and dither. */
export class Finish {
  /** The scene is drawn into this. */
  readonly target = new RenderTarget(1, 1, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false });
  private readonly down: StorageTexture[] = [];
  private readonly up: StorageTexture[] = [];
  private readonly nodes: any[] = [];
  private readonly sizes: number[][] = [];
  private readonly state = new StorageBufferAttribute(new Float32Array(4), 4);
  private readonly meterNode;
  private readonly seconds = uniform(-1);
  private readonly frame = uniform(0);
  private readonly least = uniform(LEAST_EXPOSURE);
  private readonly screen: QuadMesh;
  /** In place of it while a warp jump runs. */
  private readonly warped: QuadMesh;
  private readonly view = uniform(new Vector4());
  private readonly tube = uniform(new Vector4());
  private readonly swell = uniform(0);
  private readonly lens = uniform(new Vector4());
  private warping = false;
  /** The player's own change to the adapted exposure, as a factor. */
  readonly compensation = uniform(1);
  /** What the surroundings take of it: below 1 closes the eye further than what is in view would. */
  readonly shade = uniform(1);
  /** No adapting, while the picture is held still. */
  held = false;

  constructor(private readonly renderer: WebGPURenderer) {
    const pixel = vec2(globalId.xy);
    for (let i = 0; i < LEVELS; i++) {
      this.down.push(storageTexture());
      const source = texture(i ? this.down[i - 1] : this.target.texture);
      this.nodes.push(Fn(() => {
        textureStore(this.down[i], uvec2(globalId.xy), shrink({ source, s: sampler(source), pixel, first: i ? 0 : 1 }));
      })().computeKernel([8, 8]));
      this.sizes.push([1, 1, 1]);
    }
    for (let i = LEVELS - 2; i >= 0; i--) {
      this.up[i] = storageTexture();
      const small = texture(i === LEVELS - 2 ? this.down[LEVELS - 1] : this.up[i + 1]);
      this.nodes.push(Fn(() => {
        textureStore(this.up[i], uvec2(globalId.xy), spread({ small, here: texture(this.down[i]), s: sampler(small), pixel, reach: SPREAD }));
      })().computeKernel([8, 8]));
      this.sizes.push([1, 1, 1]);
    }
    const state = storage(this.state, 'vec4');
    this.meterNode = Fn(() => {
      const at = state.element(uint(0));
      at.assign(meter({ source: texture(this.down[LEVELS - 1]), before: at, seconds: this.seconds, least: this.least }) as unknown as Node<'vec4'>);
    })().compute(1, [1]);

    const at = screenCoordinate.xy;
    const exposure = storage(this.state, 'vec4').toReadOnly().element(uint(0)).x.mul(this.compensation).mul(this.shade);
    const quad = (light: unknown, glow: unknown, strength: number) => {
      const material = new MeshBasicNodeMaterial();
      material.colorNode = develop({ light, glow, exposure, strength, pixel: at, frame: float(this.frame) } as never) as unknown as Node<'vec3'>;
      return new QuadMesh(material);
    };
    this.screen = quad(textureLoad(this.target.texture, at.toIVec2()), texture(this.up[0], screenUV), GLOW);
    const source = texture(this.target.texture);
    // Its light has the glow in it already.
    this.warped = quad(warpLight({
      source, glow: texture(this.up[0]), s: sampler(source), pixel: at, strength: float(GLOW), exposure, frame: float(this.frame),
      view: this.view, tube: this.tube, lens: this.lens, swell: this.swell,
    }), vec4(0), 0);
  }

  /** Draws as a warp jump until called with nothing. */
  warp(look: WarpLook | undefined): void {
    this.warping = !!look;
    if (!look) return;
    this.view.value.set(look.inner, look.outer, look.picture, look.edge);
    this.tube.value.set(look.tunnel, look.open, look.length, look.travel);
    this.lens.value.set(look.bulge, look.ring, look.ripple, look.fringe);
    this.swell.value = look.swell;
    this.frame.value++; // the noise goes on while only this is drawn
  }

  resize(width: number, height: number): void {
    this.target.setSize(width, height);
    for (let i = 0, w = width, h = height; i < LEVELS; i++) {
      w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
      this.down[i].setSize(w, h, 1);
      this.up[i]?.setSize(w, h, 1);
      this.sizes[i] = [Math.ceil(w / 8), Math.ceil(h / 8), 1];
      if (i < LEVELS - 1) this.sizes[2 * LEVELS - 2 - i] = this.sizes[i];
    }
  }

  /** As Layer.prepare. */
  prepare(): Promise<unknown> {
    return Promise.all([
      this.renderer.compileComputeAsync([...this.nodes, this.meterNode]),
      compileQuad(this.renderer, this.screen),
      compileQuad(this.renderer, this.warped),
    ]);
  }

  /** seconds since the last frame, or negative to adapt at once after a cut. */
  measure(seconds: number, least = LEAST_EXPOSURE): void {
    this.seconds.value = seconds;
    this.least.value = least;
    this.frame.value++;
    this.nodes.forEach((node, i) => this.renderer.compute(node, this.sizes[i]));
    if (!this.held) this.renderer.compute(this.meterNode);
  }

  draw(): void { (this.warping ? this.warped : this.screen).render(this.renderer); }

  /** Exposure, average light, light of the bright parts, and the exposure being approached. */
  async reading(): Promise<number[]> { return [...new Float32Array(await this.renderer.getArrayBufferAsync(this.state))]; }
}
