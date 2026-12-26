import {
  DataTexture, FloatType, MeshBasicNodeMaterial, QuadMesh, RGBAFormat, Vector4, type Node,
  type RenderTarget, type WebGPURenderer,
} from 'three/webgpu';
import { screenCoordinate, texture, uniform } from 'three/tsl';
import { horizonRadiusMetres } from '../../physics/orbits';
import { displacement } from '../../space/frames';
import { smooth } from '../../space/smooth';
import { KM } from '../../space/units';
import { add, length, scale } from '../../space/vec3';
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
/** It lands this far out on the disc, as a share of the disc's outer radius: about where the gas is last seen. */
const LANDS = 0.7;

/** The gas that falls from HZ Herculis onto the disc of its neutron star, added over both. */
export class StreamLayer implements Layer {
  private readonly points = new DataTexture(new Float32Array(STREAM_POINTS * 8), STREAM_POINTS, 2, RGBAFormat, FloatType);
  private readonly ball = uniform(new Vector4());
  private readonly star = uniform(new Vector4());
  private readonly time = uniform(0);
  private readonly shows = uniform(0);
  private readonly screen: QuadMesh;

  /** place: a neutron star that is fed, with its companion. */
  constructor(private readonly renderer: WebGPURenderer, private readonly camera: Camera, private readonly place: Place) {
    const ray = cameraRay({ screen: screenCoordinate.xy.div(camera.size), ...camera.now, scale: camera.scale });
    // Added to what is there, leaving the glow's share alone.
    const material = new MeshBasicNodeMaterial({ ...ADDED_LIGHT });
    material.outputNode = stream({
      points: texture(this.points), ray, pixelAngle: camera.pixelAngle, ball: this.ball, star: this.star, time: this.time, shows: this.shows,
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
    const path = streamPath(toStar, companion.axis ?? UP, fed.axes(seconds)[1], radius * companion.body!.dwarf!.tip!, end, STREAM_POINTS);
    const data = this.points.image.data as Float32Array;
    // Bent round the neutron star as its disc and sky are: each point is put where it is seen.
    const horizon = horizonRadiusMetres(neutron.solarMasses) / KM, eye = scale(ball, -1 / horizon);
    path.forEach(({ at, width }, i) => {
      const bent = bentPoint(eye, scale(at, 1 / horizon));
      data.set([...add(scale(bent.at, horizon), ball), width], 4 * i);
      // The second row: how much of its light is drawn.
      data[4 * (STREAM_POINTS + i)] = bent.light;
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
