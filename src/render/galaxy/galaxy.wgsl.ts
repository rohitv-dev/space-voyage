import { wgsl, wgslFn } from 'three/tsl';
import { BULGE_END } from '../../world/galaxyShape';

const float = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value));

/**
 * The light and dust of a galaxy at a point. Lengths are in galaxy radii, y along the axis. The arms follow
 * world/galaxyShape.ts, so that the stars placed there agree with the glow drawn here.
 * plan: arms, 1 / tan(pitch), turn, seed. build: disc length, thickness, bulge, bar.
 */
export const galaxyMatter = wgsl(/* wgsl */ `
struct Matter { light: vec3f, dust: f32 }

fn swirl(p: vec2f, angle: f32) -> vec2f {
  let c = cos(angle); let s = sin(angle);
  return vec2f(p.x * c + p.y * s, p.y * c - p.x * s);
}

// The noise repeats along its own axes. Cutting through it at a slant hides that.
const SLANT = mat3x3f(0.36, 0.48, -0.80, -0.80, 0.60, 0.0, 0.48, 0.64, 0.60);

// Noise whose detail suits the distance it is seen from: finer as the camera nears, and never finer than a pixel.
fn fittingNoise(noise: texture_3d<f32>, s: sampler, p: vec3f, finest: f32) -> vec4f {
  let level = clamp(log2(finest), 0.0, 9.0);
  let whole = floor(level);
  let a = textureSampleLevel(noise, s, p * exp2(whole) + 0.37 * whole, 0.0);
  let b = textureSampleLevel(noise, s, p * exp2(whole + 1.0) + 0.37 * (whole + 1.0), 0.0);
  // Blending two patterns flattens both, so stretch the result again.
  let t = level - whole;
  return (mix(a, b, t) - 0.5) / sqrt(t * t + (1.0 - t) * (1.0 - t)) + 0.5;
}

// apart: how far the camera is, to choose the detail.
fn matterAt(
  noise: texture_3d<f32>, s: sampler, p: vec3f, apart: f32, top: f32, plan: vec4f, build: vec4f, givesWay: f32,
) -> Matter {
  let r = length(p.xz);
  let rim = 1.0 - smoothstep(0.7, 1.05, r);
  let height = abs(p.y) / build.y;
  let wound = log(max(r, 0.02) / 0.1) * plan.y;
  // Unwound, the arms are straight spokes, so noise taken here is drawn out along them. Half unwound, it leans with them.
  let flat = swirl(p.xz, plan.z + wound);
  let lean = swirl(p.xz, plan.z + 0.45 * wound);
  let offset = plan.w * vec3f(0.731, 0.417, 0.289);
  let broad = textureSampleLevel(noise, s, vec3f(flat.x, p.y * 2.0, flat.y) * 0.9 + offset, 0.0);
  let mid = textureSampleLevel(noise, s, vec3f(lean.x, p.y * 2.0, lean.y) * 3.3 + offset.zxy + (broad.yzw - 0.5) * 0.25, 0.0);
  // Arms split and wander.
  let phase = plan.x * (atan2(flat.y, flat.x) + (broad.x - 0.5) * 2.2 + (mid.w - 0.5) * 0.7);
  let arm = pow(max(0.5 + 0.5 * cos(phase), 0.0), 1.6) * smoothstep(0.18, 0.55, broad.z + 0.25 * mid.y);
  // Dust gathers along the inner edge of each arm.
  let lane = pow(max(0.5 + 0.5 * cos(phase + 1.0), 0.0), 2.5);

  let q = SLANT * (vec3f(p.x, p.y * 1.3, p.z) + (mid.xyz - 0.5) * 0.03);
  let detail = 0.45 / max(apart, 1e-4);
  let fine = fittingNoise(noise, s, q * 4.0 + offset, detail);
  let turned = SLANT * q;
  let finer = fittingNoise(noise, s, turned * 15.0 + offset.yzx, detail);

  let disc = exp(-r / build.x - height) * rim;
  let end = length(vec2f(r / ${float(BULGE_END.radius)}, p.y / top));
  let bulge = exp(-length(vec2f(r, p.y * 1.5)) / build.z) * (1.0 - smoothstep(${float(BULGE_END.from)}, ${float(BULGE_END.to)}, end));
  let warm = vec3f(1.0, 0.56, 0.32);
  let cream = vec3f(1.0, 0.78, 0.56);
  let blue = vec3f(0.36, 0.56, 1.0);
  let young = smoothstep(0.08, 0.40, r + 0.10 * arm);
  let old = mix(warm, vec3f(0.80, 0.74, 0.78), smoothstep(0.15, 0.6, r)) * disc * (0.5 + 0.4 * mid.x);
  let spread = exp(-r / (build.x * 2.6) - height * 1.5) * rim;
  let patchy = smoothstep(0.25, 0.85, 0.55 * mid.y + 0.45 * fine.x);
  let fresh = blue * spread * (arm + 0.10) * patchy * young * 1.15;
  // Clusters of new stars, bright knots along the arms.
  let knots = pow(smoothstep(0.50, 0.95, 0.62 * finer.y + 0.38 * fine.w + 0.12 * (mid.z - 0.5)), 2.0) * (arm + 0.05) * young * spread;

  // Close by, the glow turns into separate stars, which are drawn as such.
  // givesWay is 0 for a galaxy whose stars are not there. The tiny number keeps that from dividing nothing by nothing.
  let merged = (apart * apart + 1e-20) / (apart * apart + givesWay + 1e-20);
  var m: Matter;
  m.light = merged * ((old + fresh + vec3f(0.60, 0.74, 1.0) * knots * 15.0) / (2.0 * build.y) + mix(warm, cream, 0.6) * bulge * 1.5 / build.z);
  // Thin, torn sheets where the noise crosses its middle, over broader clouds.
  let ragged = fine.z - 0.5 + 0.75 * (finer.x - 0.5);
  let torn = 1.0 - smoothstep(0.0, 0.11, abs(ragged));
  let cloud = smoothstep(0.48, 0.62, 0.30 * mid.z + 0.35 * fine.z + 0.35 * finer.z);
  m.dust = (0.03 + 3.6 * lane * cloud + 2.7 * cloud * cloud + 1.3 * torn * (0.2 + cloud)) * exp(-r / (build.x * 1.9) - height * 1.7) * smoothstep(0.01, 0.08, r) * rim / build.y;
  return m;
}`);

