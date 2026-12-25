import type { RenderTarget } from 'three/webgpu';
import type { HidingDisc } from './bodies/visible';
import type { Layer, Moment, Presence, RunPass } from './Layer';
import type { Detail } from './quality';
import type { Volume } from './Volume';

/**
 * A layer that is one volume (Volume.ts) at one place: the trail and the pulsar's cloud. Each only says when and from
 * where it shows. They share their full-size pictures (volumePictures) with each other and the jet, which is safe
 * because their places are so far apart that no two ever show together.
 */
export abstract class VolumeLayer implements Layer {
  protected abstract readonly volume: Volume;
  readonly resetWhenCovered = true;

  abstract update(moment: Moment): Presence;

  prepare(target: RenderTarget): Promise<unknown> { return this.volume.prepare(target); }
  resize(most: number): void { this.volume.resize(most); }
  setDetail(detail: Pick<Detail, 'share' | 'steps'>): void { this.volume.setDetail(detail); }
  reset(): void { this.volume.reset(); }
  hideBehind(disc: HidingDisc | undefined): void { this.volume.hide(disc); }
  draw(target: RenderTarget, pass: RunPass): void { this.volume.draw(target, pass); }
}
