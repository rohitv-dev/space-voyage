/**
 * A star in detail, as its StarLook says: granules and their network, a darkened rim, spots, loops over them,
 * prominences and an uneven corona. It is today's star (star.wgsl.ts) where far is 0.
 *
 * table (SunTable): rows 0..5 a group of spots, two texels of direction and radius; rows 6..11 a prominence, its middle
 * and half-width, then the way it runs and its height. Directions follow the body's axes, lengths are in its radii.
 * counts: groups, prominences, the group that flares and how brightly. look: size of a granule, the share of the far
 * detail (far) and of the finer (near) that shows, and how far the surface has turned. time: seconds, mod 3600.
 */
import { wgsl, wgslFn } from 'three/tsl';
import { common } from './common.wgsl';
import { wgslNumber } from './inputs';
import { MOST_GROUPS } from '../../world/starLook';
import { starLooks } from './star.wgsl';
import { CORONA, STARLIGHT } from './visible';

const sunParts = wgsl(/* wgsl */ `
const STAR_LIGHT = ${wgslNumber(STARLIGHT)};
const PROMINENCE_ROW = ${MOST_GROUPS};
const WHOLE_TURN = 6.2831853;

// pow is undefined for a negative number.
fn squared(x: f32) -> f32 { return x * x; }

// One wave each 3600 seconds, so that the pictures run on where time starts again.
fn hourly(time: f32) -> f32 { return time * WHOLE_TURN / 3600.0; }

// The noise repeats each unit of its point, with features from a quarter of that down.

// Granules: cells of rising gas with dark lanes between, about 1 on average. x: in granules.
fn granules(x: vec3f, time: f32) -> f32 {
  let cell = floor(x);
  var first = 9.0;
  var second = 9.0;
  var warmth = 0.0;
  for (var i = 0; i < 27; i++) {
    let at = cell + vec3f(vec3i(i % 3, (i / 3) % 3, i / 9) - 1);
    let h = hash3(vec3i(at));
    // Each wanders and changes over some minutes.
    let centre = at + 0.5 + 0.38 * sin(h * WHOLE_TURN + hourly(time) * floor(6.0 + 7.0 * h.zxy));
    let d = distance(centre, x);
    if (d < first) { second = first; first = d; warmth = h.x; }
    else if (d < second) { second = d; }
  }
  let lane = smoothstep(0.0, 0.3, second - first);
  return (0.55 + 0.45 * lane) * (1.15 - 0.35 * first) * (0.8 + 0.4 * warmth) / 0.772;
}

// The face of a hot star (StarLook.mottle), as a brightness around 1: broad patches of the convection far below, which
// slowly form and fade, broad waves of a pulsation passing over them, and close up a finer unevenness. Each moves round
// a small ring or runs whole waves an hour, so that all comes back where time starts again, and none is finer than
// the pixels.
fn swell(noise: texture_3d<f32>, s: sampler, q: vec3f, grain: f32, seed: vec3f, time: f32) -> f32 {
  let a = hourly(time) * 36.0;
  let drift = 0.14 * vec3f(sin(a), cos(a), sin(a + 2.0));
  let bend = detail(noise, s, q * 0.6 + seed.zxy + drift.yzx, 0.6 * grain);
  let great = detail(noise, s, q * 0.85 + bend.xyz * 0.3 + seed + drift, 0.85 * grain);
  let lesser = detail(noise, s, TURN * q * 1.9 + bend.yzw * 0.3 + seed.yzx - drift, 1.9 * grain);
  let wave = sin(dot(q, vec3f(4.1, 2.3, -1.7)) + hourly(time) * 83.0 + seed.x * WHOLE_TURN)
    + sin(dot(q, vec3f(-2.2, 3.9, 2.8)) - hourly(time) * 61.0) + sin(dot(q, vec3f(1.4, -2.6, 4.4)) + hourly(time) * 47.0);
  var v = 1.0 + 0.8 * great.x + 0.55 * lesser.y + 0.022 * wave;
  // Comes in as the camera nears.
  let close = 1.0 - smoothstep(0.0015, 0.005, grain);
  if (close > 0.0) {
    let fine = detail(noise, s, TURN * TURN * q * 5.0 + bend.xyz * 0.6 + seed + 2.0 * drift, 5.0 * grain);
    let finer = detail(noise, s, TURN * q * 13.0 + fine.xyz * 0.25 + seed.zxy - 3.0 * drift, 13.0 * grain);
    let finest = detail(noise, s, q * 42.0 + finer.xyz * 0.3 + seed.yzx + 4.0 * drift, 42.0 * grain);
    v += close * (0.18 * fine.y + 0.18 * finer.x + 0.16 * finest.z);
  }
  return v;
}

// light, and how much of a spot lies here, 0..1.
struct Face { light: vec3f, spot: f32 }

// The surface. p: on the ball along the body's axes. q: the same, turned back with the surface.
// made: the strengths of the grains and of the broad unevenness, of the streamers and of the wind (StarLook).
fn sunFace(noise: texture_3d<f32>, s: sampler, table: texture_2d<f32>, p: vec3f, q: vec3f, facing: f32, grain: f32, colour: vec3f, seed: vec3f, rim: vec3f, power: vec3f, face: vec4f, counts: vec4f, look: vec4f, made: vec4f, time: f32, flareTone: vec3f) -> Face {
  // The limb. face: the colour of the middle, and in w the share of today's mean light that the disc keeps, as the
  // exposure meters it.
  let mean = rim + (1.0 - rim) * 2.0 / (2.0 + power);
  let before = colour * (1.0 - vec3f(0.42, 0.56, 0.72) / 3.0) * STAR_LIGHT * 1.15;
  let weight = vec3f(0.35, 0.5, 0.15);
  let tint = face.rgb * face.w * dot(weight, before) / dot(weight, face.rgb * mean);
  let limb = rim + (1.0 - rim) * pow(vec3f(clamp(facing, 0.0, 1.0)), power);
  let edge = 1.0 - clamp(facing, 0.0, 1.0);

  var bright = 1.0;
  var stain = vec3f(1.0);
  var spotted = 0.0;
  // Broad mottling and the network of large cells, which show from further off than the granules.
  let near = look.z;
  let wide = detail(noise, s, q * 1.7 + seed.yzx, 1.7 * grain);
  bright += 0.16 * wide.x;
  var lanes = 0.0;
  if (near > 0.0) {
    let bend = detail(noise, s, q * 6.0 + seed.zxy, 6.0 * grain);
    let net = detail(noise, s, TURN * q * 3.3 + bend.xyz * 0.05 + seed, 3.3 * grain);
    let small = detail(noise, s, TURN * TURN * q * 9.0 + seed.yzx, 9.0 * grain);
    // Where the noise crosses 0: a net of thin bright seams, gone where it cannot be resolved.
    lanes = (1.0 - smoothstep(0.0, 0.09, abs(net.x))) * smoothstep(0.0, 0.01, abs(net.x) + abs(net.y));
    bright += near * (0.15 * (lanes - 0.3) + 0.24 * small.y + 0.14 * bend.w);
  }
  let fineness = look.x / grain; // drawn pixels across a granule
  let shows = smoothstep(1.6, 3.2, fineness);
  if (shows > 0.0 && made.x > 0.0) {
    let warp = detail(noise, s, q * 70.0 + seed, 0.0);
    bright *= 1.0 + shows * 0.85 * (granules(q / look.x + warp.xyz * 1.6, time) - 1.0);
  }
  // Bright patches, seen mostly towards the rim.
  bright += 0.28 * lanes * edge * edge * near;
  if (made.x < 1.0) { bright = 1.0 + (bright - 1.0) * made.x; }
  var flare = vec3f(0.0);
  for (var i = 0; i < i32(counts.x); i++) {
    let lead = textureLoad(table, vec2i(0, i), 0);
    let follow = textureLoad(table, vec2i(1, i), 0);
    let mid = normalize(lead.xyz + follow.xyz);
    let from_mid = p - mid;
    let away = length(from_mid);
    if (away > 0.24) { continue; }
    let own = seed + f32(i) * vec3f(0.137, 0.291, 0.443);
    let ragged = detail(noise, s, from_mid * 6.0 + own, 6.0 * grain);
    // The active region: a bright speckled patch.
    let region = 1.0 - smoothstep(0.03, 0.17, away + 0.22 * ragged.x);
    if (region > 0.0) {
      let speckle = detail(noise, s, from_mid * 24.0 + own.zxy, 24.0 * grain);
      bright += region * smoothstep(0.02, 0.22, speckle.x + 0.4 * ragged.y) * (0.12 + 0.6 * edge);
      // Small dark pores, strewn between the two.
      let pore = smoothstep(0.2, 0.3, speckle.y) * region * smoothstep(0.1, 0.02, away);
      stain *= 1.0 - pore * vec3f(0.6, 0.72, 0.8);
    }
    for (var j = 0; j < 2; j++) {
      var spot = lead;
      if (j == 1) { spot = follow; }
      let v = p - spot.xyz;
      var d = length(v);
      if (d > spot.w * 1.6) { continue; }
      let shape = detail(noise, s, v * 14.0 + own.yzx + f32(j) * 0.31, 14.0 * grain);
      let fray = detail(noise, s, v * 55.0 + own, 55.0 * grain);
      d *= 1.0 + 0.3 * shape.x + 0.06 * fray.x;
      // Streaks that run out from the middle.
      let east = normalize(cross(spot.xyz, vec3f(0.0, 1.0, 0.0)));
      let north = cross(east, spot.xyz);
      let round = atan2(dot(v, north), dot(v, east));
      let streak = detail(noise, s, vec3f(cos(round) * 0.7, sin(round) * 0.7, d * 4.0) + own, 25.0 * grain).x;
      let fibre = detail(noise, s, vec3f(cos(round) * 1.9, sin(round) * 1.9, d * 9.0) + own.zxy, 70.0 * grain).y;
      let soft = max(grain, 0.001);
      // Fibres of many lengths, which thin out into the surface round them.
      let penumbra = 1.0 - smoothstep(spot.w * 0.82 - soft, spot.w * 1.14 + soft, d * (1.0 + 0.2 * streak + 0.25 * fibre));
      let core = spot.w * (0.42 + 0.3 * fray.y);
      let umbra = 1.0 - smoothstep(core - soft - 0.003, core + soft + 0.003, d * (1.0 + 0.3 * fibre));
      let shade = vec3f(0.36, 0.25, 0.22) * clamp(1.15 + 1.2 * streak + 1.5 * fibre, 0.6, 1.7);
      stain *= mix(vec3f(1.0), mix(shade, vec3f(0.005, 0.003, 0.003), umbra), penumbra);
      spotted = max(spotted, max(umbra, 0.6 * penumbra));
    }
    // A flare: a small knot and two broken ribbons between the spots, swelling slowly.
    if (i == i32(counts.z) && counts.w > 0.0) {
      let along = normalize(follow.xyz - lead.xyz);
      let across = cross(mid, along);
      let torn = detail(noise, s, from_mid * 30.0 + own.yzx, 30.0 * grain);
      let x = dot(from_mid, along) + 0.012 * torn.x;
      let y = dot(from_mid, across) + 0.012 * torn.y;
      let ribbons = exp(-squared((abs(y) - 0.011) / 0.005) - squared(x / 0.028));
      let knot = exp(-dot(vec2f(x - 0.006, y), vec2f(x - 0.006, y)) / (0.012 * 0.012));
      flare += counts.w * (ribbons * (0.4 + 2.0 * max(torn.z, 0.0)) + knot) * flareTone * STAR_LIGHT * 1.2;
    }
  }
  // Hotter gas is yellower, cooler redder.
  var light = tint * limb * pow(vec3f(clamp(bright, 0.2, 2.2)), vec3f(0.8, 1.35, 2.0)) * stain + flare;
  // But on a hot star what is darker is a deeper blue, and what is brighter nearer to white.
  if (made.y > 0.0) {
    let v = 1.0 + made.y * (swell(noise, s, q, grain, seed, time) - 1.0);
    light *= pow(vec3f(clamp(v, 0.55, 1.5)), vec3f(1.6, 1.25, 0.8));
  }
  return Face(light, spotted);
}

// The span of a ray within a ball, no nearer than the camera and no further than most.
fn within(origin: vec3f, ray: vec3f, centre: vec3f, radius: f32, most: f32) -> vec2f {
  let o = origin - centre;
  let b = dot(o, ray);
  let d = b * b - dot(o, o) + radius * radius;
  if (d <= 0.0) { return vec2f(1.0, 0.0); }
  return vec2f(max(-b - sqrt(d), 0.0), min(-b + sqrt(d), most));
}

// The gas of the prominences along a ray: arches over two feet, thin from side to side, ragged, with threads hanging.
// Nothing averages over frames, so nothing may be finer than the steps along the ray: what a step would jump over is
// widened along the ray, which leaves its light the same, and the threads there give way to their mean.
fn prominenceGas(noise: texture_3d<f32>, s: sampler, table: texture_2d<f32>, origin: vec3f, ray: vec3f, most: f32, count: i32, seed: vec3f, time: f32, pixel: f32) -> f32 {
  var gas = 0.0;
  // The mean of the threads' brightness and of what hangs, and both where the pixels are too coarse for any noise.
  let sharp = 1.0 - smoothstep(0.015, 0.06, 22.0 * pixel);
  let plain_fine = mix(0.55, 0.614, sharp);
  let plain_hung = 0.24 * sharp;
  for (var i = 0; i < count; i++) {
    let at = textureLoad(table, vec2i(0, PROMINENCE_ROW + i), 0);
    let run = textureLoad(table, vec2i(1, PROMINENCE_ROW + i), 0);
    let middle = at.xyz;
    let along = run.xyz;
    let across = cross(middle, along);
    let half = at.w;
    let height = run.w;
    // No gas is further above the surface.
    let tall = 1.45 * height + 0.07;
    var span = within(origin, ray, middle * (1.0 + 0.6 * height), length(vec2f(half, 0.8 * height)) + 0.04, most);
    // Only near the plane of the arch.
    let off = dot(origin, across);
    let lean = dot(ray, across);
    if (abs(lean) > 1e-5) {
      let a = (-0.04 - off) / lean;
      let b = (0.04 - off) / lean;
      span = vec2f(max(span.x, min(a, b)), min(span.y, max(a, b)));
    } else if (abs(off) > 0.04) { continue; }
    let low = within(origin, ray, vec3f(0.0), 1.0 + tall, most);
    span = vec2f(max(span.x, low.x), min(span.y, low.y));
    // And between its two ends, as far out as the sway takes them.
    let reach = half * (1.1 + 0.25 * tall / height);
    for (var j = 0; j < 2; j++) {
      let wall = along * (cos(reach) * f32(1 - 2 * j)) - middle * sin(reach);
      let start = dot(origin, wall);
      let gain = dot(ray, wall);
      if (gain > 1e-6) { span.y = min(span.y, -start / gain); }
      else if (gain < -1e-6) { span.x = max(span.x, -start / gain); }
      else if (start > 0.0) { span.y = span.x; }
    }
    if (span.y <= span.x) { continue; }
    // More samples over a longer way.
    let samples = i32(clamp(ceil((span.y - span.x) / 0.005), 24.0, 80.0));
    let step = (span.y - span.x) / f32(samples);
    let own = seed + f32(i) * vec3f(0.31, 0.17, 0.53);
    var sum = 0.0;
    for (var k = 0; k < samples; k++) {
      let p = origin + ray * (span.x + (f32(k) + 0.5) * step);
      let r = length(p);
      let h = r - 1.0;
      if (h <= 0.0) { continue; }
      let x = dot(p, middle);
      let y = dot(p, along);
      var u = atan2(y, x) / half;
      // It sways slowly, more at the top.
      u += 0.25 * h / height * sin(hourly(time) * (31.0 + 5.0 * f32(i)) + h * 14.0 + f32(i));
      let bend = max(1.0 - u * u, 0.0);
      if (abs(u) >= 1.1 || h > 1.45 * height * bend + 0.07) { continue; }
      let rough = detail(noise, s, vec3f(u * half * 4.0, h * 5.0, 0.0) + own, 0.0);
      // How fast the ray goes along the arch (in u), up, and down with the arch's top.
      let turn = (x * dot(ray, along) - y * dot(ray, middle)) / (max(x * x + y * y, 1e-6) * half);
      let rise = dot(p, ray) / r;
      let fall = select(0.0, -2.0 * u * height * turn, bend > 0.0);
      // Threads that pass by within a step or so are not read.
      let moved = step * length(vec3f(2.5 * half * turn, 22.0 * (rise - fall), 9.0 * lean));
      let shows = 1.0 - smoothstep(0.035, 0.15, moved);
      var fine = plain_fine;
      var hung = plain_hung;
      if (shows > 0.0) {
        let strands = detail(noise, s, vec3f(u * half * 2.5, (h - height * bend) * 22.0, dot(p, across) * 9.0) + own.zxy, 22.0 * pixel);
        fine = mix(plain_fine, clamp(0.55 + 4.0 * strands.x, 0.0, 2.0), shows);
        hung = mix(plain_hung, smoothstep(0.02, 0.2, strands.y), shows);
      }
      let top = height * bend * (1.0 + 0.9 * rough.x);
      let thick = 0.012 + 0.022 * abs(rough.y);
      let first = length(vec2f(thick, 0.7 * step * (rise - fall)));
      let second = length(vec2f(0.6 * thick, 0.7 * step * (rise - 0.55 * fall)));
      let arch = thick / first * exp(-squared((h - top) / first)) + 0.42 * thick / second * exp(-squared((h - 0.55 * top - 0.05 * rough.z) / second));
      let hanging = hung * (1.0 - smoothstep(0.7 * top, max(top, 1e-4), h)) * 0.7;
      let side = dot(p, across) + 0.04 * rough.w;
      let ends = 1.0 - smoothstep(0.85, 1.1, abs(u));
      sum += (arch + hanging) * fine * exp(-squared(side / 0.012)) * ends;
    }
    gas += sum * step;
  }
  return gas;
}

// Fine loops over each group of spots, from about one spot to about the other: bundles of thin strands of uneven light,
// fanned out and fainter towards the top. Each bundle is one curve, drawn in pieces, and its strands are lines beside it,
// found from how far a ray passes to one side. Strands thinner than a pixel widen and merge into a sheet of the same
// light. All of their light, what flares, which is in the low ones, and how much of a bundle lies here.
fn loopLight(table: texture_2d<f32>, origin: vec3f, ray: vec3f, most: f32, counts: vec4f, pixel: f32) -> vec3f {
  var sum = vec3f(0.0);
  let width = max(0.0009, 0.8 * pixel);
  for (var i = 0; i < i32(counts.x); i++) {
    let lead = textureLoad(table, vec2i(0, i), 0);
    let follow = textureLoad(table, vec2i(1, i), 0);
    let mid = normalize(lead.xyz + follow.xyz);
    let span = within(origin, ray, mid * 1.04, 0.19, most);
    if (span.y <= span.x) { continue; }
    let along = normalize(follow.xyz - lead.xyz);
    let across = cross(mid, along);
    for (var k = 0; k < 6; k++) {
      let h = hash3(vec3i(i, k, 17));
      let g = hash3(vec3i(k, i, 53));
      // The feet stand outside the dark hearts, to the sides.
      let side = select(-1.0, 1.0, k % 2 == 0);
      let start = lead.xyz + along * lead.w * (0.3 + 0.8 * h.x) + across * side * lead.w * (0.55 + 0.9 * h.y);
      let end = follow.xyz - along * follow.w * (0.8 * g.x - 0.2) + across * side * follow.w * (0.4 + 1.3 * g.y);
      let height = 0.028 + 0.075 * h.z * h.z;
      let bow = across * side * 0.03 * g.z;
      let wide = 0.014 * (0.6 + 0.8 * h.y);
      // For each leg, which overlap at the top: how close the ray passes (squared), how far along the loop, the way to
      // it, and how far (squared) that lies beyond the leg's end.
      var near = vec2f(1.0);
      var place = vec2f(0.0);
      var past = vec2f(0.0);
      var depth = vec2f(0.0); // how far behind the surface
      var to = array<vec3f, 2>(vec3f(0.0), vec3f(0.0));
      var last = normalize(start);
      for (var n = 1; n <= 14; n++) {
        let t = f32(n) / 14.0;
        let arch = sin(3.14159265 * t);
        let next = normalize(mix(start, end, t)) * (1.0 + height * arch) + bow * arch;
        // The closest that the ray passes this piece.
        let w = last - origin;
        let e = next - last;
        let a = w - ray * dot(w, ray);
        let b = e - ray * dot(e, ray);
        let u = clamp(-dot(a, b) / max(dot(b, b), 1e-12), 0.0, 1.0);
        let far = dot(w + e * u, ray);
        last = next;
        if (far <= 0.0) { continue; }
        let d = a + b * u;
        let d2 = dot(d, d);
        for (var leg = 0; leg < 2; leg++) {
          if ((leg == 0 && n > 8) || (leg == 1 && n < 7) || d2 >= near[leg]) { continue; }
          near[leg] = d2;
          place[leg] = (f32(n - 1) + u) / 14.0;
          to[leg] = d;
          depth[leg] = far - most;
          let over = (leg == 0 && n == 8 && u == 1.0) || (leg == 1 && n == 7 && u == 0.0);
          past[leg] = select(0.0, squared(dot(d, b)) / max(dot(b, b), 1e-12), over);
        }
      }
      let reach = 1.5 * wide + 3.0 * width;
      var best = 0.0;
      var bed = 0.0;
      for (var leg = 0; leg < 2; leg++) {
        if (near[leg] > reach * reach) { continue; }
        let t = place[leg];
        let up = sin(3.14159265 * t);
        let ahead = cos(3.14159265 * t);
        // Across the loop as the camera sees it, shrinking to nothing where it is seen end on.
        let flat = cross(ray, normalize(end - start + (mid * height + bow) * 3.14159265 * ahead));
        let aside = flat / max(length(flat), 0.3);
        let off = dot(to[leg], aside);
        // The strands lie round the curve, fanned out most at the top.
        let fan = wide * (0.3 + 0.7 * up);
        let p = fan * dot(across, aside);
        let q = fan * dot(mid * up - along * ahead, aside);
        var light = 0.0;
        for (var j = 0; j < 9; j++) {
          let n = f32(j);
          let x = off + p * (2.0 * fract(n * 0.618 + g.y) - 1.0) + q * (2.0 * fract(n * 0.414 + h.y) - 1.0);
          let flow = 0.65 + 0.35 * sin(t * (6.0 + 9.0 * fract(n * 0.73 + g.z)) + n * 2.4 + WHOLE_TURN * h.x);
          let own = fract(n * 0.73 + h.x);
          light += exp(-squared(x / width)) * (0.1 + 2.0 * own * own * own) * flow;
        }
        let soft = length(vec2f(0.75 * wide, width));
        // Gone smoothly into the surface, and where the curve is seen end on, which the offset to one side cannot
        // tell, kept to what lies near it.
        let hidden = smoothstep(0.0, wide, depth[leg]);
        let lost = exp(-max(near[leg] - off * off, 0.0) / squared(0.5 * wide)) * (0.3 + 0.7 * min(length(flat) / 0.3, 1.0));
        let ends = smoothstep(0.0, 0.16, min(t, 1.0 - t)) * exp(-past[leg] / (squared(0.15 * wide) + width * width)) * (1.0 - hidden) * lost;
        best = max(best, light * 0.55 * (0.0009 / width) * ends * (1.0 - 0.45 * up));
        bed = max(bed, 0.75 * wide / soft * exp(-squared(off / soft)) * ends);
      }
      let shine = best * (0.6 + 0.8 * g.x);
      sum.x += shine;
      sum.z += bed;
      if (i == i32(counts.z) && height < 0.055) { sum.y += shine * counts.w; }
    }
  }
  return sum;
}

// How much of the glow that spreads from the disc may show round and over it, 0..1 (the frame's alpha): little, so that
// spots stay dark, the rim deep and the corona plain. shares: what shows over the disc and just beside it.
fn veil(miss: f32, cover: f32, shares: vec2f) -> f32 {
  return mix(mix(shares.y, 1.0, smoothstep(2.0, ${wgslNumber(CORONA)}, miss)), shares.x, cover);
}

// The corona: the thin gas of starAir, drawn out into pale uneven streamers. way: out from the star's middle.
fn corona(noise: texture_3d<f32>, s: sampler, angle: f32, distance: f32, way: vec3f, colour: vec3f, seed: vec3f, pale: vec3f) -> vec3f {
  let broad = detail(noise, s, way * 0.5 + seed, 0.0);
  let lesser = detail(noise, s, TURN * way * 1.3 + seed.yzx, 0.0);
  let rays = detail(noise, s, way * 2.4 + seed.zxy, 0.0);
  // Fewer towards the poles.
  let streamer = clamp(0.45 + 2.4 * broad.x + 2.0 * lesser.y, 0.0, 1.5) * (1.0 - 0.4 * way.y * way.y);
  let inner = starAir(angle, distance, colour) * pale * (0.06 + 0.32 * streamer * streamer) * clamp(1.0 + 0.8 * rays.x, 0.6, 1.4);
  // And thin tails that reach further out, to nothing at the edge of the box.
  let gas = (3.14159265 - angle) / (3.14159265 * max(distance * sin(angle), 1e-3));
  let fade = smoothstep(1.0 / ${wgslNumber(CORONA)}, 0.6, gas);
  let tail = pale * STAR_LIGHT * 0.012 * pow(clamp(gas, 0.0, 1.0), 1.4) * fade * streamer * streamer * streamer * clamp(1.0 + 1.0 * rays.y, 0.5, 1.5);
  return inner + tail;
}

// Round a hot star in place of streamers: a soft glow, and in it a very faint wind drifting outwards, both imagined.
// Two copies of broad noise take turns, each fading in and out as it moves, so that nothing jumps.
fn windGlow(noise: texture_3d<f32>, s: sampler, angle: f32, distance: f32, way: vec3f, seed: vec3f, pale: vec3f, time: f32) -> vec3f {
  let gas = (3.14159265 - angle) / (3.14159265 * max(distance * sin(angle), 1e-3));
  let fade = smoothstep(1.0 / ${wgslNumber(CORONA)}, 0.5, gas);
  if (fade <= 0.0) { return vec3f(0.0); }
  let near = clamp(gas, 0.0, 1.0);
  let out = 1.0 / max(gas, 1.0 / ${wgslNumber(CORONA)});
  var flow = 0.0;
  for (var i = 0; i < 2; i++) {
    let phase = fract(time / 40.0 + 0.5 * f32(i));
    let at = way * (1.1 + 0.35 * (out - 2.0 * phase)) + seed + f32(i) * vec3f(0.37, 0.59, 0.71);
    flow += detail(noise, s, at, 0.0).x * (1.0 - abs(2.0 * phase - 1.0));
  }
  let streaks = clamp(1.0 + 1.1 * flow, 0.7, 1.3);
  // Thinner still from close by, where it would lie over the whole sky like fog.
  let thin = mix(0.4, 1.0, smoothstep(1.5, 7.0, distance));
  return pale * STAR_LIGHT * thin * (0.085 * pow(near, 7.0) + 0.05 * pow(near, 3.0) * streaks) * fade;
}
`, [common, starLooks]);

