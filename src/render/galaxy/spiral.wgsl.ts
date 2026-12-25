import { wgsl } from 'three/tsl';

/**
 * The noise and arms of a spiral, for its far picture (cells/web.wgsl.ts) and its volume (galaxy.wgsl.ts). The
 * TypeScript copy is in world/spiral.ts.
 */
// galaxyHash is copied in world/spiral.ts: change both together.
export const spiralArms = wgsl(/* wgsl */ `
// A random number in 0..1 for each whole step of a flat grid.
fn galaxyHash(p: vec2f, seed: f32) -> f32 {
  let q = vec2u(vec2i(floor(p)));
  var h = (q.x * 0x8da6b343u) ^ (q.y * 0xd8163841u) ^ (u32(seed * 256.0) * 0xcb1ab31fu);
  h = (h ^ (h >> 15u)) * 0x85ebca6bu;
  h = (h ^ (h >> 13u)) * 0xc2b2ae35u;
  return f32((h ^ (h >> 16u)) & 65535u) / 65535.0;
}

// The same, joined up smoothly.
fn galaxyNoise(p: vec2f, seed: f32) -> f32 {
  let f = fract(p);
  let t = f * f * (3.0 - 2.0 * f);
  let low = mix(galaxyHash(p, seed), galaxyHash(p + vec2f(1.0, 0.0), seed), t.x);
  let high = mix(galaxyHash(p + vec2f(0.0, 1.0), seed), galaxyHash(p + vec2f(1.0, 1.0), seed), t.x);
  return mix(low, high, t.y);
}

// arm: strength, 0.375 on average. sharp: 0 where the arms are too close to tell apart. phase: whole turns at each arm,
// falling outwards. spot: the place in the disc's own axes, and flat: the same unwound.
struct Arms { arm: f32, sharp: f32, phase: f32, spot: vec2f, flat: vec2f }

// The arms of a spiral at a place in its plane, in radii. start turns p to the disc's own axes. fine: pixels per radius,
// after tilting.
fn galaxyArms(p: vec2f, start: f32, own: f32, fine: f32) -> Arms {
  let r = length(p);
  let count = 2.0 + floor(galaxyHash(vec2f(1.0, 5.0), own) * 2.999);
  let open = 1.7 + 1.2 * galaxyHash(vec2f(2.0, 9.0), own); // 1 / tan(pitch)
  let wound = log(max(r, 0.03) * 10.0) * open;
  let c0 = cos(start); let s0 = sin(start);
  let spot = vec2f(p.x * c0 - p.y * s0, p.x * s0 + p.y * c0);
  // Unwound, the arms are straight spokes, so noise taken here is drawn out along them.
  let c = cos(wound); let s = sin(wound);
  let flat = vec2f(spot.x * c + spot.y * s, spot.y * c - spot.x * s);
  let broad = galaxyNoise(flat * 3.5 + 40.0, own);
  let angle = select(0.0, atan2(flat.y, flat.x), r > 1e-4) + (broad - 0.5) * 1.9;
  let wave = 0.5 + 0.5 * cos(count * angle);
  // Pixels from one arm to the next. Arms closer than a few pixels melt into an even glow, so they cannot shimmer.
  let apart = 6.28 * r * fine / (count * open);
  let sharp = smoothstep(3.5, 10.0, apart);
  let arm = mix(0.375, wave * wave * (0.2 + 1.6 * galaxyNoise(mix(spot, flat, 0.6) * 4.0 + 90.0, own)), sharp);
  return Arms(arm, sharp, count * angle, spot, flat);
}
`);
