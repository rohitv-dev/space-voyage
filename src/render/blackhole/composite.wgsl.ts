import { wgsl, wgslFn } from 'three/tsl';
import { gas } from './gas.wgsl';
import { lensing } from './lensing.wgsl';
import { galaxy, skyAngle } from '../sky/sky.wgsl';

/**
 * The photon ring: light bent right round the hole. Each half turn makes the image about 23 times thinner,
 * down to a small part of a pixel. So its exact edges are solved for, and only the stretch between them is
 * sampled. All such light passes just outside the critical ray; gaps below are measured from there.
 * The gas is treated as a thin sheet.
 */
const ringImage = wgsl(/* wgsl */ `
const CRITICAL = 2.59807621;

struct RingView {
  outward: vec3f, across: vec3f, distance: f32, lapse: f32, facing: f32,
  low: f32, high: f32, pixel: f32,  // gaps this pixel covers, and the size of one pixel
}
struct RingImage { light: vec3f, opacity: f32, wide: f32 }  // wide: 0 when under 4 pixels across, 1 over 8

fn ringRay(lut: texture_2d<f32>, s: sampler, v: RingView, gap: f32) -> Ray {
  let b = CRITICAL + gap;
  let l = -log(gap * (b + CRITICAL) / (b * b));
  let sine = min(b * v.lapse / v.distance, 1.0);
  let cosine = v.facing * sqrt(1.0 - sine * sine);
  return castPath(lut, s, pathFromLog(lut, s, true, l), b, 1.0 / v.distance, v.outward, v.across, cosine, sine);
}

// u where the ray meets the disc plane after turning by theta. Rays inside the critical one count as swallowed.
fn ringRadius(lut: texture_2d<f32>, s: sampler, v: RingView, theta: f32, gap: f32) -> f32 {
  if (gap < 1e-5) { return 1.0; }
  return rayRadius(lut, s, ringRay(lut, s, v, gap), theta);
}

// Logarithm of the gap whose ray meets the disc plane at u after turning by theta. Wider gaps turn less, so u falls.
fn ringEdge(lut: texture_2d<f32>, s: sampler, v: RingView, theta: f32, u: f32, widest: f32) -> f32 {
  var low = -11.5;
  var high = widest;
  for (var i = 0; i < 10; i++) {
    let middle = 0.5 * (low + high);
    if (ringRadius(lut, s, v, theta, exp(middle)) > u) { low = middle; } else { high = middle; }
  }
  return 0.5 * (low + high);
}

// The image formed where the ray crosses the disc plane at theta. No gap beyond widest can reach it.
fn ringImage(
  lut: texture_2d<f32>, s: sampler, noise: texture_3d<f32>, noiseSampler: sampler,
  v: RingView, theta: f32, widest: f32, disc: vec4f, look: vec4f,
) -> RingImage {
  const SAMPLES = 14;
  var image = RingImage(vec3f(0.0), 0.0, 1.0);
  if (v.low > widest || v.high < -3.0 * v.pixel) { return image; }
  // Most pixels are clear of the image, or deep inside a wide one. A few probes spare them the search.
  let rim = 1.0 / disc.y;
  let hole = 1.0 / disc.x;
  let below = ringRadius(lut, s, v, theta, v.low - 3.0 * v.pixel);
  let above = ringRadius(lut, s, v, theta, v.high + 3.0 * v.pixel);
  if (below < rim || above > hole) { return image; }
  if (below < hole && ringRadius(lut, s, v, theta, v.low + 5.0 * v.pixel) > rim) { return image; }
  if (above > rim && ringRadius(lut, s, v, theta, v.high - 5.0 * v.pixel) < hole) { return image; }
  let inner = ringEdge(lut, s, v, theta, 1.0 / disc.x, log(widest));
  let outer = ringEdge(lut, s, v, theta, 1.0 / disc.y, log(widest));
  image.wide = smoothstep(4.0, 8.0, (exp(outer) - exp(inner)) / v.pixel);
  let first = max(inner, log(max(v.low, 1e-5)));
  let last = min(outer, log(max(v.high, 1e-5)));
  if (last <= first || image.wide >= 1.0) { return image; }
  for (var i = 0; i < SAMPLES; i++) {
    let gap = exp(mix(first, last, (f32(i) + 0.5) / f32(SAMPLES)));
    let ray = ringRay(lut, s, v, gap);
    let r = 1.0 / max(rayRadius(lut, s, ray, theta), 1e-6);
    if (r <= disc.x || r >= disc.y) { continue; }
    let axialImpact = -ray.impact * cross(v.outward, v.across).y;
    let g = gasAt(noise, noiseSampler, rayDirection(ray, theta) * r, r, 0.0, 0.0, disc, look, axialImpact, v.lapse);
    let nearness = 1.0 - abs(2.0 * (gap - v.low) / (v.high - v.low) - 1.0);
    let share = 2.0 * nearness * gap * (last - first) / (f32(SAMPLES) * (v.high - v.low));
    let opacity = share * (1.0 - exp(-3.0 * g.density));
    image.light += opacity * g.glow;
    image.opacity += opacity;
  }
  image.opacity = min(image.opacity, 1.0);
  return image;
}

fn unsquash(c: vec3f) -> vec3f { return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.01); }`, [lensing, gas]);