export const sunLight = wgslFn(/* wgsl */ `
fn sunLight(
  noise: texture_3d<f32>, s: sampler, table: texture_2d<f32>, ray: vec3f, forward: vec3f, toward: vec3f, colour: vec3f, seed: vec3f,
  ball: vec4f, pixelAngle: f32, rim: vec3f, power: vec3f, made: vec4f, face: vec4f, gas: vec3f, coronaTone: vec3f, loopTone: vec3f, underTone: vec3f, flareTone: vec3f, counts: vec4f, look: vec4f, activity: f32,
  time: f32,
) -> vec4f {
  let m = meetBall(ray, forward, toward, ball, pixelAngle);
  let far = look.y;
  let near = look.z;
  let up = vec3f(0.0, 1.0, 0.0);
  // The way out to where the ray passes closest, or to the camera if it only goes away.
  var way = m.closest;
  if (m.middle < 0.0) { way = -toward * ball.x; }
  way = turnAbout(way / max(length(way), 1e-4), up, -look.w);
  var glow = starAir(m.angle, ball.x, colour);
  if (m.cover < 1.0) {
    var around = vec3f(0.0);
    if (made.z > 0.0) { around = made.z * corona(noise, s, m.angle, ball.x, way, colour, seed, coronaTone); }
    if (made.w > 0.0) { around += made.w * windGlow(noise, s, m.angle, ball.x, way, seed, coronaTone, time); }
    glow = mix(glow, around, far);
  }
  var light = vec3f(0.0);
  var spotted = 0.0;
  if (m.cover > 0.0) {
    let q = turnAbout(m.normal, up, -look.w);
    let found = sunFace(noise, s, table, m.normal, q, m.facing, m.grain, colour, seed, rim, power, face, counts, look, made, time, flareTone);
    light = found.light;
    spotted = found.spot * m.cover;
    // Today's face, which this one takes over from.
    // A star with little grain has none of today's either: pixels said to be huge leave the noise out.
    if (far < 1.0) { light = mix(starFace(noise, s, m.normal, m.facing, select(m.grain, 1.0, made.x < 0.5), colour, seed, ball.w, 0.0), light, far); }
  }
  var out = mix(glow, light, m.cover);

  if (near > 0.0) {
    let origin = -toward * ball.x;
    // What the ball hides is not looked for.
    var most = m.middle + 2.0;
    if (m.miss < 1.0) { most = m.middle - m.facing; }
    let pixel = m.pixel * max(m.middle - 1.0, 0.05);
    let column = prominenceGas(noise, s, table, origin, ray, most, i32(counts.y), seed, time, pixel);
    // Against the sky they glow, and against the face they are dark threads.
    let thick = near * (1.0 - exp(-column * 55.0));
    out *= 1.0 - thick * m.cover * vec3f(0.7, 0.8, 0.85);
    out += gas * STAR_LIGHT * 0.55 * thick * (1.0 - m.cover);
    if (activity > 0.0) {
      let loops = loopLight(table, origin, ray, most, counts, pixel);
      let lit = 1.0 - exp(-loops.x);
      let burst = 1.0 - exp(-loops.y * 1.5);
      // The surface is deepened under each bundle: on a face this bright, added light alone hardly shows.
      out *= 1.0 - (1.0 - exp(-loops.z)) * near * activity * m.cover * (1.0 - spotted) * (1.0 - underTone);
      // Neither over the dark of a spot.
      out += loopTone * STAR_LIGHT * near * activity * (1.0 - spotted) * (1.2 * lit * (1.0 - 0.25 * m.cover) + 0.45 * burst);
    }
  }
  return vec4f(out, m.cover) * ball.z;
}`, [common, starLooks, sunParts]);

/** Drawn after sunLight, into the frame's alpha alone (veil). ball, shares: as above. */
export const sunVeil = wgslFn(/* wgsl */ `
fn sunGlowShare(ray: vec3f, forward: vec3f, toward: vec3f, ball: vec4f, pixelAngle: f32, shares: vec2f) -> vec4f {
  let m = meetBall(ray, forward, toward, ball, pixelAngle);
  // A ray that only goes away passes closest at the camera.
  var miss = m.miss;
  if (m.middle < 0.0) { miss = ball.x; }
  // Away from the star all of it shows: more of it from sideways on, with no edge there.
  let away = smoothstep(0.0, 0.5, -m.middle / ball.x);
  return vec4f(0.0, 0.0, 0.0, mix(1.0, mix(veil(miss, m.cover, shares), 1.0, away), ball.z));
}`, [common, sunParts]);
