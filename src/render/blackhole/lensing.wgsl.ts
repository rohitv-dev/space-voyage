import { wgsl } from 'three/tsl';
import { TABLE_LOG_RANGE } from '../../physics/schwarzschild';
import { TABLE_HEIGHT, TABLE_WIDTH } from '../../physics/table';
import { tableSample } from '../floatTables';

/** Light bending in shaders. Lengths are in horizon radii; u = 1/r. */
export const lensing = wgsl(/* wgsl */ `
struct LightPath {
  scatter: bool,   // escapes, rather than falling in
  column: f32,     // table column, 0..1
  end: f32,        // final angle from infinity
  apsis: f32,      // largest u reached, if it escapes
}

fn tableRow(t: f32) -> f32 { return (clamp(t, 0.0, 1.0) * ${TABLE_HEIGHT - 1}.0 + 0.5) / ${TABLE_HEIGHT}.0; }

fn lightPath(lut: texture_2d<f32>, s: sampler, b: f32) -> LightPath {
  let ratio = b * b / 6.75;
  let scatter = ratio > 1.0;
  let q = min(select(ratio, 1.0 / ratio, scatter), 0.9999999);
  let l = select(-log(1.0 - q), q + 0.5 * q * q, q < 0.003);
  return pathFromLog(lut, s, scatter, l);
}

/** The path whose impact is a share exp(-l) away from critical, for rays too close to it to tell apart by impact. */
fn pathFromLog(lut: texture_2d<f32>, s: sampler, scatter: bool, l: f32) -> LightPath {
  let w = min(1.0, sqrt(l / ${TABLE_LOG_RANGE}));
  let column = (w * ${TABLE_WIDTH / 2 - 1}.0 + 0.5 + select(${TABLE_WIDTH / 2}.0, 0.0, scatter)) / ${TABLE_WIDTH}.0;
  let row = tableSample(lut, s, vec2f(column, 0.5));
  return LightPath(scatter, column, row.y, row.w);
}

fn angleAt(lut: texture_2d<f32>, s: sampler, path: LightPath, u: f32) -> f32 {
  let t = select(u, 1.0 - sqrt(max(0.0, 1.0 - u / path.apsis)), path.scatter);
  return tableSample(lut, s, vec2f(path.column, tableRow(t))).x;
}

// Angle at the camera itself. Seen side-on, the camera is at the path's closest approach, where the
// general lookup magnifies tiny table errors into a visible tear. The view angle gives it exactly.
// See distanceFromApsis in physics/schwarzschild.ts.
fn angleAtCamera(lut: texture_2d<f32>, s: sampler, path: LightPath, u: f32, cosView: f32, sinView: f32) -> f32 {
  if (!path.scatter) { return angleAt(lut, s, path, u); }
  let cotView = cosView / sinView;
  let q = max(path.apsis * (1.0 - path.apsis) + (1.0 - path.apsis) * u - u * u, 1e-4);
  let t = 1.0 - sqrt(u * u * (1.0 - u) * cotView * cotView / (q * path.apsis));
  return tableSample(lut, s, vec2f(path.column, tableRow(t))).x;
}

fn radiusAt(lut: texture_2d<f32>, s: sampler, path: LightPath, angle: f32) -> f32 {
  let a = select(angle, 2.0 * path.end - angle, path.scatter && angle > path.end);
  return tableSample(lut, s, vec2f(path.column, tableRow(a / path.end))).z;
}

/** A camera ray, split into its plane around the hole. Angles theta are measured from the camera. */
struct Ray {
  path: LightPath,
  outward: vec3f,  // unit vector from hole to camera
  across: vec3f,   // unit vector the ray turns towards
  start: f32,      // path angle at the camera
  way: f32,        // +1 when the path angle grows along the ray
  inbound: bool,
  impact: f32,
}

fn castRay(lut: texture_2d<f32>, s: sampler, uCamera: f32, outward: vec3f, across: vec3f, cosView: f32, sinView: f32) -> Ray {
  let b = sinView / (uCamera * sqrt(1.0 - uCamera));
  return castPath(lut, s, lightPath(lut, s, b), b, uCamera, outward, across, cosView, sinView);
}

fn castPath(
  lut: texture_2d<f32>, s: sampler, path: LightPath, b: f32, uCamera: f32,
  outward: vec3f, across: vec3f, cosView: f32, sinView: f32,
) -> Ray {
  let here = angleAtCamera(lut, s, path, uCamera, cosView, sinView);
  let inbound = cosView < 0.0;
  let start = select(here, 2.0 * path.end - here, path.scatter && !inbound);
  let way = select(1.0, -1.0, !path.scatter && !inbound);
  return Ray(path, outward, across, start, way, inbound, b);
}

fn aimRay(lut: texture_2d<f32>, s: sampler, eye: vec3f, ray: vec3f) -> Ray {
  let r = length(eye);
  let outward = eye / r;
  let side = cross(outward, ray);
  let sinView = max(length(side), 1e-6);
  // Straight at the hole side can be zero, which normalize() cannot take.
  let turning = cross(side, outward);
  let across = select(vec3f(0.0), normalize(turning), dot(turning, turning) > 0.0);
  return castRay(lut, s, 1.0 / r, outward, across, dot(outward, ray), sinView);
}

/** u along the ray at theta. 0 once it has escaped, 1 once it has fallen in. */
fn rayRadius(lut: texture_2d<f32>, s: sampler, ray: Ray, theta: f32) -> f32 {
  let a = ray.start + ray.way * theta;
  if (a <= 0.0 || (ray.path.scatter && a >= 2.0 * ray.path.end)) { return 0.0; }
  if (!ray.path.scatter && a >= ray.path.end) { return 1.0; }
  return radiusAt(lut, s, ray.path, a);
}

/** Largest theta the ray reaches before escaping or falling in. */
fn rayEnd(ray: Ray) -> f32 {
  if (ray.path.scatter) { return 2.0 * ray.path.end - ray.start; }
  return select(ray.start, ray.path.end - ray.start, ray.inbound);
}

fn rayDirection(ray: Ray, theta: f32) -> vec3f { return cos(theta) * ray.outward + sin(theta) * ray.across; }
`, [tableSample]);
