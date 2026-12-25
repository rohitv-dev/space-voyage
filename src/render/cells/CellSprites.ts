import {
  BufferGeometry, CustomBlending, Float32BufferAttribute, IndirectStorageBufferAttribute, Mesh, MeshBasicNodeMaterial, OneFactor,
  OrthographicCamera, StorageBufferAttribute, Vector3, Vector4, ZeroFactor, type Node, type RenderTarget, type WebGPURenderer,
} from 'three/webgpu';
import {
  Fn, If, abs, atomicAdd, atomicStore, cos, dot, float, instanceIndex, sin, storage, uint, uniform, varying, vec2, vec4, vertexIndex, wgslFn,
} from 'three/tsl';
import type { Vec3 } from '../../space/vec3';
import { CELL_STRIDE, STRIDE, type ObjectStream } from '../../world/cells';
import type { Camera } from '../Camera';
import type { StandIn } from '../Layer';
import { sprite } from './streak.wgsl';

type Shader = ReturnType<typeof wgslFn>;

export interface SpriteLook {
  /** Most sprites on screen at once. */
  readonly most: number;
  /**
   * WGSL with the parameters (way: vec3f, moved: vec3f, one: vec4f, two: vec4f, size: f32, shows: f32, fadeFrom: f32, density: f32,
   * right: vec3f, up: vec3f, forward: vec3f, scale: vec2f, screen: vec2f). way leads from the camera to the object, one and
   * two are its eight numbers, size is how far it is seen (it fades out from fadeFrom to 2 times that) and shows how
   * strongly its cell shows. Returns the spot, and sets spriteLight and spriteExtra. See streak.wgsl.ts.
   */
  readonly place: Shader;
  /** WGSL with the parameters (corner: vec2f, light: vec3f, extra: vec4f). corner runs over -1..1. Returns light, a vec3f. */
  readonly shade: Shader;
  /** More parameters for place, by name. */
  readonly extras?: Readonly<Record<string, Node>>;
}

const readLight = wgslFn('fn readSpriteLight() -> vec4f { return spriteLight; }', [sprite]);
const readExtra = wgslFn('fn readSpriteExtra() -> vec4f { return spriteExtra; }', [sprite]);

/**
 * Draws the objects of a stream as soft lights. Compute places every object and keeps the visible ones; the
 * card then draws exactly that many. New cells are sent over a few at a time.
 */
export class CellSprites {
  /** How far the camera moved since the last frame, in the stream's unit. */
  private readonly moved = uniform(new Vector3());
  private readonly density = uniform(1);
  /** Up to four objects drawn exactly elsewhere, by their numbers, and how much of each is. -1 matches none. */
  private readonly taken = uniform(new Vector4(-1, -1, -1, -1));
  private readonly takenShare = uniform(new Vector4());
  private readonly objects: StorageBufferAttribute;
  private readonly cells: StorageBufferAttribute;
  private readonly clear;
  private readonly place;
  private readonly mesh: Mesh;
  /** Three.js wants one, though the shader places everything itself. */
  private readonly unused = new OrthographicCamera();

