import { wgsl, wgslFn } from 'three/tsl';
import { gas } from './gas.wgsl';
import { lensing } from './lensing.wgsl';

/** Results other than the return value, read back with the small functions below. */
const results = wgsl(/* wgsl */ `
var<private> lensedLayer: vec4f;
var<private> layerMotion: vec4f;
`);

/**
 * Finds where a patch of gas was on the previous screen, by bending its light through the previous camera.
 * The ray stays in the plane of hole, camera and gas, so this is a search over one angle.
 * Returns the position (0..1) and whether it was found.
 */
const reproject = wgsl(/* wgsl */ `
struct Camera { eye: vec3f, right: vec3f, up: vec3f, forward: vec3f, scale: vec2f }

fn toScreen(camera: Camera, ray: vec3f) -> vec3f {
  let z = dot(ray, camera.forward);
  let ndc = vec2f(dot(ray, camera.right), -dot(ray, camera.up)) / (max(z, 1e-4) * camera.scale);
  return vec3f(ndc * 0.5 + 0.5, step(1e-3, z));
}

fn previousScreen(
  lut: texture_2d<f32>, s: sampler, ray: Ray, view: f32, theta: f32, elapsed: f32, before: Camera,
) -> vec3f {
  let u = rayRadius(lut, s, ray, theta);
  if (u <= 0.0 || u >= 0.9) { return vec3f(0.0); }
  // Wind the gas back along its orbit.
  let turn = sqrt(0.5 * u * u * u) * elapsed;
  let now = rayDirection(ray, theta);
  let gasThen = vec3f(now.x * cos(turn) - now.z * sin(turn), now.y, now.x * sin(turn) + now.z * cos(turn));

  let r = length(before.eye);
  let outward = before.eye / r;
  let side = gasThen - outward * dot(outward, gasThen);
  let sideLength = length(side);
  if (sideLength < 1e-5) { return vec3f(0.0); }
  // Keep the same image: the same way round the hole, and the same number of turns.
  let sense = select(-1.0, 1.0, dot(side, ray.across) >= 0.0);
  let across = sense * side / sideLength;
  let turnPi = 6.28318531;
  let angle = sense * atan2(sideLength, dot(outward, gasThen));
  let goal = angle + turnPi * round((theta - angle) / turnPi);

  // Secant search for the view angle whose ray passes through the gas. Once the answer is found, rounding
  // errors in the table can throw the next guess far off, so steps must shrink and the best guess is kept.
  var x0 = view;
  var f0 = rayRadius(lut, s, castRay(lut, s, 1.0 / r, outward, across, cos(x0), sin(x0)), goal) - u;
  var x1 = view + 0.03 / r;
  var found = x0;
  var miss = abs(f0);
  var reach = 0.2;
  for (var i = 0; i < 4; i++) {
    let f1 = rayRadius(lut, s, castRay(lut, s, 1.0 / r, outward, across, cos(x1), sin(x1)), goal) - u;
    if (abs(f1) < miss) { miss = abs(f1); found = x1; }
    let slope = (f1 - f0) / (x1 - x0);
    if (abs(slope) < 1e-9 || miss < 2e-5 * u) { break; }
    let next = x1 - clamp(f1 / slope, -reach, reach);
    x0 = x1; f0 = f1; x1 = next;
    reach *= 0.4;
    if (abs(x1 - x0) < 1e-6) { break; }
  }
  x1 = found;
  if (abs(x1 - view) > 0.5 || x1 <= 0.0 || x1 >= 3.14159265) { return vec3f(0.0); }
  return toScreen(before, cos(x1) * outward + sin(x1) * across);
}`, [lensing]);

/**
 * Follows one camera ray through the gas. Returns the disc's direct image: light (rgb) and how much shows
 * through (a). The disc's second, lensed image and the motion of both are kept as extra results.
 * Higher images form the photon ring, which is drawn separately at full resolution.
 */
