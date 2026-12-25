import { wgsl, wgslFn } from 'three/tsl';
import { common } from './common.wgsl';
import { INPUTS } from './inputs';
import { PELE } from './visible';

/** Glow of bare lava on the night side. */
const lava = wgsl(/* wgsl */ `
const LAVA = vec3f(0.62, 0.13, 0.015);
const PELE_PLUME = 0.214;  // height of its plume, in radii: 390 km
const PELE_RING = 0.38;    // where it falls: 700 km from the vent
const PLUME_STEPS = 32;

// latitude and east longitude in degrees, from the side that faces Jupiter.
fn ioAt(latitude: f32, longitude: f32) -> vec3f {
  let a = radians(latitude);
  let b = radians(longitude);
  return vec3f(cos(a) * cos(b), sin(a), -cos(a) * sin(b));
}

// Angle between two unit directions, exact when small.
fn ioApart(a: vec3f, b: vec3f) -> f32 { return atan2(length(cross(a, b)), dot(a, b)); }`);

const spots = wgsl(/* wgsl */ `
// What the small volcanoes of one size do at a point. dark: the floor of a patera. halo: the fallout about it, above 0
// pale and below 0 dark. glow: its lava, as seen at night.
struct IoSpot { dark: f32, halo: f32, glow: f32 }

// frequency: cells per radius. A cell holds at most one, with chance share. warp bends the outlines.
fn ioSpots(p: vec3f, frequency: f32, share: f32, seed: vec3f, grain: f32, warp: vec3f) -> IoSpot {
  var sum = IoSpot(0.0, 0.0, 0.0);
  let cellsPerPixel = frequency * grain;
  if (cellsPerPixel > 0.2) { return sum; } // none large enough to show
  let shift = seed * 19.0 + frequency;
  let q = p * frequency + shift;
  let first = vec3i(floor(q - 0.5));
  for (var i = 0; i < 8; i++) {
    let cell = first + vec3i(i & 1, (i >> 1) & 1, (i >> 2) & 1);
    let h = hash3(cell);
    let k = fract(h.zxy * 61.7 + h.yzx * 23.3);
    if (k.x >= share) { continue; }
    let middle = vec3f(cell) + h - shift;
    let far = length(middle);
    if (abs(far - frequency) > 0.3) { continue; }
    let radius = 0.07 + 0.15 * k.y * k.y;
    let pixels = radius / cellsPerPixel;
    if (pixels <= 1.0) { continue; }
    let away = (p - middle / far) * frequency + warp * radius;
    let t = length(away - p * dot(away, p)) / radius;
    // Ends inside the cells searched, so that no seam shows.
    let window = (1.0 - smoothstep(0.4, 0.5, length(p * frequency - middle))) * smoothstep(1.0, 2.5, pixels);
    let soft = max(1.2 / pixels, 0.06);
    let inside = 1.0 - smoothstep(1.0 - soft, 1.0 + soft, t);
    let round = (t - 1.55) / 0.45;
    sum.dark = max(sum.dark, inside * window);
    sum.halo += exp(-round * round) * window * (k.z - 0.45) * (1.0 - inside);
    // About half are at work: a hot margin, where the crust of a lake breaks against its walls.
    if (k.z < 0.45) {
      let wide = max(soft, 0.12);
      let rim = (t - 0.84) / wide;
      sum.glow = max(sum.glow, (exp(-rim * rim) * 0.12 / wide + 0.15 * inside) * window * (0.05 + 2.2 * k.y * k.y * k.y));
    }
  }
  return sum;
}`, [common]);

