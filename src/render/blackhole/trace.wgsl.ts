import { wgsl, wgslFn } from 'three/tsl';
import { TABLE_HEIGHT, TABLE_WIDTH } from '../../physics/table';
import { TABLE_LOG_RANGE } from '../../physics/schwarzschild';

/** Reads the light-bending table. Lengths are in horizon radii; u = 1/r. */
const tableAccess = wgsl(/* wgsl */ `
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
  let w = min(1.0, sqrt(l / ${TABLE_LOG_RANGE}));
  let column = (w * ${TABLE_WIDTH / 2 - 1}.0 + 0.5 + select(${TABLE_WIDTH / 2}.0, 0.0, scatter)) / ${TABLE_WIDTH}.0;
  let row = textureSampleLevel(lut, s, vec2f(column, 0.5), 0.0);
  return LightPath(scatter, column, row.y, row.w);
}

fn angleAt(lut: texture_2d<f32>, s: sampler, path: LightPath, u: f32) -> f32 {
  let t = select(u, 1.0 - sqrt(max(0.0, 1.0 - u / path.apsis)), path.scatter);
  return textureSampleLevel(lut, s, vec2f(path.column, tableRow(t)), 0.0).x;
}

// Angle at the camera itself. Seen side-on, the camera is at the path's closest approach, where the
// general lookup magnifies tiny table errors into a visible tear. The view angle gives it exactly.
// See distanceFromApsis in physics/schwarzschild.ts.
fn angleAtCamera(lut: texture_2d<f32>, s: sampler, path: LightPath, u: f32, cosView: f32, sinView: f32) -> f32 {
  if (!path.scatter) { return angleAt(lut, s, path, u); }
  let cotView = cosView / sinView;
  let q = max(path.apsis * (1.0 - path.apsis) + (1.0 - path.apsis) * u - u * u, 1e-4);
  let t = 1.0 - sqrt(u * u * (1.0 - u) * cotView * cotView / (q * path.apsis));
  return textureSampleLevel(lut, s, vec2f(path.column, tableRow(t)), 0.0).x;
}

fn radiusAt(lut: texture_2d<f32>, s: sampler, path: LightPath, angle: f32) -> f32 {
  let a = select(angle, 2.0 * path.end - angle, path.scatter && angle > path.end);
  return textureSampleLevel(lut, s, vec2f(path.column, tableRow(a / path.end)), 0.0).z;
}`);

const gas = wgsl(/* wgsl */ `
// Deep red, orange, then peach as heat rises.
fn discColour(heat: f32) -> vec3f {
  let h = max(heat, 0.0);
  return vec3f(1.0, 0.185, 0.045) * pow(vec3f(h), vec3f(1.8, 2.7, 4.6));
}

// Long filaments that shear with the orbit, 0..1. Two copies half a cycle apart fade in and out,
// so the pattern never winds up into rings.
// Half-thickness relative to its maximum: thin near the hole, fuller further out, tapering at the rim.
fn discProfile(r: f32, disc: vec4f) -> f32 {
  let x = (r - disc.x) / (disc.y - disc.x);
  return mix(0.55, 1.0, smoothstep(0.0, 0.45, x)) * mix(1.0, 0.3, smoothstep(0.45, 1.0, x));
}

// closeness: 0 far away, 1 beside the camera, where extra fine strands appear.
fn gasDetail(noise: texture_3d<f32>, s: sampler, p: vec3f, r: f32, height: f32, time: f32, closeness: f32) -> f32 {
  let rate = sqrt(0.5 / (r * r * r));
  let turn = atan2(p.z, p.x) / 6.2831853;
  let ring = log(r);
  let cycle = 90.0;
  var sum = 0.0;
  var power = 0.0;
  for (var i = 0; i < 2; i++) {
    let phase = fract(time / cycle + 0.5 * f32(i));
    let weight = 1.0 - abs(2.0 * phase - 1.0);
    // The +0.5 gives every copy some shear from the start, so filaments always trail.
    let a = turn + rate * (phase + 0.5) * cycle / 6.2831853 + 0.31 * f32(i);
    let warp = textureSampleLevel(noise, s, vec3f(a, ring * 0.9, height * 0.07 + 0.5 * f32(i)), 0.0).z - 0.5;
    let across = ring + warp * 0.22;
    let broad = textureSampleLevel(noise, s, vec3f(a * 2.0, across * 2.6, height * 0.16), 0.0).x;
    let fine = textureSampleLevel(noise, s, vec3f(a * 3.0, across * 9.0, height * 0.4 + 0.3), 0.0).y;
    var strand = 0.55 * broad + 0.45 * fine - 0.5;
    if (closeness > 0.01) {
      let tiny = textureSampleLevel(noise, s, vec3f(a * 7.0, across * 34.0, height * 1.5), 0.0).w;
      strand += closeness * 0.6 * (tiny - 0.5);
    }
    sum += weight * strand;
    power += weight * weight;
  }
  return clamp(0.5 + 1.35 * sum / sqrt(power), 0.0, 1.0);
}`);

/**
 * Follows one camera ray. Returns light (rgb) and how much background shows through (a).
 * disc: inner radius, outer radius, thickness/radius, temperature.
 * look: brightness, Doppler strength, time, mode (0 = flat test disc, 1 = volumetric).
 */
