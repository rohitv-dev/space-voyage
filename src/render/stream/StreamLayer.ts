import {
  DataTexture, FloatType, MeshBasicNodeMaterial, QuadMesh, RGBAFormat, Vector4, type Node,
  type Data3DTexture, type RenderTarget, type WebGPURenderer,
} from 'three/webgpu';
import { sampler, screenCoordinate, texture, texture3D, uniform } from 'three/tsl';
import { horizonRadiusMetres } from '../../physics/orbits';
import { displacement } from '../../space/frames';
import { smooth } from '../../space/smooth';
import { KM } from '../../space/units';
import { add, dot, length, normalize, scale } from '../../space/vec3';
import { streamPath } from '../../world/herculesX1';
import { UP, type Place } from '../../world/types';
import { cameraRay, type Camera } from '../Camera';
import { ADDED_LIGHT } from '../addedLight';
import { bentPoint } from '../frontLens';
import { compileQuadFor } from '../compileQuad';
import type { Layer, Moment, Presence, RunPass } from '../Layer';
import { stream, STREAM_POINTS } from './stream.wgsl';

/** The stream shows as the two stars come to be this many pixels apart, fully at the second. */
const SHOWS = [8, 40] as const;
/** It lands this far out on the disc, as a share of the disc's outer radius: at its rim, as seen. */
const LANDS = 0.85;
/** It starts this far in from the star's tip, as a share of the tip's reach, and comes to its light over its first points. */
const INSIDE = 0.9, POURS = 0.14;
/** The angle from the star's tip, as seen, over which it comes to its full light. */
const ROOT = 0.08;

/** The gas that falls from HZ Herculis onto the disc of its neutron star, added over both. */
export class StreamLayer implements Layer {
  private readonly points = new DataTexture(new Float32Array(STREAM_POINTS * 8), STREAM_POINTS, 2, RGBAFormat, FloatType);
  private readonly ball = uniform(new Vector4());
  private readonly star = uniform(new Vector4());
  private readonly time = uniform(0);
  private readonly shows = uniform(0);
  private readonly screen: QuadMesh;

  /** place: a neutron star that is fed, with its companion. */
  constructor(private readonly renderer: WebGPURenderer, private readonly camera: Camera, private readonly place: Place, noise: Data3DTexture) {
    const ray = cameraRay({ screen: screenCoordinate.xy.div(camera.size), ...camera.now, scale: camera.scale });
    // Added to what is there, leaving the glow's share alone.
    const material = new MeshBasicNodeMaterial({ ...ADDED_LIGHT });
    material.outputNode = stream({
      points: texture(this.points), noise: texture3D(noise), s: sampler(texture3D(noise)), ray, pixelAngle: camera.pixelAngle, ball: this.ball, star: this.star, time: this.time, shows: this.shows,
    }) as unknown as Node<'vec4'>;
    this.screen = new QuadMesh(material);
  }

  resize(): void {}

  prepare(target: RenderTarget): Promise<unknown> {
    const quad = compileQuadFor(this.renderer, target, this.screen);
    return quad;
  }

  update({ pose, seconds }: Moment): Presence {
    const { place } = this, companion = place.companion!, fed = place.fed!, neutron = place.neutronStar!;
    const ball = scale(displacement(pose.position, place.position), 1 / KM), apart = length(ball);
    const toStar = scale(displacement(place.position, companion.position), 1 / KM);
    const pixels = length(toStar) / Math.max(apart, 1) / this.camera.pixelAngle.value;
    const shows = smooth(...SHOWS, pixels);
    this.shows.value = shows;
    if (shows <= 0) return 'rest';

    const star = scale(displacement(pose.position, companion.position), 1 / KM), radius = companion.radius / KM;
    const end = (LANDS * fed.disc.discOuter * horizonRadiusMetres(neutron.solarMasses)) / KM;
    const path = streamPath(toStar, companion.axis ?? UP, fed.axes(seconds)[1], INSIDE * radius * companion.body!.dwarf!.tip!, end, STREAM_POINTS);
    const data = this.points.image.data as Float32Array;
    // Bent round the neutron star as its disc and sky are: each point is put where it is seen.
    const horizon = horizonRadiusMetres(neutron.solarMasses) / KM, eye = scale(ball, -1 / horizon);
    // It gathers out of the star's tip, with no blunt end: over an angle as seen, since from near the neutron star the
    // far half of the path is all but one point of the screen.
    const seen = path.map(({ at }) => normalize(add(at, ball)));
    const from = (i: number) => Math.acos(Math.min(1, dot(seen[0], seen[i])));
    const gathers = Math.min(ROOT, 0.3 * from(path.length - 1));
    // It only ever rises: a later point that lines up with the tip as seen is not dimmed again.
    let risen = 0;
    path.forEach(({ at, width }, i) => {
      risen = Math.max(risen, smooth(0, gathers, from(i)));
      const bent = bentPoint(eye, scale(at, 1 / horizon));
      data.set([...add(scale(bent.at, horizon), ball), width], 4 * i);
      // The second row: how much of its light is drawn.
      data[4 * (STREAM_POINTS + i)] = bent.light * risen * smooth(0, POURS, i / (STREAM_POINTS - 1));
    });
    this.points.needsUpdate = true;
    // The ball as its bent light shows it, a little larger than it is.
    this.ball.value.set(...ball, neutron.radius / KM / Math.sqrt(1 - (horizon * KM) / neutron.radius));
    this.star.value.set(...star, radius);
    this.time.value = seconds % (20 * Math.PI);
    return 'show';
  }

  draw(target: RenderTarget, pass: RunPass): void {
    pass('stream', () => { this.renderer.setRenderTarget(target); this.screen.render(this.renderer); });
  }
}
