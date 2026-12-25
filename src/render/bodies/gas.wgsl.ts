import { wgsl, wgslFn } from 'three/tsl';
import { SATURN_KM } from '../../world/saturnRings';
import { common } from './common.wgsl';
import { PARAMETERS } from './inputs';

export const ringParts = wgsl(/* wgsl */ `
// How much matter the rings hold at a distance from the axis: a faint inner ring, a dense one, a dark gap and an outer one.
fn ringMatter(noise: texture_3d<f32>, s: sampler, r: f32, rings: vec2f, seed: vec3f, blur: f32) -> f32 {
  let across = rings.y - rings.x;
  let x = (r - rings.x) / across;
  let w = max(0.010, blur / across);
  var matter = mix(0.12, 0.9, smoothstep(0.27 - 3.0 * w, 0.27 + 3.0 * w, x));
  matter = mix(matter, 0.03, smoothstep(0.69 - w, 0.69 + w, x));
  matter = mix(matter, 0.5, smoothstep(0.765 - w, 0.765 + w, x));
  let broad = detail(noise, s, vec3f(r * 1.7, seed.xy), 1.7 * blur).x;
  let fine = detail(noise, s, vec3f(r * 7.3, seed.yz), 7.3 * blur).y;
  return matter * clamp(1.0 + 2.2 * broad + 1.7 * fine, 0.15, 2.0);
}

/**
 * Share of a pixel that lies inside a circle of the ring plane, measured by the slope at which rays leave the camera.
 * It stays exact when the rings are seen from the side and are thinner than a pixel.
 */
fn insideCircle(radius: f32, along: f32, miss: f32, height: f32, slope: f32, step: f32, size: f32) -> f32 {
  let half = sqrt(max(radius * radius - miss * miss, 0.0));
  if (along + half <= 0.0) { return 0.0; }
  let near = max(along - half, 1e-6);
  let a = -height / near;
  let b = -height / max(along + half, near);
  let overlap = min(max(a, b), slope + 0.5 * step) - max(min(a, b), slope - 0.5 * step);
  return clamp(overlap / step, 0.0, 1.0) * clamp((radius - miss) / size + 0.5, 0.0, 1.0);
}

// The rings along one ray: their light, how much they hide, and how far away they are.
struct Rings { light: vec4f, distance: f32 }

fn meetRings(
  noise: texture_3d<f32>, s: sampler, ray: vec3f, toward: vec3f, away: f32, sun: vec3f, colour: vec3f, seed: vec3f, rings: vec2f, pixel: f32,
) -> Rings {
  var out: Rings;
  let eye = -toward * away;
  let level = max(length(ray.xz), 1e-6);
  let way = ray.xz / level;
  let slope = ray.y / level;
  let along = -dot(eye.xz, way);
  let miss = abs(eye.x * way.y - eye.z * way.x);
  let size = pixel * away;
  let step = pixel * (1.0 + slope * slope);
  let cover = insideCircle(rings.y, along, miss, eye.y, slope, step, size) - insideCircle(rings.x, along, miss, eye.y, slope, step, size);
  if (cover <= 0.0) { return out; }

  // Where the ray crosses the rings. Rays that only graze them use the nearest part.
  let half = sqrt(max(rings.y * rings.y - miss * miss, 0.0));
  let furthest = max(along + half, 1e-6);
  let crossing = -eye.y / select(slope, 1e-9, abs(slope) < 1e-9);
  let reach = clamp(select(furthest, crossing, crossing > 0.0), clamp(along - half, 1e-6, furthest), furthest);
  let q = eye.xz + way * reach;
  let r = max(length(q), 1e-4);
  out.distance = reach / level;

  // Size of a pixel, measured outwards along the rings.
  let lean = min(abs(dot(q / r, way)), 1.0);
  let stretch = (1.0 + slope * slope) / max(slope * slope, 1e-8);
  let blur = min(pixel * out.distance * sqrt(lean * lean * stretch + 1.0 - lean * lean), 5.0);

  let matter = ringMatter(noise, s, clamp(r, rings.x, rings.y), rings, seed, blur);
  let hides = 1.0 - exp(-matter / max(abs(ray.y), 0.12));
  // From the dark side, only light that leaks through shows.
  let through = select(0.4 * exp(-0.8 * matter), 1.0, eye.y * sun.y > 0.0);
  let place = vec3f(q.x, 0.0, q.y);
  let sunward = dot(place, sun);
  let edge = 0.012 + min(blur, 0.1);
  let shade = select(smoothstep(1.0 - edge, 1.0 + edge, length(place - sun * sunward)), 1.0, sunward > 0.0);
  let light = mix(colour, vec3f(0.84, 0.79, 0.72), 0.5) * SUNLIGHT * 0.8 * through * shade * mix(0.35, 1.0, smoothstep(0.0, 0.15, abs(sun.y)));
  out.light = vec4f(light, 1.0) * hides * cover;
  return out;
}

// What Saturn's own rings hide at a distance from the axis, in km, broadly: enough to agree with rings.wgsl.ts.
fn saturnHides(r: f32, soft: f32) -> f32 {
  var hides = 0.29 * smoothstep(74660.0 - soft, 74660.0 + soft, r);
  hides = mix(hides, 0.75, smoothstep(92000.0 - soft, 92000.0 + soft, r));
  hides = mix(hides, 0.97, smoothstep(99000.0 - soft, 106000.0 + soft, r));
  hides = mix(hides, 0.22, smoothstep(117580.0 - soft, 117580.0 + soft, r));
  hides = mix(hides, 0.68, smoothstep(122170.0 - soft, 122170.0 + soft, r));
  return hides * (1.0 - smoothstep(136775.0 - soft, 136775.0 + soft, r));
}

// Sunlight left on the planet below the rings.
fn ringShade(noise: texture_3d<f32>, s: sampler, p: vec3f, sun: vec3f, rings: vec2f, seed: vec3f, grain: f32) -> f32 {
  let height = -p.y * sun.y;
  if (height <= 0.0) { return 1.0; }
  let r = length((p + sun * (height / max(sun.y * sun.y, 1e-6))).xz);
  if (rings.x < 0.0) {
    let under = saturnHides(r * ${SATURN_KM}.0, (0.004 + 2.0 * grain) * ${SATURN_KM}.0);
    return 1.0 - 0.8 * (1.0 - pow(1.0 - under, 1.0 / max(abs(sun.y), 0.2))) * smoothstep(0.0, 0.012, abs(sun.y));
  }
  let soft = 0.03 + 2.0 * grain;
  let inside = smoothstep(rings.x - soft, rings.x + soft, r) * (1.0 - smoothstep(rings.y - soft, rings.y + soft, r));
  if (inside <= 0.0) { return 1.0; }
  let hides = 1.0 - exp(-ringMatter(noise, s, clamp(r, rings.x, rings.y), rings, seed, soft) / max(abs(sun.y), 0.2));
  return 1.0 - 0.8 * inside * hides * smoothstep(0.0, 0.06, abs(sun.y));
}`, [common]);

