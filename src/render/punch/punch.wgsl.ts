import { wgsl, wgslFn } from 'three/tsl';

/**
 * One soft lobe of a splash: a gaussian cloud, flattened or drawn out along the disc's pole, with its light along the
 * whole ray worked out exactly. eye, ray, centre: in the hole's axes (y the pole), lengths in its horizon radii.
 * size: its width and height. disc: the disc's radius, which hides most of what lies behind it.
 */
const lobe = wgsl(/* wgsl */ `
fn splashLobe(eye: vec3f, ray: vec3f, centre: vec3f, size: vec2f, disc: f32) -> f32 {
  let squeeze = vec3f(1.0 / size.x, 1.0 / size.y, 1.0 / size.x);
  let o = (eye - centre) * squeeze;
  let d = ray * squeeze;
  let dd = dot(d, d);
  let along = -dot(o, d) / dd;
  let miss = max(dot(o, o) - along * along * dd, 0.0);
  // What lies behind the camera is not seen.
  let front = smoothstep(-2.0, 2.0, along * sqrt(dd));
  // Its light across its middle is 1, whatever its size.
  var light = exp(-0.5 * miss) * front / (sqrt(dd) * size.x);
  if (eye.y * centre.y < 0.0 && abs(ray.y) > 1e-6) {
    let t = -eye.y / ray.y;
    if (t > 0.0) {
      let hide = mix(0.15, 1.0, smoothstep(0.35 * disc, disc, length(eye.xz + ray.xz * t)));
      // Faded where the disc stands level with the lobe's middle, or it would end in a hard arc.
      light *= mix(1.0, hide, smoothstep(-1.0, 1.0, (along - t) * sqrt(dd)));
    }
  }
  return light;
}`);

/**
 * What the second hole's punch through the disc throws out, on both sides of it. x, y, z: the hole's axes.
 * shape: its width, its height, how far above and below the disc its middles stand, and the disc's radius.
 */
export const splash = wgslFn(/* wgsl */ `
fn splash(ray: vec3f, x: vec3f, y: vec3f, z: vec3f, eye: vec3f, at: vec3f, shape: vec4f, light: f32) -> vec4f {
  let own = vec3f(dot(ray, x), dot(ray, y), dot(ray, z));
  let up = vec3f(0.0, shape.z, 0.0);
  let wide = splashLobe(eye, own, at + up, shape.xy, shape.w) + splashLobe(eye, own, at - up, shape.xy, shape.w);
  // A whiter heart where it went through.
  let heart = splashLobe(eye, own, at, shape.xy * 0.35, shape.w);
  return vec4f(light * (wide * vec3f(0.85, 0.9, 1.0) + heart * vec3f(1.6, 1.45, 1.2)), 0.0);
}`, [lobe]);

/**
 * A small white sun on the disc, with a wide soft glow. at: in the hole's axes and radii. It is never drawn smaller than
 * a few pixels.
 */
const sun = wgsl(/* wgsl */ `
fn punchSun(ray: vec3f, eye: vec3f, at: vec3f, pixel: f32) -> vec3f {
  let to = at - eye;
  let far = max(length(to), 1e-3);
  if (dot(ray, to) <= 0.0) { return vec3f(0.0); }
  let d = length(cross(ray, to / far)) / max(1.2 / far, 3.0 * pixel);
  let body = 4.0 * exp(-d * d * d * d);
  let halo = 0.6 * exp(-d * d / 9.0) + 0.22 * exp(-d / 4.5);
  return body * vec3f(1.0, 0.96, 0.86) + halo * vec3f(1.0, 0.72, 0.42);
}`);

/** The fires of the last two crossings (oj287.ts). light: how bright each is. */
export const fires = wgslFn(/* wgsl */ `
fn fires(ray: vec3f, x: vec3f, y: vec3f, z: vec3f, eye: vec3f, first: vec3f, second: vec3f, light: vec2f, pixel: f32) -> vec4f {
  let own = vec3f(dot(ray, x), dot(ray, y), dot(ray, z));
  return vec4f(light.x * punchSun(own, eye, first, pixel) + light.y * punchSun(own, eye, second, pixel), 0.0);
}`, [sun]);

/**
 * The second hole, as a cheap stand-in for bent light: a black disc with a thin bright ring and a faint glow round it.
 * It bends nothing behind it. toward: the way to it. radius: of the black disc, in radians.
 */
export const bead = wgslFn(/* wgsl */ `
fn bead(ray: vec3f, toward: vec3f, radius: f32, pixel: f32, shows: f32) -> vec4f {
  if (dot(ray, toward) <= 0.0) { return vec4f(0.0); }
  let away = length(cross(ray, toward));
  let soft = 0.7 * pixel;
  let dark = 1.0 - smoothstep(radius - soft, radius + soft, away);
  let off = (away - 1.18 * radius) / max(0.13 * radius, soft);
  let ring = 1.3 * exp(-off * off);
  let out = max(away - radius, 0.0) / radius;
  let glow = 0.22 * exp(-out * out / 1.6) * (1.0 - dark);
  return vec4f((ring * vec3f(1.0, 0.86, 0.66) + glow * vec3f(1.0, 0.6, 0.3)) * shows, dark * shows);
}`);
