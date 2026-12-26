import { wgsl, wgslFn } from 'three/tsl';
import { gas } from './gas.wgsl';
import { lensing } from './lensing.wgsl';
import { galaxy, skyAngle } from '../sky/sky.wgsl';

/**
 * The disc's further images: the lensed one, whose light passed behind the hole, and the photon ring, whose light
 * went right round it. Each half turn makes the image about 23 times thinner, down to a small part of a pixel.
 * So their exact edges are solved for, and only the stretch between them is sampled. Being exact at full
 * resolution, they need no past frames. Gaps are measured from the critical ray. The gas is a thin sheet here.
 */
const ringImage = wgsl(/* wgsl */ `
const CRITICAL = 2.59807621;

struct RingView {
  outward: vec3f, across: vec3f, distance: f32, lapse: f32, facing: f32,
  low: f32, high: f32, pixel: f32,  // gaps this pixel covers, and the size of one pixel
  stopped: f32,  // rays with smaller gaps end on a neutron star's surface; below 0 for a hole
}
struct RingImage { light: vec3f, opacity: f32 }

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
  lut: texture_2d<f32>, s: sampler, noise: texture_3d<f32>, soft: texture_3d<f32>, noiseSampler: sampler,
  v: RingView, theta: f32, widest: f32, disc: vec4f, look: vec4f,
) -> RingImage {
  var image = RingImage(vec3f(0.0), 0.0);
  if (v.low > widest || v.high < -3.0 * v.pixel) { return image; }
  let rim = 1.0 / disc.y;
  let hole = 1.0 / disc.x;
  if (ringRadius(lut, s, v, theta, v.low - 3.0 * v.pixel) < rim) { return image; }
  if (ringRadius(lut, s, v, theta, v.high + 3.0 * v.pixel) > hole) { return image; }
  let below = ringRadius(lut, s, v, theta, v.low);
  let above = ringRadius(lut, s, v, theta, v.high);
  // A pixel in the middle of a wide image is lit all over. Only near an edge must the edges be found.
  let inside = below < hole && above > rim;
  var first = log(max(v.low, 1e-5));
  var last = log(max(v.high, 1e-5));
  if (!inside) {
    first = max(first, ringEdge(lut, s, v, theta, hole, log(widest)));
    last = min(last, ringEdge(lut, s, v, theta, rim, log(widest)));
  }
  let samples = select(14, 7, inside);
  let squeeze = log(clamp(below, rim, hole) / clamp(above, rim, hole)) / 2.4;
  if (last <= first) { return image; }
  for (var i = 0; i < samples; i++) {
    let gap = exp(mix(first, last, (f32(i) + 0.5) / f32(samples)));
    if (gap < v.stopped) { continue; }
    let ray = ringRay(lut, s, v, gap);
    let r = 1.0 / max(rayRadius(lut, s, ray, theta), 1e-6);
    if (r <= disc.x || r >= disc.y) { continue; }
    let axialImpact = -ray.impact * cross(v.outward, v.across).y;
    let g = gasAt(noise, soft, noiseSampler, rayDirection(ray, theta) * r, r, 0.0, 0.0, squeeze, disc, look, axialImpact, v.lapse);
    let nearness = 1.0 - abs(2.0 * (gap - v.low) / (v.high - v.low) - 1.0);
    let share = 2.0 * nearness * gap * (last - first) / (f32(samples) * (v.high - v.low));
    let opacity = share * (1.0 - exp(-3.0 * g.density));
    image.light += opacity * g.glow;
    image.opacity += opacity;
  }
  image.opacity = min(image.opacity, 1.0);
  return image;
}

fn hazeAt(noise: texture_3d<f32>, s: sampler, d: vec3f) -> vec3f {
  let cloud = cloudNoise(noise, s, d * 0.29 + 0.61);
  let fine = cloudNoise(noise, s, d * 0.9 + (cloud.xyz - 0.5) * 0.5).y;
  let veil = smoothstep(0.35, 0.8, cloud.w * 0.6 + fine * 0.4);
  return mix(vec3f(0.10, 0.07, 0.22), vec3f(0.20, 0.09, 0.20), cloud.x) * (0.012 + 0.09 * veil * veil);
}

fn unsquash(c: vec3f) -> vec3f { return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.01); }`, [lensing, gas, galaxy]);

/**
 * Stacks the disc's images, nearest first, in front of the sky.
 * Returns light, and how much of the glow may show here: little inside the shadow, so that it stays black.
 * speck: how much the hole is drawn as a point instead of a disc (0..1), and the disc's radius in pixels.
 * wash: a colour the disc's light turns towards, and by how much. own: whether it is a visited galaxy's hole (0 or 1),
 * and the strength of its point. The holes placed by hand have no wash, 0 and 1.
 * over: 1 to lay the disc alone over what is there, by its own cover. Light and cover are then returned. 2: the same,
 * and the shadow covers too, for a hole inside a cloud, which no other layer draws.
 */
