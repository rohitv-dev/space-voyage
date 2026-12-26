import {
  AdditiveBlending, BufferGeometry, Float32BufferAttribute, FloatType, HalfFloatType, IndirectStorageBufferAttribute,
  Mesh, MeshBasicNodeMaterial, OrthographicCamera, RenderTarget, RGBAFormat, StorageBufferAttribute, Vector3,
  type Node, type Texture, type WebGPURenderer,
} from 'three/webgpu';
import {
  Fn, If, atomicAdd, atomicStore, cos, exp, float, globalId, instanceIndex, sampler, sin, storage, texture, texture3D, textureStore,
  uint, uniform, uvec2, varying, vec2, vec4, vertexIndex,
} from 'three/tsl';
import { tableSampler } from '../floatTables';
import type { Stars } from '../../world/stars';
import type { Lens } from '../blackhole/lightTable';
import type { Camera, Eye } from '../Camera';
import { storageTexture } from '../textures';
import { placeHomeStar, readHomeStarLight } from './homeStar.wgsl';
import { LENS_SIZE, lensEntry, placeStar, readStarLight } from './sky.wgsl';

/** Most star images that can be on screen at once. */
const MOST = 60000;
const REACH = 3; // sprite half-width, in standard deviations

/** The stars of a home around the hole, placed and lit as StarLayer draws them. */
export interface HomeStars {
  /** Eight numbers each: light-years from the hole and luminosity, then heat and how far it is seen. */
  readonly data: Float32Array<ArrayBuffer>;
  readonly capacity: number;
  /** How many of them there are. */
  count: number;
}

/**
 * Draws stars whose light the hole has bent. Compute refreshes the lens map, places every star and keeps
 * only the visible ones; the card then draws exactly that many.
 */
export class StarField {
  /** Light-years per horizon radius. */
  readonly unit = uniform(1);
  private readonly target = new RenderTarget(1, 1, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false });
  private readonly density = uniform(1);
  /** Times the light of a home's stars, all alike. */
  readonly gain = uniform(1);
  private readonly lensNode;
  private readonly clearNode;
  private readonly placeNode;
  private readonly mesh: Mesh;
  private readonly source: StorageBufferAttribute;
  private readonly count = uniform(0, 'uint');
  /** All of a home's stars are still to be sent. */
  private whole = false;
  /** The camera that the lens map was last made for. The map depends on nothing else that changes. */
  private readonly mapped = new Vector3(Number.NaN);
  /** Three.js wants one, though the shader places the stars itself. */
  private readonly unused = new OrthographicCamera();

  constructor(private readonly renderer: WebGPURenderer, private readonly shared: Camera, private readonly position: Eye, lens: Lens, private readonly stars: Stars | HomeStars) {
    const lut = texture(lens.table), noise = texture3D(lens.noise);
    const { now: { right, up, forward }, scale } = shared, eye = position.now;

    const lensTexture = storageTexture(LENS_SIZE, 1, FloatType);
    this.lensNode = Fn(() => {
      textureStore(lensTexture, uvec2(globalId.x, 0), lensEntry({
        lut, s: tableSampler(lut), index: float(globalId.x), distance: eye.length(),
      })).toWriteOnly();
    })().compute([LENS_SIZE / 64, 1, 1], [64, 1, 1]);

    const home = 'capacity' in stars;
    this.source = new StorageBufferAttribute(stars.data, 4);
    const source = storage(this.source, 'vec4').toReadOnly();
    const spots = new StorageBufferAttribute(new Float32Array(MOST * 4), 4);
    const lights = new StorageBufferAttribute(new Float32Array(MOST * 4), 4);
    const draw = new IndirectStorageBufferAttribute(new Uint32Array([6, 0, 0, 0]), 1);
    const counter = storage(draw, 'uint').toAtomic();
    this.clearNode = Fn(() => { atomicStore(counter.element(uint(1)), uint(0)); })().compute(1);

    const lensMap = texture(lensTexture);
    const keep = (spot: Node<'vec4'>, light: () => Node<'vec4'>) => If(spot.z.greaterThan(0), () => {
      const slot = atomicAdd(counter.element(uint(1)), uint(1)).toVar();
      If(slot.lessThan(uint(MOST)), () => {
        storage(spots, 'vec4').element(slot).assign(spot);
        storage(lights, 'vec4').element(slot).assign(light());
      });
    });
    const number = instanceIndex.div(uint(2)), second = float(instanceIndex.mod(uint(2)));
    this.placeNode = home ? Fn(() => {
      If(number.lessThan(this.count), () => {
        const spot = (placeHomeStar({
          lens: lensMap, lensSampler: tableSampler(lensMap), star: source.element(number.mul(uint(2))), look: source.element(number.mul(uint(2)).add(uint(1))),
          second, eye, unit: this.unit, right, up, forward, scale, density: this.density, gain: this.gain,
        }) as unknown as Node<'vec4'>).toVar();
        keep(spot, () => readHomeStarLight() as unknown as Node<'vec4'>);
      });
    })().compute(stars.capacity * 2) : Fn(() => {
      const spot = (placeStar({
        lens: lensMap, lensSampler: tableSampler(lensMap), noise, noiseSampler: sampler(noise), star: source.element(number), seed: float(number),
        second, eye, unit: this.unit, right, up, forward, scale, density: this.density,
      }) as unknown as Node<'vec4'>).toVar();
      keep(spot, () => readStarLight() as unknown as Node<'vec4'>);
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
    material.vertexNode = vec4(spot.xy.add(pixels.mul(2).div(shared.size)).mul(kept), 0, 1);
    const place = varying(corner);
    material.colorNode = varying(light.xyz).mul(exp(place.dot(place).mul(-0.5)));
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
  }

  /** Light of the stars, in the same units as the disc. */
  get image(): Texture { return this.target.texture; }

  /** Follows the camera's size. density: drawn pixels per window pixel, along one side. */
  resize(density: number): void {
    this.density.value = Math.min(4, density * density);
    this.target.setSize(this.shared.size.value.x, this.shared.size.value.y);
  }

  /** As Layer.prepare. */
  prepare(): Promise<unknown> {
    const compute = this.renderer.compileComputeAsync([this.lensNode, this.clearNode, this.placeNode]);
    this.renderer.setRenderTarget(this.target);
    const draw = this.renderer.compileAsync(this.mesh, this.unused);
    this.renderer.setRenderTarget(null);
    return Promise.all([compute, draw]);
  }

  /** Sends a home's stars again, after they changed. */
  refresh(): void {
    this.count.value = this.stars.count;
    this.source.clearUpdateRanges(); // all of it
    this.source.needsUpdate = true;
    this.whole = true;
  }

  /** Sends one number of a home's stars again. */
  changed(index: number): void {
    // A range would cut the upload still to come down to that range.
    if (!this.whole) this.source.addUpdateRange(index, 1);
    this.source.needsUpdate = true;
  }

  place(): void {
    const eye = this.position.now.value, moved = !this.mapped.equals(eye);
    this.mapped.copy(eye);
    this.renderer.compute(moved ? [this.lensNode, this.clearNode, this.placeNode] : [this.clearNode, this.placeNode]);
    this.whole = false; // the compute has sent what was waiting
  }

  draw(): void {
    const { autoClear } = this.renderer;
    this.renderer.autoClear = true;
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(this.mesh, this.unused);
    this.renderer.setRenderTarget(null);
    this.renderer.autoClear = autoClear;
  }
}
