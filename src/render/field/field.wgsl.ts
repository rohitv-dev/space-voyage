import { wgsl, wgslFn } from 'three/tsl';
import { lensing } from '../blackhole/lensing.wgsl';
import { common } from '../bodies/common.wgsl';

/**
 * Where light from a point near a neutron star appears to come from, bent as BareHoleLayer bends everything else there.
 * Lengths are horizon radii from the star's middle. Only the first, direct image; a point that the ball hides has no
 * visibility. The same three paths as physics/ball.ts and lensing: out, in, and past the closest approach and out.
 */
const imageOf = wgsl(/* wgsl */ `
// The angle round the star, from the camera, at which the ray seen at angle a from the star's middle is at u = 1/r.
fn turnedTo(lut: texture_2d<f32>, s: sampler, a: f32, uc: f32, ur: f32, past: bool) -> f32 {
  let b = sin(a) / (uc * sqrt(1.0 - uc));
  if (b < 0.3) {
    // Nearly straight, where the table has no room left: the angle grows as the impact.
    return select(b * abs(ur - uc), 3.14159265, a > 1.5708);
  }
  let path = lightPath(lut, s, b);
  let here = angleAtCamera(lut, s, path, uc, -cos(a), sin(a));
  if (a > 1.57079633) { return here - angleAt(lut, s, path, ur); }
  let there = angleAt(lut, s, path, ur);
  if (past) { return 2.0 * path.end - there - here; }
  return there - here;
}

// The angle at which a point is seen from the middle of the star, and in w how much of it is in sight.
fn imageOf(lut: texture_2d<f32>, s: sampler, eye: vec3f, point: vec3f, ball: f32) -> vec4f {
  let rc = max(length(eye), 1.02 * ball);
  let o = normalize(eye);
  let r = max(length(point), ball);
  let p = point / length(point);
  let psi = acos(clamp(dot(o, p), -1.0, 1.0));
  let flat = p - o * dot(o, p);
  var across = normalize(cross(o, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(o.x) > 0.9)));
  if (dot(flat, flat) > 1e-10) { across = normalize(flat); }
  let uc = 1.0 / rc;
  let ur = 1.0 / r;
  let edge = ball / sqrt(1.0 - 1.0 / ball);
  // The ray that just grazes the ball.
  let graze = asin(min(edge * sqrt(1.0 - uc) / rc, 1.0));
  var seen = 0.0;
  var visible = 1.0;
  if (r >= rc) {
    // Further out than the camera: from straight away from the star round to the grazing ray.
    var low = graze;
    var high = 3.14159265;
    for (var i = 0; i < 18; i++) {
      let a = 0.5 * (low + high);
      if (turnedTo(lut, s, a, uc, ur, true) > psi) { low = a; } else { high = a; }
    }
    seen = 0.5 * (low + high);
    visible = 1.0 - smoothstep(0.0, 0.03, psi - turnedTo(lut, s, graze, uc, ur, true));
  } else {
    // Nearer than the camera: in to it, or past the closest approach and out again, which turns back at \`turn\`.
    let turn = asin(min(r / sqrt(1.0 - ur) * sqrt(1.0 - uc) / rc, 1.0));
    let most = turnedTo(lut, s, turn, uc, ur, false);
    let past = psi > most;
    var low = select(0.0, graze, past);
    var high = turn;
    for (var i = 0; i < 18; i++) {
      let a = 0.5 * (low + high);
      if ((turnedTo(lut, s, a, uc, ur, past) > psi) != past) { high = a; } else { low = a; }
    }
    seen = 0.5 * (low + high);
    if (past) { visible = 1.0 - smoothstep(0.0, 0.03, psi - turnedTo(lut, s, graze, uc, ur, true)); }
  }
  // From right behind the star light comes all round it, and one image of it would leap from side to side: such a
  // stretch of a line fades out.
  visible *= 1.0 - smoothstep(2.5, 2.95, psi);
  return vec4f(sin(seen) * across - cos(seen) * o, visible);
}`, [lensing]);

const fieldShared = wgsl('var<private> fieldShows: f32;');

/**
 * One corner of the ribbon that a line is drawn as. point, before, after: it and its neighbours along the line, in star
 * radii, the magnetic axis y. side: -1 or 1, across it. pole: the magnetic axis as the star stands at no turn, and
 * spin: the axis it turns about and how far it has turned. half: the ribbon's half width in drawn pixels.
 */
export const fieldCorner = wgslFn(/* wgsl */ `
fn fieldCorner(
  lut: texture_2d<f32>, s: sampler, point: vec3f, before: vec3f, after: vec3f, side: f32, eye: vec3f, ball: f32,
  pole: vec3f, spin: vec4f, right: vec3f, up: vec3f, forward: vec3f, scale: vec2f, size: vec2f, half: f32,
) -> vec4f {
  let x = normalize(cross(pole, spin.xyz));
  let z = cross(x, pole);
  var at = array<vec3f, 3>(before, point, after);
  // Each as the card takes it: across and up over the field of view, and in z how far ahead, negative behind.
  var clip: array<vec3f, 3>;
  var visible = 0.0;
  for (var i = 0; i < 3; i++) {
    let body = at[i];
    let world = turnAbout(body.x * x + body.y * pole + body.z * z, spin.xyz, spin.w) * ball;
    let image = imageOf(lut, s, eye, world, ball);
    clip[i] = vec3f(vec2f(dot(image.xyz, right), dot(image.xyz, up)) / scale, dot(image.xyz, forward));
    if (i == 1) { visible = image.w; }
  }
  fieldShows = visible;
  let here = clip[1];
  // The way the line runs on screen, here. The second form holds behind the camera and beside it too.
  var along: vec2f;
  if (min(here.z, min(clip[0].z, clip[2].z)) > 0.1) {
    along = (clip[2].xy / clip[2].z - clip[0].xy / clip[0].z) * size;
  } else {
    along = ((clip[2].xy - clip[0].xy) * here.z - here.xy * (clip[2].z - clip[0].z)) * size;
  }
  var normal = vec2f(0.0, 0.0);
  if (dot(along, along) > 1e-12) { normal = normalize(vec2f(-along.y, along.x)); }
  // Never divided by how far ahead it is: the card then cuts a stretch that passes behind the camera where it leaves
  // the view. The width goes by the same, so that it stays so many pixels on screen.
  return vec4f(here.xy + normal * side * half * 2.0 / size * here.z, 0.0, here.z);
}`, [imageOf, common, fieldShared]);

export const readFieldShows = wgslFn('fn readFieldShows() -> f32 { return fieldShows; }', [fieldShared]);

/**
 * The light across a line. across: drawn pixels from its middle. core: the width of its bright thread, in pixels, not
 * under one so that it does not shimmer. A wider, much fainter glow lies round it. out: how far in star radii, blue
 * near the star and violet far from it.
 */
export const fieldLight = wgslFn(/* wgsl */ `
fn fieldLight(across: f32, core: f32, out: f32, strength: f32) -> vec3f {
  let thread = exp(-across * across / (core * core));
  let glow = exp(-across * across / (16.0 * core * core));
  let colour = mix(vec3f(0.12, 0.3, 1.0), vec3f(0.42, 0.14, 1.0), smoothstep(1.0, 5.0, out));
  return colour * (thread + 0.22 * glow) * strength;
}`);