const results = wgsl('var<private> galaxyDepth: f32;');

/** Follows one ray through a galaxy. Returns light, and how much of what lies behind shows through. */
export const traceGalaxy = wgslFn(/* wgsl */ `
fn traceGalaxy(
  noise: texture_3d<f32>, s: sampler, eye: vec3f, ray: vec3f, plan: vec4f, build: vec4f, brightness: f32, jitter: f32, maxSteps: f32,
  hidden: vec4f, givesWay: f32,
) -> vec4f {
  galaxyDepth = -1.0;
  // Well inside a planet's disc, nothing of this is seen.
  if (dot(ray, hidden.xyz) > hidden.w) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  // The slab and cylinder that hold everything worth drawing.
  let top = max(build.y * 6.0, build.z * 3.6);
  let inverse = 1.0 / select(ray.y, 1e-6, abs(ray.y) < 1e-6);
  let a = (-top - eye.y) * inverse; let b = (top - eye.y) * inverse;
  let flat = max(dot(ray.xz, ray.xz), 1e-9);
  let middle = -dot(eye.xz, ray.xz) / flat;
  let miss = eye.xz + ray.xz * middle;
  let half2 = (1.1025 - dot(miss, miss)) / flat;
  if (half2 <= 0.0) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let start = max(max(min(a, b), middle - sqrt(half2)), 0.0);
  let end = min(max(a, b), middle + sqrt(half2));
  if (end <= start) { return vec4f(0.0, 0.0, 0.0, 1.0); }

  var light = vec3f(0.0);
  var clear = vec3f(1.0);
  var depth = vec2f(0.0);
  var t = start;
  var steps = 0.0;
  // Steps are short near the middle plane, and grow with distance, so that a view from inside also reaches far.
  let grow = 5.0 / maxSteps;
  while (t < end && steps < maxSteps * 1.6 && clear.g > 0.02) {
    let y = eye.y + ray.y * t;
    let core = length(eye + ray * t);
    let thin = (0.45 * build.y + 0.4 * abs(y)) / max(abs(ray.y), 0.12);
    let width = min(max(min(thin, 0.05 + 0.3 * core), max(3e-3, grow * (t - start) * 0.9)), 0.2) * 34.0 / maxSteps;
    let dt = min(width, end - t);
    let at = t + dt * jitter;
    let p = eye + ray * at;
    let m = matterAt(noise, s, p, at, top, plan, build, givesWay);
    let fade = exp(-m.dust * dt * vec3f(0.78, 1.0, 1.28)); // dust dims blue light most, so what shows through turns brown
    // Light made inside the step is dimmed by the dust in front of it there.
    let seen = select((1.0 - fade) / max(m.dust * vec3f(0.78, 1.0, 1.28), vec3f(1e-6)), vec3f(dt), m.dust * dt < 1e-3);
    let gain = clear * m.light * seen;
    light += gain;
    let weight = gain.r + gain.g + gain.b + 0.02 * clear.g * (1.0 - fade.g);
    depth += vec2f(at, 1.0) * weight;
    clear *= fade;
    t += dt;
    steps += 1.0;
  }
  if (depth.y > 1e-7) { galaxyDepth = depth.x / depth.y; }
  return vec4f(light * brightness, clear.g);
}`, [galaxyMatter, results]);

/** How far the picture at this ray moved since the last frame, in screens. A huge value marks "no history". */
export const galaxyMotion = wgslFn(/* wgsl */ `
fn galaxyMotion(eye: vec3f, ray: vec3f, screen: vec2f, oldEye: vec3f, right: vec3f, up: vec3f, forward: vec3f, scale: vec2f) -> vec4f {
  let way = select(ray, eye + ray * galaxyDepth - oldEye, galaxyDepth > 0.0);
  let z = dot(way, forward);
  if (z <= 1e-6) { return vec4f(9.0); }
  let spot = vec2f(dot(way, right), -dot(way, up)) / (z * scale) * 0.5 + 0.5;
  return vec4f(spot - screen, 0.0, 0.0);
}`, [results]);

/** Turns the stored, compressed light back. Its alpha lets the layers behind show through the dust. */
export const showGalaxy = wgslFn(/* wgsl */ `
fn showGalaxy(stored: vec4f, presence: f32) -> vec4f {
  let light = stored.rgb / max(1.0 - max(stored.r, max(stored.g, stored.b)), 0.01);
  return vec4f(light * presence, mix(1.0, stored.a, presence));
}`);