const plume = wgsl(/* wgsl */ `
// The umbrella of gas and dust over Pele, added up along the ray: thrown up from the vent, it falls in a thin dome
// whose rim lands on the red ring. The sun lights it wherever Io's shadow does not reach.
fn ioPlume(noise: texture_3d<f32>, s: sampler, ray: vec3f, closest: vec3f, middle: f32, hit: f32, sun: vec3f) -> vec3f {
  let vent = ioAt(${PELE[0]}, ${PELE[1]});
  let centre = vent * 1.02;
  let reach = 0.46;
  let offset = closest - centre;
  let b = dot(offset, ray);
  let under = b * b - (dot(offset, offset) - reach * reach);
  if (under <= 0.0) { return vec3f(0.0); }
  // u runs along the ray from its closest point to the middle of Io.
  let start = max(-b - sqrt(under), -middle);
  let end = min(-b + sqrt(under), hit);
  if (end <= start) { return vec3f(0.0); }
  let stride = (end - start) / f32(PLUME_STEPS);
  // Never thinner than the steps can find.
  let thick = max(0.016, 0.8 * stride);
  var sum = 0.0;
  for (var i = 0; i < PLUME_STEPS; i++) {
    let p = closest + ray * (start + (f32(i) + 0.5) * stride);
    let r = max(length(p), 1e-4);
    let dir = p / r;
    let height = r - 1.0;
    let angle = ioApart(dir, vent);
    let x = angle / PELE_RING;
    if (height < 0.0 || x > 1.2 || height > PELE_PLUME + 3.0 * thick) { continue; }
    // Streams fanning out from the vent.
    let way = dir - vent * dot(dir, vent);
    let streams = textureSampleLevel(noise, s, way / max(length(way), 1e-4) * 0.9 + vec3f(0.0, x * 0.25, 0.0), 0.0);
    let off = (height - PELE_PLUME * (1.0 - x * x)) / thick;
    let dome = exp(-off * off) * (1.0 - smoothstep(0.85, 1.15, x)) * (0.3 + 1.4 * smoothstep(0.35, 0.65, streams.x))
      * (1.0 + 0.8 * smoothstep(0.6, 0.95, x));
    let stem = exp(-(angle / 0.035) * (angle / 0.035)) * (1.0 - smoothstep(0.4 * PELE_PLUME, PELE_PLUME, height));
    let haze = 0.05 * (1.0 - smoothstep(0.0, PELE_PLUME * max(1.0 - x * x, 0.05), height));
    let beside = length(p - sun * dot(p, sun));
    let lit = select(1.0, smoothstep(0.99, 1.03, beside), dot(p, sun) < 0.0);
    sum += (dome * 0.022 / thick + 0.8 * stem + haze) * lit * stride;
  }
  // Fine dust throws light onwards most.
  let onwards = max(dot(ray, sun), 0.0);
  return vec3f(0.55, 0.73, 1.15) * (sum * (0.75 + 1.5 * onwards * onwards * onwards * onwards));
}`, [lava, common]);

/**
 * Io: sulphur plains, pale frost and brown polar ground, dark paterae whose lava glows at night, Pele's red ring and its
 * plume. ball.w: the longitude in its axes, in radians, that faces Jupiter. The named volcanoes stand about where they
 * are; all the rest is imagined.
 */
