import { wgslFn } from 'three/tsl';
import type { RenderTarget, WebGPURenderer } from 'three/webgpu';
import { FADE_OUT, GLOW, POINT, TINT } from '../../world/brightness';
import type { Space } from '../../world/space';
import type { Camera } from '../Camera';
import type { Layer, Moment, Presence, RunPass } from '../Layer';
import { CellSprites } from './CellSprites';
import { sprite } from './streak.wgsl';
import { float } from '../wgslNumber';

const colour = (value: readonly number[]) => `vec3f(${value.map(float).join(', ')})`;
const range = (value: readonly number[]) => value.map(float).join(', ');

/** Places one star. two: heat (0 orange .. 1 blue), then a number of its own. */
// Its light, width and streak are copied in tests/realStars.test.ts and tests/lightsSetup.ts (glow, lightsNear): change them together.
export const placeStar = wgslFn(/* wgsl */ `
fn placeCellStar(
  way: vec3f, moved: vec3f, one: vec4f, two: vec4f, size: f32, shows: f32, fadeFrom: f32, density: f32,
  right: vec3f, up: vec3f, forward: vec3f, scale: vec2f, screen: vec2f,
) -> vec4f {
  let nothing = vec4f(0.0);
  let d = length(way);
  let edge = 1.0 - smoothstep(fadeFrom, ${float(FADE_OUT[1])}, d / size);
  if (edge <= 0.0) { return nothing; }
  let s = streakOf(way, moved, Lookout(right, up, forward, scale, screen), 0.35 * screen.y);
  if (!s.seen) { return nothing; }

  // Compressed, as eyes do: true brightness would leave a few blinding stars and nothing else.
  // A visited star's body keeps the same light and tint: starGlow and starTint in world/imagined.ts.
  let whole = min(${float(GLOW.scale)} * pow(one.w / (d * d), ${float(GLOW.power)}), ${float(GLOW.most)}) * edge * shows;
  // The same width as widthOf in world/brightness.ts. In flight, bright ones give up what they gained as points.
  let moving = smoothstep(${range(POINT.streaking)}, s.long);
  let light = mix(whole, min(whole, ${float(POINT.streakMost)}), moving);
  let sharp = ${float(POINT.width)} + ${float(POINT.grow)} * smoothstep(${range(POINT.from)}, light)
    + ${float(POINT.bloom)} * log2(max(light / ${float(POINT.knee)}, 1.0)) * (1.0 - moving);
  let long = sqrt(sharp * sharp + s.long * s.long * 0.6);
  // Its light spreads along the streak, so speed never brightens the picture. Much is given back, though, or streaks would be too faint to see.
  let spread = light * density * 0.5 / (sharp * sharp) * pow(sharp / long, 0.45);
  if (spread < 0.0015) { return nothing; }

  let heat = two.x;
  var tint = mix(${colour(TINT.orange)}, ${colour(TINT.white)}, smoothstep(${range(TINT.toWhite)}, heat));
  tint = mix(tint, ${colour(TINT.blue)}, smoothstep(${range(TINT.toBlue)}, heat));
  spriteLight = vec4f(tint * spread, s.angle);
  let reach = ${float(POINT.reach)} * sharp;
  spriteExtra = vec4f(s.long / (s.long + reach), 0.0, 0.0, 0.0);
  return vec4f(s.middle, s.long + reach, reach);
}`, [sprite]);

/** A soft point, or a soft line when it streaks. extra.x: the share of the length that is line rather than end. */
export const shadeStar = wgslFn(/* wgsl */ `
fn shadeCellStar(corner: vec2f, light: vec3f, extra: vec4f) -> vec3f {
  let past = max(abs(corner.x) - extra.x, 0.0) / max(1.0 - extra.x, 1e-4);
  return light * exp(-4.5 * (past * past + corner.y * corner.y));
}`);

/** The stars of a galaxy, imagined and real, which streak past as the camera flies between them. */
export class StarLayer implements Layer {
  private readonly sprites: CellSprites;

  private readonly real?: CellSprites;

  constructor(renderer: WebGPURenderer, camera: Camera, private readonly space: Space) {
    const look = { place: placeStar, shade: shadeStar };
    this.sprites = new CellSprites(renderer, camera, space.stars, { ...look, most: 50000 });
    if (space.realStars) this.real = new CellSprites(renderer, camera, space.realStars.blocks, { ...look, most: 40000 });
  }

  resize(_most: number, density: number): void {
    this.sprites.resize(density);
    this.real?.resize(density);
  }

  prepare(target: RenderTarget): Promise<unknown> {
    return Promise.all([this.sprites.prepare(target), this.real?.prepare(target)]);
  }

  update({ space, visited }: Moment): Presence {
    const stars = visited.filter((one) => one.kind === 'star');
    this.sprites.update(space.starsMoved);
    this.real?.update(space.realStarsMoved);
    for (const sprites of [this.sprites, this.real]) sprites?.hide(stars); // each leaves out its own
    // Far from the home there are no imagined ones, and far from the Milky Way no real ones.
    return space.starsInReach || Math.hypot(...space.realStarsAt) < 250000 ? 'show' : 'rest';
  }

  draw(target: RenderTarget, pass: RunPass): void {
    pass('stars', () => {
      this.sprites.draw(target);
      if (this.space.realStars?.blocks.showing) this.real!.draw(target);
    });
  }
}