export const traceBlackHole = wgslFn(/* wgsl */ `
fn traceBlackHole(
  lut: texture_2d<f32>, lutSampler: sampler, noise: texture_3d<f32>, noiseSampler: sampler,
  eye: vec3f, ray: vec3f, disc: vec4f, look: vec4f, jitter: f32, maxSteps: f32,
) -> vec4f {
  let rc = length(eye);
  let er = eye / rc;
  let across = cross(er, ray);
  let sinView = max(length(across), 1e-6);
  let et = normalize(cross(across, er));
  let lapse = sqrt(1.0 - 1.0 / rc);
  let b = rc * sinView / lapse;
  let inbound = dot(er, ray) < 0.0;
  let path = lightPath(lut, lutSampler, b);

  // Angle along the path is start + way * theta, where theta is measured from the camera.
  let here = angleAtCamera(lut, lutSampler, path, 1.0 / rc, dot(er, ray), sinView);
  var start = here; var way = 1.0;
  if (path.scatter && !inbound) { start = 2.0 * path.end - here; }
  if (!path.scatter && !inbound) { way = -1.0; }

  // Where the path crosses the disc's inner and outer radius.
  let angleOut = angleAt(lut, lutSampler, path, 1.0 / disc.y);
  let angleIn = angleAt(lut, lutSampler, path, 1.0 / disc.x);
  var spans = array<vec2f, 2>(vec2f(0.0), vec2f(0.0));
  if (path.scatter) {
    if (path.apsis > 1.0 / disc.y) {
      let mirror = 2.0 * path.end;
      if (path.apsis > 1.0 / disc.x) {
        spans[0] = vec2f(angleOut, angleIn) - start;
        spans[1] = vec2f(mirror - angleIn, mirror - angleOut) - start;
      } else { spans[0] = vec2f(angleOut, mirror - angleOut) - start; }
    }
  } else if (inbound) { spans[0] = vec2f(angleOut, angleIn) - start; }
  else { spans[0] = start - vec2f(angleIn, angleOut); }

  // Height above the disc plane along the path is tilt * sin(theta - node).
  let tilt = max(length(vec2f(er.y, et.y)), 1e-6);
  let node = atan2(-er.y, et.y);
  let reach = 2.6 * disc.z;
  let half = asin(min(1.0, reach / tilt));
  // Sideways part of the path along the orbit axis, for the Doppler shift.
  let axialImpact = -b * cross(er, et).y;

  var light = vec3f(0.0);
  var clear = 1.0;
  var steps = 0.0;
  var travelled = 0.0; // through gas so far
  for (var i = 0; i < 2; i++) {
    let span = vec2f(max(spans[i].x, 0.0), spans[i].y);
    if (span.y <= span.x) { continue; }
    var k = ceil((span.x - half - node) / PI_D);
    for (var n = 0; n < 5; n++) {
      let crossing = node + k * PI_D;
      k += 1.0;
      let from1 = max(crossing - half, span.x);
      let to1 = min(crossing + half, span.y);
      if (crossing - half > span.y) { break; }
      if (look.w < 0.5) {
        if (crossing < span.x || crossing > span.y) { continue; }
        let r = 1.0 / radiusAt(lut, lutSampler, path, start + way * crossing);
        let p = cos(crossing) * er + sin(crossing) * et;
        let checker = step(0.5, fract(r * 0.5)) * 0.6 + step(0.5, fract(atan2(p.z, p.x) * 12.0 / 6.2831853)) * 0.4;
        return vec4f(vec3f(0.15 + 0.5 * checker) * mix(vec3f(1.0, 0.5, 0.2), vec3f(0.3, 0.6, 1.0), step(1.5, f32(n))), 0.0);
      }
      var theta = from1;
      var first = true;
      while (theta < to1 && steps < 1.5 * maxSteps && clear > 0.01) {
        let u = radiusAt(lut, lutSampler, path, start + way * theta);
        let r = 1.0 / max(u, 1e-6);
        let profile = discProfile(r, disc);
        let thick = disc.z * r * profile;
        // Steps follow the local thickness, then grow with depth so grazing rays reach the far side.
        let pace = b * u * u * sqrt(max(1.0 - u, 0.02));
        let dl = max(0.45 * thick, 0.05 * travelled);
        if (first) { theta += jitter * dl * pace; first = false; }
        let dir = cos(theta) * er + sin(theta) * et;
        let height = dir.y / (disc.z * profile);
        let edge = smoothstep(disc.x, disc.x * 1.25, r) * (1.0 - smoothstep(disc.y * 0.4, disc.y, r));
        let slab = exp(-height * height) * edge;
        if (slab > 0.004) {
          let closeness = 1.0 - smoothstep(0.3, 3.5, distance(dir * r, eye));
          let detail = gasDetail(noise, noiseSampler, dir * r, r, height, look.z, closeness);
          let strand = smoothstep(0.27, 0.8, detail);
          // Gas thins out around the camera, so flying through the disc shows streams rather than fog.
          let density = slab * (0.5 + 2.6 * strand) * mix(1.0, 0.1, closeness) / thick;
          let rate = sqrt(0.5 / (r * r * r));
          let shift = sqrt(1.0 - 1.5 / r) / (lapse * (1.0 - rate * axialImpact));
          let heat = (0.62 + disc.w) * pow(disc.x * 1.6 / r, 1.05) * (0.14 + 1.16 * strand);
          let glow = discColour(heat * mix(1.0, shift, 0.6)) * pow(shift, look.y) * look.x * 2.2;
          let fade = exp(-density * dl);
          light += clear * (1.0 - fade) * glow;
          clear *= fade;
        }
        theta += dl * pace;
        travelled += dl;
        steps += 1.0;
      }
    }
  }
  if (!path.scatter && inbound) { clear = 0.0; }
  return vec4f(light, clear);
}`.replaceAll('PI_D', '3.14159265'), [tableAccess, gas]);