export const io = wgslFn(/* wgsl */ `
fn ioLight${INPUTS} {
  // Everything is turned so that longitude 0 faces Jupiter.
  let c = cos(ball.w);
  let n = sin(ball.w);
  let turn = mat3x3f(vec3f(c, 0.0, n), vec3f(0.0, 1.0, 0.0), vec3f(-n, 0.0, c));
  let look = turn * ray;
  let light0 = turn * sun;
  let m = meetBall(look, turn * forward, turn * toward, ball, pixelAngle);
  let hit = select(1e3, -m.facing, m.miss < 1.0);
  let gas = ioPlume(noise, s, look, m.closest, m.middle, hit, light0) * SUNLIGHT;
  if (m.cover <= 0.0) { return vec4f(gas * ball.z, 0.0); }
  let p = m.normal;
  let g = m.grain;
  let bend = detail(noise, s, p * 0.9 + seed, 0.9 * g);
  let q = TURN * p + bend.xyz * 0.35;
  let broad = detail(noise, s, q * 1.1 + seed.yzx, 1.1 * g);
  let middling = detail(noise, s, q * 3.3 + seed.zxy, 3.3 * g);
  let r = TURN * q;
  let f1 = detail(noise, s, r * 11.0 + seed, 11.0 * g);
  let t = TURN * p;
  let f2 = detail(noise, s, t * 41.0 + seed.yxz, 41.0 * g);
  let f3 = detail(noise, s, TURN * t * 150.0 + seed.zyx, 150.0 * g);
  let f4 = detail(noise, s, t * 520.0 + seed, 520.0 * g);

  // The plains: sulphur yellow, patched with white frost, orange and olive; brown towards the poles.
  var surface = vec3f(0.72, 0.58, 0.13);
  let orange = smoothstep(-0.02, 0.17, broad.y + 0.5 * middling.z + 0.25 * f1.y);
  surface = mix(surface, vec3f(0.60, 0.22, 0.035), 0.9 * orange);
  let olive = smoothstep(0.01, 0.18, middling.y + 0.4 * broad.z + 0.3 * f1.z);
  surface = mix(surface, vec3f(0.27, 0.27, 0.15), 0.75 * olive);
  let frost = smoothstep(-0.06, 0.2, broad.x + 0.5 * middling.x + 0.25 * f1.x + 0.1 * f2.x) * (1.0 - smoothstep(0.45, 0.75, abs(p.y)));
  surface = mix(surface, vec3f(0.82, 0.81, 0.68), 0.95 * frost);
  let polar = smoothstep(0.55, 0.88, abs(p.y) + 0.5 * middling.w + 0.3 * f1.w + 0.1 * f2.w);
  surface = mix(surface, vec3f(0.24, 0.13, 0.055), 0.85 * polar);
  // Old lava flows, with sharp edges.
  let flowing = detail(noise, s, r * 6.0 + f1.xyz * 0.12 + seed.yzx, 6.0 * g);
  let edge = 0.004 + 3.0 * g;
  let flows = smoothstep(0.085 - edge, 0.085 + edge, flowing.x + 0.25 * f2.z);
  surface = mix(surface, mix(vec3f(0.28, 0.17, 0.05), vec3f(0.70, 0.52, 0.16), step(0.0, flowing.y)), 0.4 * flows);
  surface *= clamp(1.0 + 0.3 * f1.w + 0.3 * f2.y + 0.3 * f3.y + 0.3 * f4.y, 0.6, 1.4);

  // Pele's ring of red sulphur, ragged, and the fainter fallout within it.
  let pele = ioAt(${PELE[0]}, ${PELE[1]});
  let fromPele = ioApart(p, pele) * (1.0 + 0.3 * middling.x + 0.2 * f1.y);
  let ring = (fromPele - PELE_RING) / (0.042 + 0.06 * max(broad.w, 0.0));
  let red = exp(-ring * ring) + 0.25 * (1.0 - smoothstep(0.05, PELE_RING, fromPele));
  surface = mix(surface, vec3f(0.42, 0.075, 0.025), clamp(red * (0.85 + 1.2 * f1.x + 0.8 * f2.x), 0.0, 0.85));

  // Volcanoes of four sizes.
  let warp = detail(noise, s, p * 4.0 + seed.zxy, 4.0 * g).xyz * 3.0 + detail(noise, s, p * 14.0 + seed, 14.0 * g).xyz * 2.0;
  let fine = f2.xyz * 3.0 + f3.xyz * 1.5;
  var dark = 0.0;
  var halo = 0.0;
  var glow = 0.0;
  var sizes = array<vec2f, 4>(vec2f(4.0, 0.45), vec2f(10.0, 0.35), vec2f(28.0, 0.3), vec2f(90.0, 0.22));
  for (var i = 0; i < 4; i++) {
    let one = ioSpots(p, sizes[i].x, sizes[i].y, seed, g, select(fine, warp, i < 2));
    dark = max(dark, one.dark);
    halo += one.halo;
    glow = max(glow, one.glow);
  }
  // The named ones: latitude, longitude, radius and heat.
  var named = array<vec4f, 8>(
    vec4f(12.9, 51.2, 0.055, 1.0), vec4f(${PELE[0]}, ${PELE[1]}, 0.018, 1.6), vec4f(62.8, -123.5, 0.032, 1.0), vec4f(-1.5, -153.9, 0.016, 0.9),
    vec4f(-12.3, 117.2, 0.03, 0.5), vec4f(24.0, -115.0, 0.022, 0.7), vec4f(-20.2, -160.0, 0.02, 0.6), vec4f(45.0, 23.5, 0.035, 0.5),
  );
  for (var i = 0; i < 8; i++) {
    let at = named[i];
    let middle = ioAt(at.x, at.y);
    if (dot(p, middle) < 0.9) { continue; }
    let away = p - middle;
    // Smaller than pixels, its glow is spread over them, so that it neither shimmers nor goes out.
    let size = max(at.z, 1.5 * g);
    let far = length(away - p * dot(away, p) + (warp + fine * 0.4) * (0.6 * at.z)) / size;
    let soft = clamp(1.5 * g / size, 0.06, 0.6);
    var inside = 1.0 - smoothstep(1.0 - soft, 1.0 + soft, far);
    let rim = (far - 0.85) / max(soft, 0.1);
    var hot = exp(-rim * rim) * 0.1 / max(soft, 0.1) + 0.2 * inside;
    // Loki: a lake round a pale island.
    if (i == 0) {
      let island = 1.0 - smoothstep(0.4 - soft, 0.4 + soft, far);
      inside *= 1.0 - island;
      let shore = (far - 0.46) / max(soft, 0.08);
      hot += 0.6 * exp(-shore * shore) * 0.08 / max(soft, 0.08);
      hot *= 1.0 - island;
    }
    dark = max(dark, inside * smoothstep(0.3, 1.5, at.z / max(g, 1e-6)));
    glow += hot * at.w * (at.z / size) * (at.z / size) * 1.5;
    let round = (far - 1.7) / 0.5;
    // Prometheus: a pale ring far out.
    let wide = (length(away) - 0.08) / 0.014;
    halo += exp(-round * round) * -0.25 + select(0.0, 0.8 * exp(-wide * wide), i == 3);
  }
  surface = mix(surface, select(vec3f(0.27, 0.19, 0.07), vec3f(0.78, 0.71, 0.40), halo > 0.0), min(abs(halo), 0.75));
  // Cracks in the crust of the lakes, seen from near.
  let close = 1.0 - smoothstep(0.015, 0.04, 150.0 * g);
  let ridge = max(1.0 - 16.0 * abs(f3.x + 0.4 * f4.x), 0.0);
  let crack = mix(0.12, ridge * ridge, close);
  surface = mix(surface, vec3f(0.028, 0.022, 0.016) * (1.0 + 2.0 * max(f2.w + f4.w, 0.0)), 0.95 * dark);
  glow += dark * crack * min(glow * 8.0, 1.0) * 0.8;

  // Relief by the slope of a height towards the sun, as on rock.
  let high = dot(p, light0);
  let level = light0 - p * high;
  let sunward = level / max(length(level), 1e-4);
  var steep = 0.0;
  if (groundDetail.x > 0.0 && high > -0.1) {
    let nudge = TURN * sunward * 0.025;
    let turned = TURN * nudge;
    let rise = 0.7 * (detail(noise, s, t * 41.0 + seed.yxz + nudge, 41.0 * g).w - f2.w)
      + detail(noise, s, TURN * t * 150.0 + seed.zyx + turned, 150.0 * g).w - f3.w
      + detail(noise, s, t * 520.0 + seed + nudge, 520.0 * g).w - f4.w;
    let low = 0.05 + max(high, 0.0);
    steep = groundDetail.x * 1.1 * rise * min(low / 0.3, 1.0) * (1.0 - 0.8 * dark);
    steep /= 1.0 + abs(steep) / (2.0 * low);
  }
  let tilted = normalize(p - sunward * steep);
  let day = max((dot(tilted, light0) + 0.03) / 1.03, 0.0) * smoothstep(-0.10, 0.10, high);
  let night = 1.0 - 0.9 * smoothstep(-0.05, 0.2, high);
  let hot = mix(LAVA, vec3f(1.0, 0.55, 0.12), smoothstep(0.8, 2.0, glow)) * min(glow, 2.0);
  let lit = surface * (day * SUNLIGHT + 0.0012) * mix(0.75, 1.0, smoothstep(0.0, 0.5, m.facing)) + hot * night;
  return vec4f(lit * m.cover + gas, m.cover) * ball.z;
}`, [spots, plume, lava, common]);
