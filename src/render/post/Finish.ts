import {
  HalfFloatType, LinearFilter, MeshBasicNodeMaterial, QuadMesh, RenderTarget, RGBAFormat, StorageBufferAttribute, StorageTexture,
  type Node, type WebGPURenderer,
} from 'three/webgpu';
import { Fn, float, globalId, sampler, screenCoordinate, screenUV, storage, texture, textureLoad, textureStore, uint, uniform, uvec2, vec2 } from 'three/tsl';
import { develop, meter, shrink, spread } from './post.wgsl';

const LEVELS = 6;
const SPREAD = 0.55; // how far the glow reaches

/** Turns the scene's light into the final picture: bloom, eye adaptation, filmic curve and dither. */
export class Finish {
  /** The scene is drawn into this. */
  readonly target = new RenderTarget(1, 1, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false });
  readonly glow = uniform(0.055);
  private readonly down: StorageTexture[] = [];
  private readonly up: StorageTexture[] = [];
  private readonly nodes: any[] = [];
  private readonly sizes: number[][] = [];
  private readonly state = new StorageBufferAttribute(new Float32Array(4), 4);
  private readonly meterNode;
  private readonly seconds = uniform(-1);
  private readonly frame = uniform(0);
  private readonly screen: QuadMesh;

  constructor(private readonly renderer: WebGPURenderer) {
    const picture = () => {
      const result = new StorageTexture(1, 1);
      result.type = HalfFloatType;
      result.minFilter = result.magFilter = LinearFilter;
      result.generateMipmaps = false;
      return result;
    };
    const pixel = vec2(globalId.xy);
    for (let i = 0; i < LEVELS; i++) {
      this.down.push(picture());
      const source = texture(i ? this.down[i - 1] : this.target.texture);
      this.nodes.push(Fn(() => {
        textureStore(this.down[i], uvec2(globalId.xy), shrink({ source, s: sampler(source), pixel, first: i ? 0 : 1 }));
      })().computeKernel([8, 8]));
      this.sizes.push([1, 1, 1]);
    }
    for (let i = LEVELS - 2; i >= 0; i--) {
      this.up[i] = picture();
      const small = texture(i === LEVELS - 2 ? this.down[LEVELS - 1] : this.up[i + 1]);
      this.nodes.push(Fn(() => {
        textureStore(this.up[i], uvec2(globalId.xy), spread({ small, here: texture(this.down[i]), s: sampler(small), pixel, reach: SPREAD }));
      })().computeKernel([8, 8]));
      this.sizes.push([1, 1, 1]);
    }
    const state = storage(this.state, 'vec4');
    this.meterNode = Fn(() => {
      const at = state.element(uint(0));
      at.assign(meter({ source: texture(this.down[LEVELS - 1]), before: at, seconds: this.seconds }) as unknown as Node<'vec4'>);
    })().compute(1, [1]);

    const material = new MeshBasicNodeMaterial();
    const at = screenCoordinate.xy;
    material.colorNode = develop({
      light: textureLoad(this.target.texture, at.toIVec2()), glow: texture(this.up[0], screenUV),
      exposure: storage(this.state, 'vec4').toReadOnly().element(uint(0)).x, strength: this.glow, pixel: at, frame: float(this.frame),
    }) as unknown as Node<'vec3'>;
    this.screen = new QuadMesh(material);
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

  async prepare(): Promise<void> { await this.renderer.compileAsync(this.screen, this.screen.camera); }

  /** seconds since the last frame, or negative to adapt at once after a cut. */
  measure(seconds: number): void {
    this.seconds.value = seconds;
    this.frame.value++;
    this.nodes.forEach((node, i) => this.renderer.compute(node, this.sizes[i]));
    this.renderer.compute(this.meterNode);
  }

  draw(): void { this.screen.render(this.renderer); }

  /** Exposure, average light, light of the bright parts, and the exposure being approached. */
  async reading(): Promise<number[]> { return [...new Float32Array(await this.renderer.getArrayBufferAsync(this.state))]; }
}