/**
 * A great storm in the clouds. storm: its longitude, latitude and half-widths east to west and north to south, or all
 * 0 without one. tint: its colour, and how far its inside has turned. e below is east and north of its middle in
 * half-widths, so that 1 is its red edge.
 */
const storms = wgsl(/* wgsl */ `
const STORM_ROUND = 1.45; // the bands part round a cylinder of this radius

struct Parted {
  p: vec3f,   // where the bands are to be read
  e: vec2f,
  f: vec2f,   // and the same for p
  curl: vec2f,   // how far the eddies west of it have carried this point, in half-widths and half-heights
  squeeze: f32, // and how much closer together they bring what is read there, at least 1
}

fn stormWay(longitude: f32, latitude: f32) -> vec3f {
  return vec3f(cos(latitude) * cos(longitude), sin(latitude), -cos(latitude) * sin(longitude));
}

// Takes the bands round the storm, as a flow goes round a cylinder, which stretches no noise. West of it, where the
// belt is torn up, curls ruffle them as well.
fn partBands(noise: texture_3d<f32>, s: sampler, p: vec3f, storm: vec4f, g: f32) -> Parted {
  let away = atan2(-p.z, p.x) - storm.x;
  let east = away - 6.2831853 * round(away / 6.2831853);
  let e = vec2f(east * cos(storm.y), asin(clamp(p.y, -1.0, 1.0)) - storm.y) / storm.zw;
  // Short of the whole way, or the bands inside would be read along one line, and streak.
  // Fully only to the north: to the south the bands, bent hard, would ring it like a target.
  let side = mix(0.2, 0.6, smoothstep(-0.7, 0.7, e.y / max(length(e), 0.3)));
  let k = side * STORM_ROUND * STORM_ROUND / max(dot(e, e), STORM_ROUND * STORM_ROUND);
  var f = e + e * vec2f(k, -k) * (1.0 - smoothstep(2.5, 5.0, length(e)));
  var curl = vec2f(0.0);
  var squeeze = 1.0;
  if (stormWest(e) > 0.0 && e.y > -0.5 && e.y < 4.0) {
    // Faded to nothing at the edges of the area, which would show as lines.
    let within = smoothstep(-0.5, 0.6, e.y) * (1.0 - smoothstep(3.0, 4.0, e.y));
    let wound = eddies(noise, s, e, storm.z / storm.w, g / storm.w);
    curl = (wound.xy - e) * within;
    squeeze = 1.0 + (wound.z - 1.0) * within;
    f += curl;
  }
  let at = storm.xy + f * storm.zw / vec2f(cos(storm.y), 1.0);
  return Parted(stormWay(at.x, at.y), e, f, curl, squeeze);
}

// How much the belt is torn up here: from the storm's north-west shoulder westwards, fading out further on.
fn stormWest(e: vec2f) -> f32 {
  return smoothstep(-12.0, -6.0, e.x) * (1.0 - smoothstep(-2.0, -0.6, e.x));
}

// Where a point of the torn belt came from: wound round eddies of unlike sizes, scattered through its height, and
// sheared along the flow. aspect: the storm's width for its height, so that eddies are round. z: how much closer the
// winding brings what is read there.
fn eddies(noise: texture_3d<f32>, s: sampler, e: vec2f, aspect: f32, pixel: f32) -> vec3f {
  // East, north, radius in half-heights, and how far round. Three that show from afar, the rest small.
  var each = array<vec4f, 8>(
    vec4f(-1.6, 1.8, 0.42, 1.6), vec4f(-4.4, 1.15, 0.78, -1.3), vec4f(-7.7, 1.55, 0.6, 1.0), vec4f(-2.5, 1.1, 0.2, -2.0),
    vec4f(-3.1, 1.75, 0.16, 2.0), vec4f(-5.9, 1.8, 0.28, 1.7), vec4f(-6.3, 0.75, 0.18, -2.0), vec4f(-9.3, 1.0, 0.24, 1.5),
  );
  var w = vec2f(e.x * aspect, e.y);
  var squeeze = 1.0;
  for (var i = 0; i < 8; i++) {
    let middle = vec2f(each[i].x * aspect, each[i].y);
    let away = w - middle;
    let size = each[i].z;
    if (any(abs(away) > vec2f(2.0 * size))) { continue; }
    // Down to exactly nothing further out: a jump would show as a line.
    let far = dot(away, away) / (size * size);
    let strength = max(exp(-far) - 0.02, 0.0);
    let a = each[i].w * strength;
    squeeze += abs(a) * far;
    w = middle + vec2f(away.x * cos(a) - away.y * sin(a), away.x * sin(a) + away.y * cos(a));
  }
  let shear = detail(noise, s, vec3f(w * vec2f(0.2, 0.45), 0.37), 0.45 * pixel * squeeze);
  let small = detail(noise, s, vec3f(w * vec2f(0.55, 1.1) + shear.xy * 0.5, 0.81), 1.1 * pixel * squeeze);
  w += stormWest(e) * (shear.zw * vec2f(2.4, 0.6) + small.xy * vec2f(0.8, 0.4));
  return vec3f(w.x / aspect, w.y, min(squeeze + 0.3 * stormWest(e), 2.0));
}

// Paints the belt that arches over the storm, its torn part to the west, the pale collar and the storm itself over the
// bands. ruffle: how far the bends of the bands have moved this latitude, in half-heights. tone: and their brightness.
fn paintStorm(
  noise: texture_3d<f32>, s: sampler, below: vec3f, planet: vec3f, at: Parted, storm: vec4f, tint: vec4f, g: f32,
  ruffle: f32, tone: f32,
) -> vec3f {
  let e = at.e;
  let f = at.f;
  let pixel = g / storm.w; // in half-heights
  var c = below;

  // One belt, ruffled like the others. It arches over the storm, which sits in the hollow, stays thin over the top,
  // thickens to the east, and fades into the ordinary bands far off.
  let q = e + at.curl;
  // Less ruffled over the top, where it is thin and must not slip under the collar.
  let y = q.y + ruffle * (0.7 - 0.45 * exp(-q.x * q.x / 3.0));
  let east = smoothstep(0.2, 3.5, q.x);
  let middle = 1.22 + 0.3 * east + 0.73 * exp(-q.x * q.x / 3.2);
  let thick = 0.6 + 0.32 * east - 0.14 * exp(-q.x * q.x / 2.0);
  let reach = smoothstep(-12.0, -7.0, e.x) * (1.0 - smoothstep(6.0, 12.0, e.x));
  let off = abs(y - middle);
  let belt = reach * (1.0 - smoothstep(thick - 0.2, thick + 0.2 + pixel, off));
  let shade = clamp(1.0 + 1.1 * (tone - 1.0), 0.65, 1.18);
  let deep = smoothstep(0.3, 2.5, e.x);
  let brown = planet * shade * mix(vec3f(0.54, 0.32, 0.21), vec3f(0.49, 0.26, 0.18), deep);
  c = mix(c, brown, 0.94 * belt);

  // West of it the belt is torn into curls of brown and cream, with flecks of bluish white, calmer further west. Each
  // noise bends the next only a little, or it would be drawn finer than it says.
  let torn = stormWest(e) * (1.0 - smoothstep(thick, thick + 0.7 + pixel, off));
  if (torn > 0.0) {
    let w = vec2f(q.x * storm.z / storm.w, y);
    let size = pixel; // already widened by the squeeze
    let broad = detail(noise, s, vec3f(w * vec2f(0.25, 0.7), 0.59), 0.45 * size);
    let fine = detail(noise, s, vec3f(w * vec2f(0.8, 1.7) + broad.zw * 0.3, 0.23), 0.85 * size);
    let grit = detail(noise, s, vec3f(w * vec2f(2.5, 5.0) + fine.xy * 0.25, 0.9), 6.0 * size);
    let finer = detail(noise, s, vec3f(w * vec2f(9.0, 17.0) + grit.xy * 0.15, 0.4), 20.0 * size);
    let calm = mix(0.35, 1.0, smoothstep(-9.0, -2.5, e.x));
    let soft = 0.3 * size;
    let pale = smoothstep(-0.14 - soft, 0.34 + soft, broad.x + 1.3 * fine.x + 0.7 * grit.x + 0.4 * finer.x);
    var curls = mix(brown, planet * vec3f(0.96, 0.85, 0.74), pale);
    let fleck = smoothstep(0.08 - soft, 0.2 + soft, fine.y + 0.8 * grit.y);
    curls = mix(curls, planet * vec3f(0.98, 1.04, 1.18), 0.6 * fleck);
    curls *= 1.0 + 0.25 * grit.z + 0.2 * finer.y;
    // Calmer, it is the plain belt again.
    c = mix(c, mix(mix(c, curls, 0.35), curls, calm), 0.9 * torn);
  }

  let r = length(e);
  if (r >= 4.6) { return c; }
  // Turned with the flow, and wound more the further out, so that strands trail as it goes round anticlockwise. Read
  // in these coordinates, which have no seam, and are smooth in the middle.
  let angle = 2.6 * sqrt(r * r + 0.1) - tint.w;
  let turned = vec2f(e.x * cos(angle) - e.y * sin(angle), e.x * sin(angle) + e.y * cos(angle));
  let around = vec3f(turned * 0.22, sqrt(r * r + 0.04) * 0.75);
  let broad = detail(noise, s, around, 0.9 * pixel);
  // Broad arms, which still show from where a flight ends.
  let arms = detail(noise, s, around * vec3f(0.65, 0.65, 0.6) + 0.15, 0.55 * pixel);
  let strands = detail(noise, s, around * 2.7 + broad.xyz * 0.25 + 0.4, 3.2 * pixel);
  let fine = detail(noise, s, around * 9.0 + strands.xyz * 0.3 + 0.7, 11.0 * pixel);
  let finest = detail(noise, s, around * 34.0 + fine.xyz * 0.3 + 0.2, 41.0 * pixel);
  let wobble = 0.16 * broad.w + 0.1 * strands.w + 0.04 * fine.w;

  // The collar: the planet's own cream, a little paler. It shows where it presses into the belt, in the north and
  // north-east, and elsewhere melts away into the zone round it, unevenly.
  let north = smoothstep(-0.3, 0.8, (e.y + 0.5 * e.x) / max(r, 0.5));
  // Its unevenness comes from noise that is not wound, which would draw rings round the storm.
  let lumps = detail(noise, s, vec3f(e * vec2f(0.3, 0.42), 0.71), 0.42 * pixel);
  let wide = r + 0.7 * lumps.x;
  let collar = 1.0 - smoothstep(mix(0.9, 1.3, north) - pixel, mix(2.4, 1.65, north) + pixel, wide);
  let cream = planet * vec3f(1.09, 1.08, 1.05) * (1.0 + 0.6 * lumps.y);
  c = mix(c, cream, collar * clamp(mix(0.42, 0.88, north) + 1.7 * lumps.z, 0.0, 1.0));
  // Orange drifts off the edge in places, drawn out by the flow.
  let drift = smoothstep(0.02, 0.17, strands.y + 0.8 * broad.x) * (1.0 - smoothstep(1.0, 1.75 + pixel, r));
  c = mix(c, tint.rgb * vec3f(1.2, 1.7, 2.0), 0.6 * drift);
  let low = e.y + 0.35 + wobble - 0.06 * e.x;
  let tongue = smoothstep(0.5, 1.6, e.x) * (1.0 - smoothstep(2.0, 4.5, e.x)) * exp(-low * low * (3.0 + 2.0 * e.x));
  c = mix(c, planet * vec3f(1.14, 1.08, 1.0), 0.8 * tongue);

  // The storm: red-orange, darker in the middle, paler towards its soft edge.
  let soft = clamp(pixel, 0.09, 0.9);
  let edge = r + 0.6 * wobble + 0.09 * strands.x;
  let red = 1.0 - smoothstep(1.0 - soft, 1.0 + soft, edge);
  if (red > 0.0) {
    var inside = mix(tint.rgb, tint.rgb * vec3f(0.80, 0.62, 0.60), 0.8 * (1.0 - smoothstep(0.0, 0.75, r + wobble)));
    inside = mix(inside, tint.rgb * vec3f(1.15, 1.6, 1.9), 0.45 * smoothstep(0.65, 1.05, edge));
    inside *= clamp(1.0 + 1.3 * arms.x + 1.0 * broad.x + 1.6 * strands.x + 0.8 * fine.x + 0.45 * finest.x, 0.5, 1.5);
    inside = mix(inside, tint.rgb * vec3f(0.62, 0.45, 0.45), 0.6 * smoothstep(0.02, 0.17, strands.z + 0.7 * arms.y));
    inside = mix(inside, tint.rgb * vec3f(1.2, 1.75, 2.0), 0.45 * smoothstep(0.03, 0.18, arms.z + 0.6 * strands.y));
    // Thin darker threads wound along the flow.
    inside *= 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.1 + pixel, abs(strands.z + 0.4 * fine.z))) * (1.0 - smoothstep(0.015, 0.05, 3.2 * pixel));
    c = mix(c, inside, red);
  }
  return c;
}`, [common]);