/**
 * Stacks the disc's images, nearest first, in front of the sky.
 * Returns light, and how much of the glow may show here: little inside the shadow, so that it stays black.
 * speck: how much the hole is drawn as a point instead of a disc (0..1), and the disc's radius in pixels.
 */
export const compositeBlackHole = wgslFn(/* wgsl */ `
fn compositeBlackHole(
  direct: vec4f, lensed: vec4f, stars: vec4f,
  lut: texture_2d<f32>, lutSampler: sampler, noise: texture_3d<f32>, noiseSampler: sampler,
  eye: vec3f, direction: vec3f, disc: vec4f, look: vec4f, pixelAngle: f32, speck: vec2f,
) -> vec4f {
  let rc = length(eye);
  let outward = eye / rc;
  let side = cross(outward, direction);
  let sinView = max(length(side), 1e-6);
  let lapse = sqrt(1.0 - 1.0 / rc);
  let facing = dot(outward, direction);
  let view = atan2(sinView, facing);
  // Blend over neighbouring pixels, so the line stays smooth where it crosses the pixel grid.
  let reach = 1.2 * pixelAngle;
  let ends = vec2f(sin(max(view - reach, 0.0)), sin(view + reach)) * rc / lapse - CRITICAL;
  let low = min(ends.x, ends.y);
  let high = max(max(ends.x, ends.y), low + 1e-6 * (1.0 + abs(low)));
  let across = normalize(cross(side, outward));
  let v = RingView(outward, across, rc, lapse, sign(facing), low, high, (high - low) / 2.4);

  // Angles of the second and third crossings of the disc plane.
  let node = atan2(-outward.y, across.y);
  let second = node + (floor(-node / 3.14159265) + 2.0) * 3.14159265;
  let near = ringImage(lut, lutSampler, noise, noiseSampler, v, second, 100.0 * exp(-second), disc, look);
  let far = ringImage(lut, lutSampler, noise, noiseSampler, v, second + 3.14159265, 1.73 * exp(-second), disc, look);

  // The lensed image comes from the disc passes, except where it is too thin for them.
  let lens = mix(vec4f(near.light, 1.0 - near.opacity), vec4f(unsquash(lensed.rgb), lensed.a), near.wide);
  let ring = far.light * (1.0 - far.wide);

  // The glow behind everything, along the bent ray. It fades where the whole sky repeats inside a pixel.
  var sky = stars.rgb;
  let source = skyAngle(lut, lutSampler, 3.14159265 - view, rc);
  if (source > -1e8) {
    let edge = select(1.0, smoothstep(0.0, 3.0 * v.pixel, low), facing < 0.0);
    sky += edge * glowAt(noise, noiseSampler, sin(source) * across - cos(source) * outward);
  }
  // Bright stars would sparkle through the disc's thin edge, so gas hides them more than it hides the glow.
  let gap = direct.a * lens.a * (1.0 - far.opacity * (1.0 - far.wide));
  let shape = unsquash(direct.rgb) + direct.a * (lens.rgb + lens.a * ring);
  let hidden = (sky - stars.rgb) * gap + stars.rgb * gap * gap * gap;
  // From sinView, since rounding can make 1 - facing^2 negative at the very centre.
  let spread = sinView * sinView / (pixelAngle * pixelAngle);
  // As it nears, the point widens and dims to the disc's own brightness and colour.
  let grown = speck.y * speck.y;
  let core = (0.7 + 13.0 / (1.0 + 0.6 * grown)) * exp(-spread / (2.6 + 0.12 * grown));
  let point = select(0.0, core + 0.14 * exp(-sqrt(spread) / 6.0), facing < 0.0);
  let tint = mix(vec3f(1.0, 0.55, 0.26), vec3f(1.0, 0.24, 0.05), smoothstep(1.0, 6.0, speck.y));
  let shadow = select(0.0, smoothstep(0.0, 0.7, -high), facing < 0.0) * gap * (1.0 - speck.x);
  return vec4f(mix(shape + hidden, tint * point + sky, speck.x), 1.0 - 0.88 * shadow);
}`, [ringImage, galaxy, skyAngle]);
