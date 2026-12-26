import { wgsl, wgslFn } from 'three/tsl';
import { common } from './common.wgsl';
import { wgslNumber } from './inputs';
import { starLooks } from './star.wgsl';
import { STARLIGHT } from './visible';

/**
 * A ball of radius 1 drawn out to a point at tip * axis (more than 1): the hull of the ball and the point, which is all
 * the balls of radius 1 - s with their middles at s * tip * axis. eye: from the ball's middle. Returns the point where
 * the ray meets it, or where it passes nearest (xyz), and how far outside the ray passes (w).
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
  var point = s * tip * axis + (1.0 - s) * out / max(length(out), 1e-6);
  if (miss >= 0.0) { return vec4f(point, miss); }
  var nearest = 1e30;
  let b = dot(eye, ray);
  let inside = b * b - dot(eye, eye) + 1.0;
  if (inside > 0.0) {
    let t = -b - sqrt(inside);
    let p = eye + ray * t;
    if (t > 0.0 && dot(p, axis) <= 1.0 / tip) { nearest = t; point = p; }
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
        nearest = t;
        point = p;
      }
    }
  }
  return vec4f(point, miss);
}`);

/** The outward normal at a point of the teardrop. */
const teardropNormal = wgsl(/* wgsl */ `
fn teardropNormal(p: vec3f, axis: vec3f, tip: f32) -> vec3f {
  let x = dot(p, axis);
  if (x <= 1.0 / tip) { return p / max(length(p), 1e-6); }
  let radial = p - axis * x;
  return radial / max(length(radial), 1e-6) * sqrt(1.0 - 1.0 / (tip * tip)) + axis / tip;
}`);

/**
 * The surface of a star drawn out to a point: mottled, grained and dimmer and deeper in colour at the edge. t: the point,
 * turning with the pair. g: the size of a pixel there. shade: 1 keeps the edge as bright as the middle.
 */
const dropSurface = wgsl(/* wgsl */ `
fn dropDeep(c: vec3f) -> vec3f { return pow(c / max(max(c.r, c.g), max(c.b, 1e-3)), vec3f(3.2)); }

fn dropSurface(noise: texture_3d<f32>, s: sampler, t: vec3f, g: f32, facing: f32, shade: f32, tint: vec3f) -> vec3f {
  let broad = detail(noise, s, t * 0.7 + tint * 0.7, 0.7 * g);
  let q = TURN * t + broad.xyz * 0.18;
  let mid = detail(noise, s, q * 1.9 + 0.31, 1.9 * g);
  let grain = detail(noise, s, TURN * q * 6.5 + 0.67, 6.5 * g);
  let spots = 1.0 - 0.35 * smoothstep(0.06, 0.2, broad.w);
  let cells = clamp(1.0 + 0.9 * mid.x + 1.5 * grain.y + 0.9 * grain.x, 0.45, 1.7) * spots;
  // Bright cells are paler, dark lanes keep the colour.
  let cell = mix(tint, vec3f(1.0), 0.28 * smoothstep(1.05, 1.6, cells));
  let f = max(facing, shade);
  return cell * mix(tint, vec3f(1.0), pow(f, 0.6)) * (0.22 + 0.6 * pow(f, 0.9)) * cells;
}`, [common]);

/**
 * A white dwarf: a smooth ball with none of a star's grains. See Body.dwarf for light (shine and heated) and stretch.
 * sun: the way to the star that heats it, along which it is also drawn out, or to a point if tip is above 1: then it is
 * a larger star, and has a surface that turns with the two (pole: the orbit's). With a tip, stretch is Body.dwarf.joined.
 */
export const dwarf = wgslFn(/* wgsl */ `
fn dwarfLight(
  noise: texture_3d<f32>, s: sampler, ray: vec3f, forward: vec3f, toward: vec3f, sun: vec3f, pole: vec3f, colour: vec3f,
  ball: vec4f, pixelAngle: f32, light: vec2f, stretch: f32, tip: f32, hot: vec4f,
) -> vec4f {
  let angle = atan2(length(cross(ray, toward)), dot(ray, toward));
  var glow = starAir(angle, ball.x, colour) * 2.5 * light.x;
  var point = vec3f(0.0);
  var normal: vec3f;
  var cover: f32;
  var pointed = 0.0; // towards the tip, if it has one
  var join = 0.0; // near a tip that touches another
  if (tip > 1.0) {
    let eye = -toward * ball.x;
    let drop = teardrop(eye, ray, sun, tip);
    point = drop.xyz;
    normal = teardropNormal(point, sun, tip);
    cover = clamp(0.5 - drop.w / (pixelAngle * ball.x), 0.0, 1.0);
    // The air takes the colour of the surface.
    glow = starAir(angle, ball.x, dropDeep(colour)) * 2.5 * (light.x + 0.5 * light.y);
    let out = dot(point, sun);
    let apart = abs(stretch);
    if (apart > 0.0) {
      // Two that touch: each is drawn up to where they are equally thick, and there they look the same.
      let meet = 0.5 * (tip * (2.0 - apart) + apart);
      cover *= 1.0 - smoothstep(meet + 0.01, meet + 0.04, out);
      join = smoothstep(meet - 0.8, meet, out);
      glow *= 1.0 - smoothstep(meet - 0.3, meet + 0.3, dot(eye + ray * max(-dot(eye, ray), 0.0), sun));
    } else {
      pointed = smoothstep(1.0 / tip, tip, out);
    }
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
  if (tip > 1.0) {
    // One frame and one size for two that touch, from the point half way, so that the grain runs across the neck.
    var q = point;
    var turned = sun;
    var g = pixelAngle * ball.x / pow(max(facing, 0.08), 0.7);
    if (stretch != 0.0) {
      let apart = abs(stretch);
      q = 2.0 * point / apart - sun;
      g *= 2.0 / apart;
      turned = sun * sign(stretch);
    }
    let t = vec3f(dot(q, turned), dot(q, pole), dot(q, cross(turned, pole)));
    let deep = mix(dropDeep(colour), dropDeep(hot.rgb), heat);
    let look = dropSurface(noise, s, t, g, facing, join, deep) * (light.x + light.y * heat) * ${wgslNumber(STARLIGHT)};
    return vec4f(mix(glow, look, cover), cover) * ball.z;
  }
  // Bands of latitude, if any. Gone before they are closer than pixels, or they would shimmer.
  let seen = 1.0 - smoothstep(0.02, 0.07, pixelAngle * ball.x);
  let bands = 1.0 + hot.w * 0.6 * seen * sin(normal.y * 13.0 + 1.8 * sin(normal.y * 29.0));
  // The edge is a little dimmer.
  let surface = tint * (0.3 + 0.7 * facing) * (light.x + light.y * heat) * bands * ${wgslNumber(STARLIGHT)};
  return vec4f(mix(glow, surface, cover), cover) * ball.z;
}`, [common, starLooks, teardrop, teardropNormal, dropSurface]);