export const traceBlackHole = wgslFn(/* wgsl */ `
fn traceBlackHole(
  lut: texture_2d<f32>, lutSampler: sampler, noise: texture_3d<f32>, noiseSampler: sampler,
  eye: vec3f, direction: vec3f, disc: vec4f, look: vec4f, jitter: f32, maxSteps: f32, screen: vec2f,
  oldEye: vec3f, oldRight: vec3f, oldUp: vec3f, oldForward: vec3f, scale: vec2f,
) -> vec4f {
  let ray = aimRay(lut, lutSampler, eye, direction);
  let rc = length(eye);
  let lapse = sqrt(1.0 - 1.0 / rc);
  let path = ray.path;

  // Where the path crosses the disc's inner and outer radius.
  let angleOut = angleAt(lut, lutSampler, path, 1.0 / disc.y);
  let angleIn = angleAt(lut, lutSampler, path, 1.0 / disc.x);
  var spans = array<vec2f, 2>(vec2f(0.0), vec2f(0.0));
  if (path.scatter) {
    if (path.apsis > 1.0 / disc.y) {
      let mirror = 2.0 * path.end;
      if (path.apsis > 1.0 / disc.x) {
        spans[0] = vec2f(angleOut, angleIn) - ray.start;
        spans[1] = vec2f(mirror - angleIn, mirror - angleOut) - ray.start;
      } else { spans[0] = vec2f(angleOut, mirror - angleOut) - ray.start; }
    }
  } else if (ray.inbound) { spans[0] = vec2f(angleOut, angleIn) - ray.start; }
  else { spans[0] = ray.start - vec2f(angleIn, angleOut); }

  // Height above the disc plane along the path is tilt * sin(theta - node).
  let tilt = max(length(vec2f(ray.outward.y, ray.across.y)), 1e-6);
  let node = atan2(-ray.outward.y, ray.across.y);
  let half = asin(min(1.0, 2.6 * disc.z / tilt));
  // The first crossing ahead of the camera. It moves smoothly across the screen, so the layers have no seam.
  let ahead = node + (floor(-node / 3.14159265) + 1.0) * 3.14159265;
  // Sideways part of the path along the orbit axis, for the Doppler shift.
  let axialImpact = -ray.impact * cross(ray.outward, ray.across).y;

  var layers = array<vec4f, 2>(vec4f(0.0, 0.0, 0.0, 1.0), vec4f(0.0, 0.0, 0.0, 1.0));
  var depths = array<vec2f, 2>(vec2f(0.0), vec2f(0.0)); // sum of theta * opacity, and of opacity
  var steps = 0.0;
  var travelled = 0.0; // through gas so far
  // Window 0 is gas around the camera itself, 1 the first crossing, 2 the second. The first two share a layer.
  for (var window = 0; window < 3; window++) {
    let n = max(window - 1, 0);
    if (n == 1 && layers[0].a < 0.03) { break; }
    let crossing = ahead + f32(window - 1) * 3.14159265;
    var light = layers[n].rgb;
    var clear = layers[n].a;
    for (var i = 0; i < 2; i++) {
      let start = max(max(crossing - half, spans[i].x), 0.0);
      var theta = start;
      let last = min(crossing + half, spans[i].y);
      var first = true;
      while (theta < last && steps < 1.5 * maxSteps && clear > 0.03) {
        let u = radiusAt(lut, lutSampler, path, ray.start + ray.way * theta);
        let r = 1.0 / max(u, 1e-6);
        let profile = discProfile(r, disc);
        let thick = disc.z * r * profile;
        let pace = ray.impact * u * u * sqrt(max(1.0 - u, 0.02));
        // Steps follow the local thickness, then grow with depth so grazing rays reach the far side.
        let dl = max(0.45 * thick, 0.065 * travelled);
        // Each step stands for the stretch around it, cut off where the window ends.
        if (first) { theta += jitter * min(dl * pace, last - theta); first = false; }
        let begin = max(theta - jitter * dl * pace, start);
        let stretch = (min(theta + (1.0 - jitter) * dl * pace, last) - begin) / pace;
        let dir = rayDirection(ray, theta);
        let height = dir.y / (disc.z * profile);
        if (exp(-height * height) * discEdge(r, disc) > 0.004) {
          let closeness = 1.0 - smoothstep(0.3, 3.5, distance(dir * r, eye));
          let g = gasAt(noise, noiseSampler, dir * r, r, height, closeness, disc, look, axialImpact, lapse);
          let fade = exp(-g.density * stretch / thick);
          let opacity = clear * (1.0 - fade);
          light += opacity * g.glow;
          depths[n] += vec2f(theta, 1.0) * opacity;
          clear *= fade;
        }
        theta += dl * pace;
        travelled += dl;
        steps += 1.0;
      }
    }
    layers[n] = vec4f(light, clear);
  }

  // Motion in screen units. A huge value marks "no history".
  let before = Camera(oldEye, oldRight, oldUp, oldForward, scale);
  let view = atan2(length(cross(ray.outward, direction)), dot(ray.outward, direction));
  var motion = vec4f(9.0);
  if (depths[0].y > 1e-3) {
    let p = previousScreen(lut, lutSampler, ray, view, depths[0].x / depths[0].y, look.w, before);
    if (p.z > 0.0) { motion = vec4f(p.xy - screen, motion.zw); }
  }
  if (depths[1].y > 1e-3) {
    let p = previousScreen(lut, lutSampler, ray, view, depths[1].x / depths[1].y, look.w, before);
    if (p.z > 0.0) { motion = vec4f(motion.xy, p.xy - screen); }
  }
  lensedLayer = layers[1];
  layerMotion = motion;
  return layers[0];
}`, [lensing, gas, reproject, results]);

export const readLensedLayer = wgslFn('fn readLensedLayer() -> vec4f { return lensedLayer; }', [results]);
export const readMotion = wgslFn('fn readMotion() -> vec4f { return layerMotion; }', [results]);