/** Worlds of cloud, with bands around their axis, and rings if they have any. ball.w: how strongly the bands show. */
export const gas = wgslFn(/* wgsl */ `
fn gasLight(
  ${PARAMETERS}, storm: vec4f, tint: vec4f,
) -> vec4f {
  let m = meetBall(ray, forward, toward, ball, pixelAngle);
  var planet = vec4f(0.0);
  if (m.cover > 0.0) {
    var p = m.normal;
    let g = m.grain;
    let contrast = ball.w;

    // A few long-lived storms, which wind up the bands around them. None near the great one.
    var great = vec3f(0.0);
    if (storm.z > 0.0) { great = stormWay(storm.x, storm.y); }
    var oval = 0.0;
    for (var i = 0; i < 4; i++) {
      let k = f32(i);
      let height = 0.16 + 0.40 * fract(k * 0.618 + seed.x);
      let middle = pointAt(select(-height, height, (i & 1) == 1), fract(k * 0.7549 + seed.y));
      if (dot(p, middle) < 0.7 || (storm.z > 0.0 && dot(middle, great) > 0.85)) { continue; }
      let east = normalize(vec3f(middle.z, 0.0, -middle.x));
      let size = (0.45 + 0.65 * fract(k * 0.414 + seed.z)) * vec2f(0.17, 0.075);
      let away = p - middle;
      let e = vec2f(dot(away, east), away.y) / size;
      let strength = exp(-1.4 * dot(e, e));
      let c = cos(2.6 * strength); let n = sin(2.6 * strength);
      let wound = (vec2f(e.x * c - e.y * n, e.x * n + e.y * c) - e) * size;
      p += east * wound.x + vec3f(0.0, wound.y, 0.0);
      oval = max(oval, strength);
    }

    // Only near the great storm is there anything more to do.
    var at: Parted;
    let near = storm.z > 0.0 && dot(m.normal, great) > 0.4;
    if (near) {
      at = partBands(noise, s, p, storm, g);
      p = at.p;
    }
    // The eddies squeeze the bands together, so read them as for coarser pixels there.
    var blur = g;
    if (near) { blur = g * at.squeeze; }

    let bend = detail(noise, s, p * 0.8 + seed, 0.8 * blur);
    let curl = detail(noise, s, TURN * p * 2.9 + bend.xyz * 0.3 + seed.yzx, 2.9 * blur);
    // Drawn out along the bands.
    let drawn = p * vec3f(1.0, 5.0, 1.0) + curl.xyz * vec3f(0.12, 0.4, 0.12);
    let wisps = detail(noise, s, drawn * 1.6 + seed.zxy, 8.0 * blur);
    let threads = detail(noise, s, drawn * 6.1 + seed.yxz, 30.5 * blur);
    let hairs = detail(noise, s, drawn * 23.0 + seed, 115.0 * blur);
    let y = p.y + 0.045 * bend.w + 0.07 * curl.w + 0.05 * wisps.w + 0.02 * threads.w;
    let bands = detail(noise, s, vec3f(seed.x, y * 0.95 + seed.y, seed.z), 0.95 * blur);
    let stripes = detail(noise, s, vec3f(seed.z, y * 3.1 + seed.x, seed.y), 3.1 * blur);

    let tone = 1.0 + contrast * (1.7 * bands.x + 1.2 * stripes.y + 0.7 * wisps.x + 0.6 * threads.x + 0.5 * hairs.x);
    // Where the bands are too fine to see, their average remains.
    let dark = contrast * mix(smoothstep(-0.03, 0.20, bands.z + 0.6 * stripes.z + 0.3 * wisps.z), 0.35, smoothstep(0.015, 0.06, 3.1 * blur));
    var surface = colour * clamp(tone, 0.4, 1.5) * mix(vec3f(1.0), vec3f(0.80, 0.58, 0.42), dark);
    surface = mix(surface, colour * vec3f(1.05, 0.72, 0.55), 0.6 * contrast * smoothstep(0.35, 0.9, oval));
    if (near) { surface = paintStorm(noise, s, surface, colour, at, storm, tint, blur, (y - p.y) / storm.w, tone); }

    let lit = dot(m.normal, sun);
    var day = max((lit + 0.06) / 1.06, 0.0);
    if (rings.y > 0.0) { day *= ringShade(noise, s, m.normal, sun, rings, seed, g); }
    let light = surface * (day * SUNLIGHT + 0.0010) * mix(0.38, 1.0, pow(m.facing, 0.6));
    planet = vec4f(light, 1.0) * m.cover;
  }
  if (rings.x > 0.0) {
    let ring = meetRings(noise, s, ray, toward, ball.x, sun, colour, seed, rings, m.pixel);
    // The plane of the rings holds the centre, so this alone tells which is in front.
    if (ring.distance < m.middle) { planet = ring.light + planet * (1.0 - ring.light.a); }
    else { planet = planet + ring.light * (1.0 - planet.a); }
  }
  return planet * ball.z;
}`, [ringParts, storms]);