  constructor(private readonly renderer: WebGPURenderer, camera: Camera, private readonly stream: ObjectStream, look: SpriteLook) {
    this.objects = new StorageBufferAttribute(stream.data, 4);
    this.cells = new StorageBufferAttribute(stream.cells, 4);
    const objects = storage(this.objects, 'vec4').toReadOnly(), cells = storage(this.cells, 'vec4').toReadOnly();
    const made = [0, 1, 2].map(() => new StorageBufferAttribute(new Float32Array(look.most * 4), 4));
    const [spots, lights, extras] = made.map((buffer) => storage(buffer, 'vec4'));
    const draw = new IndirectStorageBufferAttribute(new Uint32Array([6, 0, 0, 0]), 1);
    const counter = storage(draw, 'uint').toAtomic();
    this.clear = Fn(() => { atomicStore(counter.element(uint(1)), uint(0)); })().compute(1);

    this.place = Fn(() => {
      const cell = instanceIndex.div(uint(stream.capacity)).mul(uint(CELL_STRIDE / 4)).toVar();
      // Numbers are whole, so this is 1 for the very object and 0 for every other.
      const same = abs(this.taken.sub(vec4(float(instanceIndex)))).min(1).oneMinus();
      const shows = cells.element(cell.add(uint(1))).x.mul(float(1).sub(dot(same, this.takenShare))).toVar();
      const one = objects.element(instanceIndex.mul(uint(STRIDE / 4))).toVar();
      If(shows.greaterThan(0).and(one.w.greaterThan(0)), () => {
        const corner = cells.element(cell).toVar();
        const spot = (look.place({
          way: corner.xyz.add(one.xyz.mul(corner.w)), moved: this.moved, one, two: objects.element(instanceIndex.mul(uint(STRIDE / 4)).add(uint(1))),
          size: cells.element(cell.add(uint(1))).y, shows, fadeFrom: cells.element(cell.add(uint(1))).z, density: this.density, ...camera.now, scale: camera.scale, screen: camera.size, ...look.extras,
        }) as unknown as Node<'vec4'>).toVar();
        If(spot.z.greaterThan(0), () => {
          const slot = atomicAdd(counter.element(uint(1)), uint(1)).toVar();
          If(slot.lessThan(uint(look.most)), () => {
            spots.element(slot).assign(spot);
            lights.element(slot).assign(readLight() as unknown as Node<'vec4'>);
            extras.element(slot).assign(readExtra() as unknown as Node<'vec4'>);
          });
        });
      });
    })().compute(stream.count * stream.capacity);

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(18), 3));
    geometry.setIndirect(draw);
    const material = new MeshBasicNodeMaterial({
      transparent: true, depthTest: false, depthWrite: false,
      // Light adds up. Alpha says how much glow may show, and stays as it is.
      blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
    });
    const [spot, light, extra] = made.map((buffer) => storage(buffer, 'vec4').toReadOnly().element(instanceIndex));
    // Two triangles from the vertex number.
    const corner = vec2(
      float(vertexIndex.equal(uint(1)).or(vertexIndex.equal(uint(2))).or(vertexIndex.equal(uint(4)))),
      float(vertexIndex.equal(uint(2)).or(vertexIndex.equal(uint(4))).or(vertexIndex.equal(uint(5)))),
    ).mul(2).sub(1);
    const stretched = corner.mul(spot.zw), turn = light.w;
    const pixels = vec2(stretched.x.mul(cos(turn)).sub(stretched.y.mul(sin(turn))), stretched.x.mul(sin(turn)).add(stretched.y.mul(cos(turn))));
    // Slots past the limit were never written, so their size is stale: hide them.
    const kept = float(instanceIndex.lessThan(uint(look.most)));
    material.vertexNode = vec4(spot.xy.add(pixels.mul(2).div(camera.size)).mul(kept), 0, 1);
    material.colorNode = look.shade({ corner: varying(corner), light: varying(light.xyz), extra: varying(extra) }) as unknown as Node<'vec3'>;
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
  }

  /** Leaves out of the sprites what is drawn exactly instead. */
  // Copied in lightsNear (tests/lightsSetup.ts): change both together.
  hide(standIns: readonly StandIn[]): void {
    this.taken.value.set(-1, -1, -1, -1);
    this.takenShare.value.set(0, 0, 0, 0);
    let used = 0;
    for (const { found, share } of standIns) {
      const number = this.stream.objectAt(found.id);
      if (number < 0 || share <= 0 || used === 4) continue;
      this.taken.value.setComponent(used, number);
      this.takenShare.value.setComponent(used++, share);
    }
  }

  resize(density: number): void { this.density.value = Math.min(4, density * density); }

  prepare(target: RenderTarget): Promise<unknown> {
    const compute = this.renderer.compileComputeAsync([this.clear, this.place]);
    this.renderer.setRenderTarget(target);
    const draw = this.renderer.compileAsync(this.mesh, this.unused);
    this.renderer.setRenderTarget(null);
    return Promise.all([compute, draw]);
  }

  /** Sends what changed to the card. moved: how far the camera travelled since the last frame. */
  update(moved: Vec3): void {
    this.moved.value.set(...moved);
    this.cells.needsUpdate = true;
    const { changed, capacity } = this.stream, each = capacity * STRIDE;
    if (!changed.length) return;
    for (const slot of changed.splice(0)) this.objects.addUpdateRange(slot * each, each);
    this.objects.needsUpdate = true;
  }

  draw(target: RenderTarget): void {
    this.renderer.compute([this.clear, this.place]);
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.mesh, this.unused);
  }
}
