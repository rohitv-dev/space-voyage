import { wgsl, wgslFn } from 'three/tsl';
import { CORONA, STARLIGHT } from './visible';
import { common } from './common.wgsl';
import { INPUTS, wgslNumber } from './inputs';

/** A star's glow and surface, which the bent sky beside a small black hole draws too (bare.wgsl.ts). */
export const starLooks = wgsl(/* wgsl */ `
// Thin gas around the star, added up along the ray: 1 at the edge of the disc seen from afar. distance: in its radii.
fn starAir(angle: f32, distance: f32, colour: vec3f) -> vec3f {
  let gas = (3.14159265 - angle) / (3.14159265 * max(distance * sin(angle), 1e-3));
  let fade = smoothstep(1.0 / ${wgslNumber(CORONA)}, 2.6 / ${wgslNumber(CORONA)}, gas);
  return colour * mix(vec3f(1.0), colour, 0.5) * 0.10 * ${wgslNumber(STARLIGHT)} * pow(clamp(gas, 0.0, 1.0), 2.6) * fade;
}

// Only Cygnus X-1's blue giant, of those shown this way.
fn starIsHot(colour: vec3f) -> bool { return colour.b > colour.r; }

// How much of the thin gas's glow a star keeps: one with a face less than others, and a hot one a little more again.
fn starGas(colour: vec3f, face: f32) -> f32 {
  return select(1.0, select(0.4, 0.55, starIsHot(colour)), face > 0.0);
}

// p: the point of the surface, along the star's own axes. g: the size of a pixel there. face: as Body.face, or 0.
fn starFace(noise: texture_3d<f32>, s: sampler, p: vec3f, facing: f32, g: f32, colour: vec3f, seed: vec3f, slow: f32, face: f32) -> vec3f {
  let drift = vec3f(0.0, slow, 0.0);
  if (face > 0.0 && starIsHot(colour)) {
    // A hot giant: cells of rising gas at two sizes, bright within and parted by darker lanes, all of low contrast.
    let bend = detail(noise, s, p * 0.5 + seed + drift, 0.5 * g);
    let t = TURN * p + bend.xyz * 0.12;
    let great = detail(noise, s, t * 3.0 + seed.yzx - drift, 3.0 * g);
    let small = detail(noise, s, TURN * t * 12.0 + seed.zxy + drift, 12.0 * g);
    let grains = smoothstep(-0.1, 0.1, small.y) + smoothstep(-0.1, 0.1, small.w) - 1.0;
    let cells = 1.0 + 0.09 * (smoothstep(-0.12, 0.12, great.x) - 0.5) * smoothstep(0.0, 0.01, abs(great.x) + abs(great.y))
      + 0.075 * grains + 0.015 * great.z + 0.015 * bend.w;
    // White-hot in the middle, and falling smoothly to a deeper blue at the edge.
    let deep = mix(vec3f(0.04, 0.11, 0.5), colour * colour, smoothstep(0.0, 0.8, facing));
    let tint = mix(deep, vec3f(0.72, 0.86, 1.0), pow(facing, 3.0));
    return tint * (0.34 + 0.6 * facing * facing) * cells * ${wgslNumber(STARLIGHT)} * 1.15 * face;
  }
  if (face > 0.0) {
    // Few, large, soft cells with smaller ones within, and an edge that is darker and deeper in colour.
    // detail has 64 cells to each unit of its point.
    let bend = detail(noise, s, p * 0.08 + seed + drift, 0.08 * g);
    let t = TURN * p + bend.xyz * 0.25;
    let great = detail(noise, s, t * 0.22 + seed.yzx - drift, 0.22 * g);
    let small = detail(noise, s, TURN * t * 0.7 + seed.zxy + drift, 0.7 * g);
    let cells = clamp(1.0 + 1.9 * great.x + 1.4 * small.y + 0.8 * bend.w, 0.5, 1.5);
    let rim = mix(vec3f(0.1, 0.2, 0.48), vec3f(1.0), pow(facing, 0.8));
    return colour * colour * rim * cells * ${wgslNumber(STARLIGHT)} * 1.15 * face;
  }
  let broad = detail(noise, s, p * 0.9 + seed + drift, 0.9 * g);
  let q = TURN * p + broad.xyz * 0.2;
  let cells = detail(noise, s, q * 4.0 + seed.yzx - drift, 4.0 * g);
  let r = TURN * q;
  let grains = detail(noise, s, r * 17.0 + seed.zxy + drift, 17.0 * g);
  let fine = detail(noise, s, q * 70.0 + seed - drift, 70.0 * g);
  let shimmer = 1.0 + 0.35 * broad.x + 0.45 * cells.x + 0.5 * grains.x + 0.5 * fine.x;
  // The edge is dimmer and warmer.
  let edge = 1.0 - vec3f(0.42, 0.56, 0.72) * (1.0 - facing);
  return colour * edge * clamp(shimmer, 0.5, 1.5) * ${wgslNumber(STARLIGHT)} * 1.15;
}`, [common]);

/** A shining disc with a soft glow around it. ball.w: slow drift of its grains, 0..1. */
export const star = wgslFn(/* wgsl */ `
fn starLight${INPUTS} {
  let m = meetBall(ray, forward, toward, ball, pixelAngle);
  // rings.x: Body.face, as a star has no rings.
  let glow = starAir(m.angle, ball.x, colour) * starGas(colour, rings.x);
  if (m.cover <= 0.0) { return vec4f(glow * ball.z, 0.0); }
  let light = starFace(noise, s, m.normal, m.facing, m.grain, colour, seed, ball.w, rings.x);
  return vec4f(mix(glow, light, m.cover), m.cover) * ball.z;
}`, [common, starLooks]);

/** A body too small to resolve: a soft point like those of StarLayer. spot: its centre in pixels. */
export const point = wgslFn(/* wgsl */ `
fn pointLight(pixel: vec2f, spot: vec2f, light: vec3f, softness: f32) -> vec4f {
  let away = pixel - spot;
  return vec4f(light * exp(-0.5 * dot(away, away) / (softness * softness)), 0.0);
}`);
