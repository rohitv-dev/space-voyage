import {
  AdditiveBlending, BufferGeometry, Float32BufferAttribute, FloatType, HalfFloatType, IndirectStorageBufferAttribute,
  Mesh, MeshBasicNodeMaterial, OrthographicCamera, RenderTarget, RGBAFormat, StorageBufferAttribute, StorageTexture, Vector2,
  type Node, type Texture, type WebGPURenderer,
} from 'three/webgpu';
import {
  Fn, If, atomicAdd, atomicStore, cos, exp, float, globalId, instanceIndex, sampler, sin, storage, texture, textureStore,
  uint, uniform, uvec2, varying, vec2, vec4, vertexIndex,
} from 'three/tsl';
import type { Stars } from '../../world/stars';
import { LENS_SIZE, lensEntry, placeStar, readStarLight } from './sky.wgsl';

/** Nodes shared with the black hole: its lookup table, the noise and the camera. */
export interface SkyInputs {
  readonly lut: any; readonly noise: any;
  readonly eye: any; readonly right: any; readonly up: any; readonly forward: any; readonly scale: any;
}

/** Most star images that can be on screen at once. */
const MOST = 60000;
const REACH = 3; // sprite half-width, in standard deviations

/**
 * Draws stars whose light the hole has bent. Compute refreshes the lens map, places every star and keeps
 * only the visible ones; the card then draws exactly that many.
 */
export class StarField {
  /** Light-years per horizon radius. */
  readonly unit = uniform(1);
  private readonly target = new RenderTarget(1, 1, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false });
  private readonly size = uniform(new Vector2(1, 1));
  private readonly density = uniform(1);
  private readonly lensNode;
  private readonly clearNode;
  private readonly placeNode;
  private readonly mesh: Mesh;
  private readonly camera = new OrthographicCamera();

  constructor(private readonly renderer: WebGPURenderer, stars: Stars, inputs: SkyInputs) {
    const { lut, noise, eye, right, up, forward, scale } = inputs;

    const lensTexture = new StorageTexture(LENS_SIZE, 1);
    lensTexture.type = FloatType;
    lensTexture.generateMipmaps = false;
    this.lensNode = Fn(() => {
      textureStore(lensTexture, uvec2(globalId.x, 0), lensEntry({
        lut, s: sampler(lut), index: float(globalId.x), distance: eye.length(),
      })).toWriteOnly();
    })().compute([LENS_SIZE / 64, 1, 1], [64, 1, 1]);

    const source = storage(new StorageBufferAttribute(stars.data, 4), 'vec4').toReadOnly();
    const spots = new StorageBufferAttribute(new Float32Array(MOST * 4), 4);
    const lights = new StorageBufferAttribute(new Float32Array(MOST * 4), 4);
    const draw = new IndirectStorageBufferAttribute(new Uint32Array([6, 0, 0, 0]), 1);
    const counter = storage(draw, 'uint').toAtomic();
    this.clearNode = Fn(() => { atomicStore(counter.element(uint(1)), uint(0)); })().compute(1);

    const lens = texture(lensTexture);
    this.placeNode = Fn(() => {
      const star = source.element(instanceIndex.div(uint(2)));
      const spot = (placeStar({
        lens, lensSampler: sampler(lens), noise, noiseSampler: sampler(noise), star, seed: float(instanceIndex.div(uint(2))),
        second: float(instanceIndex.mod(uint(2))), eye, unit: this.unit, right, up, forward, scale, density: this.density,
      }) as unknown as Node<'vec4'>).toVar();
      If(spot.z.greaterThan(0), () => {
        const slot = atomicAdd(counter.element(uint(1)), uint(1)).toVar();
        If(slot.lessThan(uint(MOST)), () => {
          storage(spots, 'vec4').element(slot).assign(spot);
          storage(lights, 'vec4').element(slot).assign(readStarLight() as unknown as Node<'vec4'>);
        });
      });
    })().compute(stars.count * 2);

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(18), 3));
    geometry.setIndirect(draw);
    const material = new MeshBasicNodeMaterial({ transparent: true, blending: AdditiveBlending, depthTest: false, depthWrite: false });
    const spot = storage(spots, 'vec4').toReadOnly().element(instanceIndex);
    const light = storage(lights, 'vec4').toReadOnly().element(instanceIndex);
    // Two triangles from the vertex number.
    const corner = vec2(
      float(vertexIndex.equal(uint(1)).or(vertexIndex.equal(uint(2))).or(vertexIndex.equal(uint(4)))),
      float(vertexIndex.equal(uint(2)).or(vertexIndex.equal(uint(4))).or(vertexIndex.equal(uint(5)))),
    ).mul(2).sub(1).mul(REACH);
    const stretched = corner.mul(spot.zw);
    const turn = light.w;
    const pixels = vec2(
      stretched.x.mul(cos(turn)).sub(stretched.y.mul(sin(turn))),
      stretched.x.mul(sin(turn)).add(stretched.y.mul(cos(turn))),
    );
    // Slots past the limit were never written, so their size is stale: hide them.
    const kept = float(instanceIndex.lessThan(uint(MOST)));
    material.vertexNode = vec4(spot.xy.add(pixels.mul(2).div(this.size)).mul(kept), 0, 1);
    const place = varying(corner);
    material.colorNode = varying(light.xyz).mul(exp(place.dot(place).mul(-0.5)));
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
  }

  /** Light of the stars, in the same units as the disc. */
  get image(): Texture { return this.target.texture; }

  /** density: drawn pixels per window pixel, along one side. */
  resize(width: number, height: number, density: number): void {
    this.density.value = Math.min(4, density * density);
    this.target.setSize(width, height);
    this.size.value.set(width, height);
  }

  async prepare(): Promise<void> {
    this.renderer.setRenderTarget(this.target);
    await this.renderer.compileAsync(this.mesh, this.camera);
    this.renderer.setRenderTarget(null);
  }

  place(): void { this.renderer.compute([this.lensNode, this.clearNode, this.placeNode]); }

  draw(): void {
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(this.mesh, this.camera);
    this.renderer.setRenderTarget(null);
  }
}
