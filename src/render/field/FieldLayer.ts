import {
  BufferGeometry, CustomBlending, DoubleSide, Float32BufferAttribute, Mesh, MeshBasicNodeMaterial, OneFactor, OrthographicCamera, Uint32BufferAttribute,
  Vector3, Vector4, ZeroFactor, type Node, type RenderTarget, type WebGPURenderer,
} from 'three/webgpu';
import { attribute, Fn, length, texture, uniform, varying, varyingProperty } from 'three/tsl';
import { tableSampler } from '../floatTables';
import { displacement } from '../../space/frames';
import { horizonRadiusMetres } from '../../physics/orbits';
import { scale } from '../../space/vec3';
import { smooth } from '../../space/smooth';
import { fieldLines, GONE_BEYOND, neutronBeside, SHOWN_WITHIN } from '../../world/magneticField';
import { inHorizons, magneticPole, turnedBy } from '../../world/neutronStars';
import type { Lens } from '../blackhole/lightTable';
import type { Camera } from '../Camera';
import type { Layer, Moment, Presence, RunPass } from '../Layer';
import { fieldCorner, fieldLight, readFieldShows } from './field.wgsl';

/** Seconds to fade in or out. */
const FADE = 1;
/** Drawn pixels: the thread's width at one window pixel each, and the ribbon's half width in threads. */
const THREAD = 0.95, WIDE = 7;
/** Light of a line: far below the surface's, so that the star stays the thing seen. */
const LIGHT = 0.26;

/** Every line as one ribbon of triangles. */
function ribbons(): BufferGeometry {
  const points: number[] = [], before: number[] = [], after: number[] = [], look: number[] = [], index: number[] = [];
  for (const line of fieldLines()) {
    const last = line.points.length - 1, first = points.length / 3;
    line.points.forEach((point, i) => {
      for (const side of [-1, 1]) {
        points.push(...point);
        before.push(...line.points[Math.max(0, i - 1)]);
        after.push(...line.points[Math.min(last, i + 1)]);
        look.push(side, line.light[i]);
      }
      if (i < last) {
        const a = first + 2 * i;
        index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
      }
    });
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
  geometry.setAttribute('before', new Float32BufferAttribute(before, 3));
  geometry.setAttribute('after', new Float32BufferAttribute(after, 3));
  geometry.setAttribute('look', new Float32BufferAttribute(look, 2));
  geometry.setIndex(new Uint32BufferAttribute(index, 1));
  return geometry;
}

/**
 * The magnetic field lines of the neutron star beside the camera, when the player asks for them. They are drawn over its
 * ball and sky, their light bent round it. Nothing is drawn, and nothing costs, while they are off.
 */
export class FieldLayer implements Layer {
  /** What the player asked for. */
  on = false;
  private readonly eye = uniform(new Vector3());
  private readonly ball = uniform(2);
  private readonly pole = uniform(new Vector3(1, 0, 0));
  private readonly spin = uniform(new Vector4(0, 1, 0, 0));
  private readonly half = uniform(1);
  private readonly core = uniform(1);
  private readonly strength = uniform(0);
  private readonly mesh: Mesh;
  /** Three.js wants one, though the shader places the lines itself. */
  private readonly unused = new OrthographicCamera();
  /** How far the lines have faded in, 0..1. */
  private shown = 0;

  constructor(private readonly renderer: WebGPURenderer, camera: Camera, lens: Lens) {
    const material = new MeshBasicNodeMaterial({
      transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor,
      blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor, depthTest: false, depthWrite: false,
      side: DoubleSide, // a ribbon turns either way as the line bends on screen
    });
    const lut = texture(lens.table), look = attribute<'vec2'>('look', 'vec2'), point = attribute<'vec3'>('position', 'vec3');
    const { now: { right, up, forward }, scale: view, size } = camera;
    const shows = varyingProperty('float', 'fieldShows');
    material.vertexNode = Fn(() => {
      const corner = (fieldCorner({
        lut, s: tableSampler(lut), point, before: attribute<'vec3'>('before', 'vec3'), after: attribute<'vec3'>('after', 'vec3'),
        side: look.x, eye: this.eye, ball: this.ball, pole: this.pole, spin: this.spin, right, up, forward, scale: view, size,
        half: this.half,
      }) as unknown as Node<'vec4'>).toVar();
      // Read once the corner is placed, which sets it.
      shows.assign(readFieldShows() as unknown as Node<'float'>);
      return corner;
    })();
    material.colorNode = fieldLight({
      across: varying(look.x.mul(this.half)), core: this.core, out: varying(length(point)),
      strength: shows.mul(varying(look.y)).mul(this.strength),
    }) as unknown as Node<'vec3'>;
    this.mesh = new Mesh(ribbons(), material);
    this.mesh.frustumCulled = false;
  }

  /** Whether lines are in sight round this place, so that the label says what they are. */
  drawnRound(place: Moment['places'][number] | undefined): boolean {
    return this.on && this.shown > 0 && !!place?.neutronStar;
  }

  resize(_most: number, density: number): void {
    this.core.value = THREAD * Math.min(2, Math.max(1, density));
    this.half.value = WIDE * this.core.value;
  }

  prepare(target: RenderTarget): Promise<unknown> {
    this.renderer.setRenderTarget(target);
    const built = this.renderer.compileAsync(this.mesh, this.unused);
    this.renderer.setRenderTarget(null);
    return built;
  }

  /** Once all layers are prepared: drawn once, with no light, so that the first switch finds everything in place. */
  warm(target: RenderTarget): void {
    this.render(target);
    this.renderer.setRenderTarget(null);
  }

  update({ pose, places, seconds, step, snap }: Moment): Presence {
    const beside = neutronBeside(places, pose.position);
    const wanted = this.on && beside ? 1 : 0;
    // At once after a jump and for pictures.
    this.shown = step < 0 || snap ? wanted : this.shown + Math.sign(wanted - this.shown) * Math.min(Math.abs(wanted - this.shown), step / FADE);
    const star = beside?.place.neutronStar;
    if (!this.shown || !star) {
      this.strength.value = 0;
      return 'rest';
    }
    const { place, distance } = beside;
    const eased = this.shown * this.shown * (3 - 2 * this.shown);
    const near = 1 - smooth(Math.log(SHOWN_WITHIN), Math.log(GONE_BEYOND), Math.log(distance));
    this.strength.value = LIGHT * eased * near;
    const horizon = horizonRadiusMetres(star.solarMasses);
    this.eye.value.set(...scale(displacement(place.position, pose.position), 1 / horizon));
    this.ball.value = inHorizons(star);
    this.pole.value.set(...magneticPole(star));
    this.spin.value.set(...star.axis, turnedBy(star, seconds));
    return 'show';
  }

  private render(target: RenderTarget): void {
    const { renderer } = this, { autoClear } = renderer;
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    renderer.render(this.mesh, this.unused);
    renderer.autoClear = autoClear;
  }

  draw(target: RenderTarget, pass: RunPass): void {
    pass('field lines', () => this.render(target));
  }
}
