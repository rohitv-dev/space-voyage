import { wgsl } from 'three/tsl';
import { volumeDepth } from '../../volume.wgsl';
import { parts } from '../parts.wgsl';
import { BALLS, PILLAR_PIECES } from '../tables';

/**
 * Form 'towers' (world/pillars.ts): pillars of dark gas, each a chain of knots made ragged by noise, whose faces towards
 * the light above and behind have golden rims and let off wisps, before a glow far behind. x is to the right and z towards
 * the Sun, so that from home they look as photographed; they stand at different depths, and part when flown among.
 */
export const towers = wgsl(/* wgsl */ `
// How far p is outside the pillars before their ragged edge, about, and which way is out. ends and balls: see tables.ts.
fn nebTowers(ends: texture_2d<f32>, balls: texture_2d<f32>, p: vec3f) -> vec4f {
  var d = 1e3;
  var out = vec3f(0.0, 1.0, 0.0);
  var i = 0;
  // The nearest that a pillar left out can be: it shortens a step no more than that pillar would.
  var left = 1e3;
  for (var k = 0; k < ${PILLAR_PIECES.length}; k++) {
    let ball = textureLoad(balls, vec2i(k, ${BALLS.pillars}), 0);
    let next = i32(textureLoad(balls, vec2i(k, ${BALLS.pillarEnds}), 0).x);
    // A pillar whose ball is further than what is already near, or too far to show here, changes nothing.
    let gap = length(p - ball.xyz) - ball.w;
    if (gap > min(d, 0.45) + 0.035) { left = min(left, gap); i = next; continue; }
    for (; i < next; i += 2) {
      let a = textureLoad(ends, vec2i(i, 0), 0);
      let b = textureLoad(ends, vec2i(i + 1, 0), 0);
      let e = b.xyz - a.xyz;
      let q = p - a.xyz;
      let t = clamp(dot(q, e) / dot(e, e), 0.0, 1.0);
      // A little flattened, so that none is a tube.
      let v = (q - e * t) * vec3f(1.0, 1.0, 1.3);
      let l = max(length(v), 1e-4);
      let s = l - mix(a.w, b.w, t);
      let h = clamp(0.5 + 0.5 * (d - s) / 0.035, 0.0, 1.0);
      if (h > 0.0) {
        out = mix(out, v / l, h);
        d = mix(d, s, h) - 0.035 * h * (1.0 - h);
      }
    }
  }
  return vec4f(out, min(d, left));
}

fn nebulaTowers(
  noise: texture_3d<f32>, s: sampler, ends: texture_2d<f32>, balls: texture_2d<f32>, p: vec3f, foot: f32, more: vec4f,
  rust: vec3f, tan: vec3f, gold: vec3f, rimmed: vec3f, seed: vec3f,
) -> NebulaGas {
  var gas = nebNothing();
  // The glow of the gas far behind them.
  let slab = abs(p.z + 1.05) - 0.25;
  let wide = (p.x * p.x + (p.y - 0.1) * (p.y - 0.1)) / 1.5;
  if (slab <= 0.0 && wide < 2.2) {
    let torn = textureSampleLevel(noise, s, p * 0.8 + seed.yzx, 0.0);
    let much = exp(-wide * 1.3) * (-slab / 0.25) * (0.3 + 0.7 * smoothstep(0.25, 0.75, torn.x)) * (1.0 - smoothstep(1.3, 2.2, wide));
    let tint = mix(rimmed * vec3f(0.65, 0.65, 1.0), rimmed, smoothstep(0.4, 0.65, torn.y));
    nebAdd(&gas, tint * (much * more.w), much * 0.5, 0.0, 0.06);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, max(slab, 0.05), 0.06);
  }

  let box = max(max(abs(p.x + 0.02) - 0.75, abs(p.y + 0.35) - 1.15), abs(p.z) - 0.95);
  if (box > 0.0) {
    nebAdd(&gas, vec3f(0.0), 0.0, box + 0.02, 0.02);
    return gas;
  }
  let near = nebTowers(ends, balls, p);
  // Their feet dissolve.
  var d = near.w + 0.3 * smoothstep(-0.8, -1.15, p.y);
  if (d > 0.13) {
    nebAdd(&gas, vec3f(0.0), 0.0, 0.7 * (d - 0.13) + 0.005, 0.014);
    return gas;
  }
  let big = textureSampleLevel(noise, s, p * vec3f(1.7, 1.1, 1.7) + seed, 0.0);
  let mid = textureSampleLevel(noise, s, p * vec3f(4.6, 3.4, 4.6) + seed.zxy + vec3f(big.y - 0.5, big.z - 0.5, 0.0) * 0.3, 0.0);
  let fine = textureSampleLevel(noise, s, p * vec3f(13.0, 9.0, 13.0) + seed.yzx + vec3f(mid.y - 0.5, 0.0, mid.z - 0.5) * 0.4, 0.0);
  let seen = nebSeen(0.035, foot);
  d += 0.09 * (big.x - 0.5) + 0.07 * (mid.x - 0.5) + 0.035 * (fine.x - 0.5) * seen;
  // How far it faces the light above and behind, and how far the Sun's side.
  let face = clamp(dot(near.xyz, vec3f(0.14, 0.93, -0.33)) * 0.8 + 0.2 + 1.4 * (mid.w - 0.5) + 0.8 * (fine.w - 0.5) * seen, 0.0, 1.0);
  let side = clamp(dot(near.xyz, vec3f(-0.49, 0.49, 0.72)) + 1.2 * (mid.y - 0.5), 0.0, 1.0);
  let dusk = rust * vec3f(0.18, 0.19, 0.45);
  if (d < 0.0) {
    let depth = smoothstep(0.0, 0.05, -d);
    var colour = mix(dusk, rust, smoothstep(0.38, 0.64, big.w) * (0.25 + 0.75 * side));
    colour = mix(colour, tan, side * smoothstep(0.45, 0.7, mid.z) * 0.6);
    colour *= 0.55 + 0.9 * mix(0.5, smoothstep(0.3, 0.7, fine.y), seen);
    colour = mix(colour, gold, 0.85 * face * face * face * (1.0 - depth) * smoothstep(0.3, 0.65, fine.z));
    colour = mix(colour, dusk, depth * 0.7);
    // Thick enough to hide what is behind: what it gives off is what is seen of its surface.
    let dense = 40.0 * smoothstep(0.0, 0.025, -d) * (0.5 + fine.z) + 4.0;
    nebAdd(&gas, colour * dense, dense, 0.0, 0.012);
  } else {
    // Wisps boiling off, the bright rim of the lit faces and a haze above them.
    let veil = (1.0 - smoothstep(0.0, 0.075, d)) * smoothstep(0.42, 0.72, mid.z + 0.5 * (fine.z - 0.5));
    let rim = exp(-(d / 0.014) * (d / 0.014)) * smoothstep(0.45, 0.9, face);
    let haze = 1.0 - smoothstep(0.0, 0.09, d);
    let dense = veil * more.x;
    let light = mix(rust, tan, side) * (dense * 0.55) + gold * (rim * more.y) + rimmed * (haze * haze * smoothstep(0.35, 0.9, face) * more.z);
    // Past the rim the haze is smooth, and takes longer steps.
    nebAdd(&gas, light, dense, 0.0, 0.012 + 0.012 * smoothstep(0.025, 0.08, d));
  }
  return gas;
}

// Young stars in and about them, too small to be found by steps: xyz where, w how bright. Below 0: one still wrapped in
// gas, which glows red. All imagined.
fn nebulaYoung(eye: vec3f, ray: vec3f, pixel: f32, through: f32) -> vec3f {
  var stars = array<vec4f, 11>(
    vec4f(-0.6, 0.45, 0.1, 1.0), vec4f(-0.13, 0.62, -0.2, 0.5), vec4f(-0.12, 0.28, -0.55, 0.8), vec4f(-0.29, 0.95, 0.2, 0.4),
    vec4f(0.28, 0.82, -0.8, 0.3), vec4f(0.45, -0.55, 0.7, 0.25), vec4f(-0.45, -0.62, 0.35, 0.3), vec4f(0.62, 0.1, -0.2, 0.25),
    vec4f(-0.1, -0.2, 0.75, 0.12), vec4f(0.17, 0.45, -0.3, 0.15), vec4f(0.18, 0.41, 0.17, -0.35),
  );
  var light = vec3f(0.0);
  for (var i = 0; i < 11; i++) {
    let star = stars[i];
    let far = max(dot(star.xyz - eye, ray), 0.0);
    let miss = length(eye + ray * far - star.xyz);
    let width = max(select(0.008, 0.02, star.w < 0.0), 2.0 * pixel * far);
    // Behind what was seen, only what gets through it.
    let hid = select(1.0, through, volumeDepth > 0.0 && far > volumeDepth);
    let spot = 1.2 * exp(-(miss / width) * (miss / width)) + 0.06 * exp(-miss / (3.0 * width));
    light += select(vec3f(1.0, 0.86, 0.74), vec3f(1.0, 0.12, 0.05), star.w < 0.0) * (abs(star.w) * spot * hid);
  }
  return light;
}`, [parts, volumeDepth]);