export const compositeBlackHole = wgslFn(/* wgsl */ `
fn compositeBlackHole(
  direct: vec4f, stars: vec4f,
  lut: texture_2d<f32>, lutSampler: sampler, noise: texture_3d<f32>, soft: texture_3d<f32>, noiseSampler: sampler,
  eye: vec3f, direction: vec3f, disc: vec4f, look: vec4f, pixelAngle: f32, speck: vec2f, wash: vec4f, own: vec2f,
  over: f32, ball: f32,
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
  // Not normalize(): straight at the hole, side can be exactly zero.
  let turning = cross(side, outward);
  let across = turning / max(length(turning), 1e-12);
  // The impact of the ray that grazes the surface (physics/ball.ts), as a gap.
  let size = max(ball, 1.5);
  let stopped = select(-1.0, size / sqrt(1.0 - 1.0 / size) - CRITICAL, ball > 0.0);
  let v = RingView(outward, across, rc, lapse, sign(facing), low, high, (high - low) / 2.4, stopped);

  // Angles of the second and third crossings of the disc plane.
  let node = atan2(-outward.y, across.y);
  let second = node + (floor(-node / 3.14159265) + 2.0) * 3.14159265;
  let near = ringImage(lut, lutSampler, noise, soft, noiseSampler, v, second, disc.y, disc, look);
  let far = ringImage(lut, lutSampler, noise, soft, noiseSampler, v, second + 3.14159265, 1.73 * exp(-second), disc, look);

  let lens = vec4f(near.light, 1.0 - near.opacity);

  // The glow behind everything, along the bent ray. It fades where the whole sky repeats inside a pixel.
  var sky = stars.rgb;
  // Over a sky that another layer has bent, none is added here, and the ray is not followed.
  var source = -1e9;
  if (over < 0.5) { source = skyAngle(lut, lutSampler, 3.14159265 - view, rc); }
  if (source > -1e8) {
    let edge = select(1.0, smoothstep(0.0, 3.0 * v.pixel, low), facing < 0.0);
    let way = sin(source) * across - cos(source) * outward;
    // Around a quasar there is no Milky Way, only the faint violet haze of its own galaxy.
    // Another galaxy's hole has a faint warm haze of its own galaxy round it, not the Milky Way.
    if (own.x > 0.5) { sky += edge * dot(hazeAt(noise, noiseSampler, way), vec3f(0.33)) * vec3f(1.35, 1.0, 0.7); }
    else if (disc.w > 0.5) { sky += edge * hazeAt(noise, noiseSampler, way); }
    else { sky += edge * glowAt(noise, noiseSampler, way); }
  }
  // Bright stars would sparkle through the disc's thin edge, so gas hides them more than it hides the glow.
  let gap = direct.a * lens.a * (1.0 - far.opacity);
  let gasLight = unsquash(direct.rgb) + direct.a * (lens.rgb + lens.a * far.light);
  let shape = mix(gasLight, wash.rgb * dot(gasLight, vec3f(0.2126, 0.7152, 0.0722)), wash.w);
  let hidden = (sky - stars.rgb) * gap + stars.rgb * gap * gap * gap;
  // From sinView, since rounding can make 1 - facing^2 negative at the very centre.
  let spread = sinView * sinView / (pixelAngle * pixelAngle);
  // As it nears, the point widens and dims to the disc's own brightness and colour.
  let grown = speck.y * speck.y;
  let core = (0.7 + 13.0 / (1.0 + 0.6 * grown)) * exp(-spread / (2.6 + 0.12 * grown));
  let point = select(0.0, core + 0.14 * exp(-sqrt(spread) / 6.0), facing < 0.0);
  var tint = mix(vec3f(1.0, 0.55, 0.26), vec3f(1.0, 0.24, 0.05), smoothstep(1.0, 6.0, speck.y));
  if (disc.w > 0.5) { tint = vec3f(0.6, 0.72, 1.0); }
  tint = mix(tint, wash.rgb, wash.w) * own.y;
  // A small hole's sky and the star beside it are there already, bent (bare.wgsl.ts): only the disc goes over them.
  if (over > 0.5) {
    let black = select(0.0, clamp(-high / v.pixel, 0.0, 1.0), over > 1.5 && facing < 0.0);
    return vec4f(mix(shape, tint * point, speck.x), mix(1.0 - gap * (1.0 - black), 0.0, speck.x));
  }
  let shadow = select(0.0, smoothstep(0.0, 0.22, -high), facing < 0.0) * gap * (1.0 - speck.x);
  return vec4f(mix(shape + hidden, tint * point + sky, speck.x), 1.0 - 0.95 * shadow);
}`, [ringImage, galaxy, skyAngle]);
