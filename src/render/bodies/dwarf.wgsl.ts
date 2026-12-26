import { wgsl, wgslFn } from 'three/tsl';
import { common } from './common.wgsl';
import { wgslNumber } from './inputs';
import { starLooks } from './star.wgsl';
import { STARLIGHT } from './visible';

/**
 * A ball of radius 1 drawn out to a point at tip * axis (more than 1): the hull of the ball and the point, which is all
 * the balls of radius 1 - s with their middles at s * tip * axis. eye: from the ball's middle. Returns the outward
 * normal where the ray meets it, or where it passes nearest (xyz), and how far outside the ray passes (w).
 */
const teardrop = wgsl(/* wgsl */ `
fn teardrop(eye: vec3f, ray: vec3f, axis: vec3f, tip: f32) -> vec4f {
  let v = tip * (axis - ray * dot(axis, ray));
  let u = eye - ray * dot(eye, ray);
  let m = length(v);
  var s = 0.0;
  if (m > 1.0) {
    let along = dot(u, v) / m;
    let off = length(u - v * (along / m));
    s = clamp((along - off / sqrt(m * m - 1.0)) / m, 0.0, 1.0);
  }
  let out = u - s * v;
  let miss = length(out) - (1.0 - s);
  // Wholly behind the camera.
  if (dot(s * tip * axis - eye, ray) <= 0.0) { return vec4f(0.0, 0.0, 1.0, 1e9); }
  if (miss >= 0.0) { return vec4f(out / max(length(out), 1e-6), miss); }
  var nearest = 1e30;
  var normal = out / max(length(out), 1e-6);
  let b = dot(eye, ray);
  let inside = b * b - dot(eye, eye) + 1.0;
  if (inside > 0.0) {
    let t = -b - sqrt(inside);
    let p = eye + ray * t;
    if (t > 0.0 && dot(p, axis) <= 1.0 / tip) { nearest = t; normal = p; }
  }
  // The pointed side, a cone that touches the ball all round.
  let k = 1.0 - 1.0 / (tip * tip);
  let q = eye - tip * axis;
  let da = dot(ray, axis);
  let qa = dot(q, axis);
  let a = da * da - k;
  let half = qa * da - k * dot(q, ray);
  let under = half * half - a * (qa * qa - k * dot(q, q));
  if (under > 0.0 && abs(a) > 1e-6) {
    for (var i = 0; i < 2; i++) {
      let t = (-half + select(-1.0, 1.0, i == 1) * sqrt(under)) / a;
      let p = eye + ray * t;
      let x = dot(p, axis);
      if (t > 0.0 && t < nearest && x >= 1.0 / tip && x <= tip) {
        let radial = p - axis * x;
        nearest = t;
        normal = radial / max(length(radial), 1e-6) * sqrt(k) + axis / tip;
      }
    }
  }
  return vec4f(normal, miss);
}`);

/**
 * A white dwarf: a smooth ball with none of a star's grains. See Body.dwarf for light (shine and heated) and stretch.
 * sun: the way to the star that heats it, along which it is also drawn out, or to a point if tip is above 1. With a tip,
 * stretch 1 says that it touches another there.
 */
export const dwarf = wgslFn(/* wgsl */ `
fn dwarfLight(
  ray: vec3f, forward: vec3f, toward: vec3f, sun: vec3f, colour: vec3f, ball: vec4f, pixelAngle: f32, light: vec2f, stretch: f32, tip: f32, hot: vec4f,
) -> vec4f {
  let angle = atan2(length(cross(ray, toward)), dot(ray, toward));
  let glow = starAir(angle, ball.x, colour) * 2.5 * light.x;
  var normal: vec3f;
  var cover: f32;
  var pointed = 0.0; // towards the tip, if it has one
  var join = 0.0; // near a tip that touches another
  if (tip > 1.0) {
    let eye = -toward * ball.x;
    let drop = teardrop(eye, ray, sun, tip);
    normal = drop.xyz;
    cover = clamp(0.5 - drop.w / (pixelAngle * ball.x), 0.0, 1.0);
    let out = dot(eye + ray * max(-dot(eye, ray) - 1.0, 0.0), sun);
    pointed = smoothstep(1.0 / tip, tip, out);
    join = stretch * smoothstep(0.1, 0.7, out);
  } else {
    // The ray is met where the drawn-out ball is a round one.
    let pull = 1.0 / (1.0 + stretch) - 1.0;
    let eye = -toward * ball.x;
    let e = eye + sun * dot(eye, sun) * pull;
    let away = max(length(e), 1.0001);
    let m = meetBall(normalize(ray + sun * dot(ray, sun) * pull), forward, -e / away, vec4f(away, asin(1.0 / away), 0.0, 0.0), pixelAngle);
    cover = m.cover;
    normal = normalize(m.normal + sun * dot(m.normal, sun) * pull);
  }
  if (cover <= 0.0) { return vec4f(glow * ball.z, 0.0); }
  let facing = clamp(dot(normal, -ray), 0.0, 1.0);
  let heat = max(smoothstep(-0.2, 1.0, dot(normal, sun)), pointed) * step(1e-4, light.y);
  let tint = mix(colour, hot.rgb, heat);
  // Bands of latitude, if any. Gone before they are closer than pixels, or they would shimmer.
  let seen = 1.0 - smoothstep(0.02, 0.07, pixelAngle * ball.x);
  let bands = 1.0 + hot.w * 0.6 * seen * sin(normal.y * 13.0 + 1.8 * sin(normal.y * 29.0));
  // The edge is a little dimmer.
  let surface = tint * (0.3 + 0.7 * max(facing, join)) * (light.x + light.y * heat) * bands * ${wgslNumber(STARLIGHT)};
  return vec4f(mix(glow, surface, cover), cover) * ball.z;
}`, [common, starLooks, teardrop]);
