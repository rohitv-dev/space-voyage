import { wgsl, wgslFn } from 'three/tsl';
import { volumeDepth } from '../volume.wgsl';

const parts = wgsl(/* wgsl */ `
// Light of gas that flows towards the viewer is beamed up, of gas that flows away down. cosine: of its way with ours.
fn windBeamed(speed: f32, cosine: f32) -> f32 {
  let shift = sqrt(1.0 - speed * speed) / (1.0 - speed * cosine);
  return pow(shift, 1.8);
}

// Where samples are crowded round one spot of a ray: the first and last angle. t = centre + reach * tan(angle).
fn windCrowd(start: f32, end: f32, centre: f32, reach: f32) -> vec2f {
  return vec2f(atan((start - centre) / reach), atan((end - centre) / reach));
}

// Where the ray is inside a ball of this size round the star. Empty if the second is not past the first.
fn windBall(eye: vec3f, ray: vec3f, size: f32) -> vec2f {
  let b = dot(eye, ray);
  let under = b * b - dot(eye, eye) + size * size;
  if (under <= 0.0) { return vec2f(0.0, -1.0); }
  return vec2f(max(-b - sqrt(under), 0.0), -b + sqrt(under));
}

// A thin thread where noise passes its middle, the thinner the sharper.
fn windThread(value: f32, sharp: f32) -> f32 {
  let ridge = max(1.0 - sharp * abs(value - 0.5), 0.0);
  return ridge * ridge;
}

// How far detail of this size shows: gone before it is smaller than a pixel, so that nothing shimmers.
fn windSeen(size: f32, footprint: f32) -> f32 {
  return 1.0 - smoothstep(0.35 * size, size, footprint);
}`);

/**
 * Follows one ray through a young pulsar's cloud. eye and ray are in its axes, in light-years from the star, y along the
 * axis, x to where the jet curls. pixel: the angle one covers, in radians. What is thin is read where the ray meets a
 * surface, so that it stays sharp however near: threads on flat sheets about the equator (a torus with its inner ring,
 * or two arcs), the jets' strands on a sheet that turns with the camera, and the veil's filaments on three egg-shaped
 * shells. Only the soft glow is stepped through. Each has finer detail that comes in as one nears. Nothing is hidden
 * behind it. The shape is that of world/wind.ts, packed:
 * inner, outer: radius, half-width, thickness, height. rings: their light, then their speed.
 * jet: length, half-width at root and end, curl. jetMore: light, speed, the other's length and share of light.
 * jetWay: which way the long one runs, how far it snakes, its knots, its grain.
 * cloud: half-width, half-length, empty middle, light. look: 1 for arcs, the side of z towards home, the cloud's haze
 * and grain. phase: 0..1, on which the wisps drift outwards.
 */
export const traceWind = wgslFn(/* wgsl */ `
fn traceWind(
  noise: texture_3d<f32>, s: sampler, eye: vec3f, ray: vec3f, pixel: f32, jitter: f32, maxSteps: f32, hidden: vec4f,
  inner: vec4f, outer: vec4f, rings: vec4f, jet: vec4f, jetMore: vec4f, jetWay: vec4f, cloud: vec4f, look: vec4f,
  deep: vec3f, pale: vec3f, line: vec3f, glow: vec3f, jetTint: vec3f, inTint: vec3f, midTint: vec3f, outTint: vec3f, phase: f32,
) -> vec4f {
  volumeDepth = -1.0;
  let dark = vec4f(0.0, 0.0, 0.0, 1.0);
  if (dot(ray, hidden.xyz) > hidden.w) { return dark; }
  if (windBall(eye, ray, max(1.05 * max(cloud.x, cloud.y), 1.35 * jet.x)).y <= 0.0) { return dark; }
  var light = vec3f(0.0);
  var depth = vec2f(0.0);
  let rim = outer.x + 1.5;

  if (look.x < 0.5) {
    // The sheets, where the ray crosses them.
    let flatness = max(abs(ray.y), 0.16);
    for (var k = -1.0; k <= 1.0; k += 1.0) {
      let t = (k * 0.8 * outer.z - eye.y) / select(ray.y, 1e-6, abs(ray.y) < 1e-6);
      if (t <= 0.0) { continue; }
      let p = eye + ray * t;
      let r = length(p.xz);
      if (r > rim || r < 0.6 * inner.x) { continue; }
      let way = p.xz / r;
      // Across a sheet seen at a slant a pixel is long.
      let footprint = pixel * t / flatness;
      let shift = vec2f(0.31, 0.17) * k;
      // Read by the direction from the axis and the distance from it, so that threads run round the star.
      let broad = textureSampleLevel(noise, s, vec3f(way * 0.3 + shift, r * 0.45), 0.0);
      let bent = r + (broad.y - 0.5) * 0.3 * smoothstep(inner.x, outer.x, r);
      let mid = textureSampleLevel(noise, s, vec3f(way * 0.21 + shift + (broad.zw - 0.5) * 0.07, bent * 1.15 - phase), 0.0);
      let fine = textureSampleLevel(noise, s, vec3f(way * 0.4 - shift + (broad.zw - 0.5) * 0.1, bent * 4.0 - 3.0 * phase), 0.0);
      var thread = 0.9 * windThread(mid.x, 7.0) + 0.5 * windThread(mid.y, 9.0)
        + mix(0.15, 1.5 * windThread(fine.x, 7.0) * smoothstep(0.3, 0.6, fine.y), windSeen(0.07, footprint));
      let near = windSeen(0.014, footprint);
      if (near > 0.0) {
        let hair = textureSampleLevel(noise, s, vec3f(way * 1.2 + (mid.zw - 0.5) * 0.08, bent * 19.0), 0.0);
        thread *= mix(1.0, 0.25 + 4.0 * windThread(hair.x, 6.0), near);
      }
      // The torus is soft towards the middle and fades a long way outwards.
      let out = bent - outer.x;
      let body = exp(-out * out / select(0.07, 0.11, out > 0.0)) + 0.16 * smoothstep(-0.1, 0.25, out) * exp(-max(out, 0.0) / 0.55);
      let sheet = smoothstep(0.8 * inner.x, 1.5 * inner.x, r) * (1.0 - smoothstep(outer.x - 0.2, outer.x + 0.2, bent));
      let ends = 1.0 - smoothstep(rim - 0.5, rim, r);
      let cosine = -(way.x * ray.x + way.y * ray.z);
      let beyond = windBeamed(rings.w, cosine);
      let patches = 0.35 + 1.3 * smoothstep(0.32, 0.68, broad.x);
      let share = (0.5 - 0.25 * abs(k)) / flatness * smoothstep(0.0, 0.08, t);
      var gain = mix(deep, pale, exp(-out * out / 0.09))
        * ((body * (0.04 + thread) * patches + sheet * (0.015 + 0.17 * thread * patches)) * rings.y * beyond * ends * share);
      // The inner ring: a thin line with knots of many sizes, which make it wider and brighter.
      if (k == 0.0 && r < 1.5 * inner.x) {
        let big = textureSampleLevel(noise, s, vec3f(p.xz * 1.6, 0.37), 0.0);
        let small = textureSampleLevel(noise, s, vec3f(p.xz * 5.3, 0.71), 0.0);
        let knot = 1.1 * smoothstep(0.5, 0.82, big.x) + 0.7 * smoothstep(0.54, 0.82, small.y) * smoothstep(0.3, 0.6, big.z);
        let width = inner.y * (0.6 + 1.1 * knot);
        let drawn = max(width, 0.8 * footprint);
        let d = (r - inner.x + (big.y - 0.5) * 0.05 + (small.x - 0.5) * 0.012) / drawn;
        let streak = (0.25 + 1.2 * knot) * exp(-d * d) * width / drawn
          + (0.1 + 0.7 * windThread(small.z, 6.0)) * 0.14 * exp(-abs(r - inner.x) / 0.06);
        gain += line * (streak * rings.x * 2.6 * windBeamed(rings.z, cosine) * smoothstep(0.0, 0.08, t)
          / sqrt(max(abs(ray.y), 0.3)));
      }
      light += gain;
      depth += vec2f(t, 1.0) * (gain.r + gain.b);
    }

    // The soft glow of the torus and of the gas inside it.
    let slab = 0.45;
    let tilt = 1.0 / select(ray.y, 1e-6, abs(ray.y) < 1e-6);
    let low = (-slab - eye.y) * tilt;
    let high = (slab - eye.y) * tilt;
    let level = max(dot(ray.xz, ray.xz), 1e-6);
    let closest = -dot(eye.xz, ray.xz) / level;
    let miss = eye.xz + ray.xz * closest;
    let half2 = (rim * rim - dot(miss, miss)) / level;
    var start = max(max(min(low, high), closest - sqrt(max(half2, 0.0))), 0.0);
    var end = min(max(low, high), closest + sqrt(max(half2, 0.0)));
    if (half2 > 0.0 && end > start) {
      let centre = clamp(-eye.y * tilt, start, end);
      let reach = max(0.2 / max(abs(ray.y), 0.2), 0.1);
      let angles = windCrowd(start, end, centre, reach);
      let steps = max(floor(maxSteps * 0.28), 8.0);
      let each = (angles.y - angles.x) / steps;
      for (var i = 0.0; i < steps; i += 1.0) {
        let angle = angles.x + each * (i + jitter);
        let c = max(cos(angle), 1e-4);
        let t = centre + reach * tan(angle);
        let dt = reach * each / (c * c);
        let p = eye + ray * t;
        let r = length(p.xz);
        if (r > rim) { continue; }
        let cosine = -dot(p.xz / max(r, 1e-4), ray.xz);
        let out = r - outer.x;
        let torus = exp(-out * out / 0.12 - p.y * p.y / 0.025);
        let inside = exp(-r * r / (outer.x * outer.x) - p.y * p.y / 0.045) * smoothstep(inner.x, 1.6 * inner.x, r);
        let gain = glow * ((torus * 0.4 + inside * 0.24) * rings.y * windBeamed(rings.w, cosine) * dt
          * smoothstep(0.0, 0.08, t));
        light += gain;
        depth += vec2f(t, 1.0) * (gain.r + gain.b);
      }
    }
  } else {
    // Two thin bright rings, which show as bows: threads that run round, on two sheets in each, and a soft glow.
    let flatness = max(abs(ray.y), 0.22);
    let tilt = 1.0 / select(ray.y, 1e-6, abs(ray.y) < 1e-6);
    for (var k = 0.0; k < 4.0; k += 1.0) {
      let first = k < 2.0;
      let ring = select(outer, inner, first);
      let t = (ring.w + select(0.6, -0.6, k % 2.0 < 0.5) * ring.z - eye.y) * tilt;
      if (t <= 0.0) { continue; }
      let p = eye + ray * t;
      let r = length(p.xz);
      if (r > 2.2 * ring.x || r < 0.2 * ring.x) { continue; }
      let way = p.xz / r;
      let footprint = pixel * t / flatness;
      let shift = vec2f(0.29, 0.41) * k;
      let broad = textureSampleLevel(noise, s, vec3f(way * 0.45 + shift, r / ring.x * 0.6), 0.0);
      let bent = r / ring.x + (broad.y - 0.5) * 0.2;
      let mid = textureSampleLevel(noise, s, vec3f(way * 0.3 + shift + (broad.zw - 0.5) * 0.09, bent * 2.3 - phase), 0.0);
      let fine = textureSampleLevel(noise, s, vec3f(way * 0.75 - shift + (broad.zw - 0.5) * 0.12, bent * 8.0 - 3.0 * phase), 0.0);
      var thread = 0.7 * windThread(mid.x, 6.0) + 0.5 * windThread(mid.y, 9.0)
        + mix(0.2, 1.5 * windThread(fine.x, 7.0), windSeen(0.04 * ring.x, footprint));
      let near = windSeen(0.008 * ring.x, footprint);
      if (near > 0.0) {
        let hair = textureSampleLevel(noise, s, vec3f(way * 2.1 + (mid.zw - 0.5) * 0.09, bent * 36.0), 0.0);
        thread *= mix(1.0, 0.3 + 3.8 * windThread(hair.x, 6.0), near);
      }
      // The bright edge, and a skirt that fades further inwards than out.
      let u = (bent - 1.0) * ring.x / max(ring.y, 0.7 * footprint);
      let core = exp(-u * u);
      let skirt = exp(-abs(bent - 1.0) / select(0.3, 0.16, bent > 1.0)) * (1.0 - smoothstep(1.6, 2.1, bent));
      // Open on the side away from home, like a bow.
      let open = mix(0.07, 1.0, smoothstep(-0.55, 0.6, way.y * look.y + (broad.x - 0.5) * 0.7));
      let cosine = -(way.x * ray.x + way.y * ray.z);
      let beyond = windBeamed(select(rings.w, rings.z, first), cosine);
      let warm = core * smoothstep(0.35, 0.65, broad.z + 0.4 * (mid.w - 0.5));
      let tint = mix(mix(deep, pale, smoothstep(0.0, 0.7, core + 0.3 * skirt)), line, warm);
      let gain = tint * ((core * (0.16 + 0.66 * thread) + skirt * (0.03 + 0.23 * thread)) * (0.45 + 1.1 * smoothstep(0.3, 0.7, broad.w))
        * select(rings.y, rings.x, first) * beyond * open * (0.42 / flatness) * smoothstep(0.0, 0.25 * ring.x, t));
      light += gain;
      depth += vec2f(t, 1.0) * (gain.r + gain.b);
    }

    // The fan between the arcs: a faint veil of fine threads on two sheets, fullest near the star, fading past the rim.
    for (var k = -1.0; k <= 1.0; k += 2.0) {
      let t = (0.42 * k * inner.w - eye.y) * tilt;
      if (t <= 0.0) { continue; }
      let p = eye + ray * t;
      let r = length(p.xz) / inner.x;
      if (r > 1.6) { continue; }
      let way = p.xz / max(r * inner.x, 1e-6);
      let footprint = pixel * t / flatness;
      let broad = textureSampleLevel(noise, s, vec3f(way * 0.4 + 0.23 * k, r * 0.5), 0.0);
      let bent = r + (broad.y - 0.5) * 0.35;
      let mid = textureSampleLevel(noise, s, vec3f(way * 0.34 + (broad.zw - 0.5) * 0.1 - 0.19 * k, bent * 2.6 - phase), 0.0);
      let fine = textureSampleLevel(noise, s, vec3f(way * 0.8 + (mid.zw - 0.5) * 0.08, bent * 9.0 - 3.0 * phase), 0.0);
      let thread = 0.6 * windThread(mid.x, 6.0) + mix(0.2, 1.3 * windThread(fine.y, 6.0), windSeen(0.035 * inner.x, footprint));
      let open = mix(0.05, 1.0, smoothstep(-0.45, 0.65, way.y * look.y + (broad.x - 0.5) * 0.5));
      let fill = (0.3 + 0.55 * smoothstep(0.35, 0.95, r) + 0.7 * exp(-r * r / 0.09)) * (1.0 - smoothstep(0.95, 1.5, bent))
        * smoothstep(0.08, 0.3, r);
      let gain = mix(glow, pale, clamp(1.0 - 0.8 * r, 0.0, 1.0) + 0.25 * thread)
        * (fill * (0.25 + thread) * open * rings.x * 0.17 * windBeamed(rings.z, -dot(way, ray.xz)) / flatness
        * smoothstep(0.0, 0.25 * inner.x, t));
      light += gain;
      depth += vec2f(t, 1.0) * (gain.r + gain.b);
    }

    let slab = max(abs(inner.w), abs(outer.w)) + 0.8 * inner.x;
    let low = (-slab - eye.y) * tilt;
    let high = (slab - eye.y) * tilt;
    let level = max(dot(ray.xz, ray.xz), 1e-6);
    let closest = -dot(eye.xz, ray.xz) / level;
    let miss = eye.xz + ray.xz * closest;
    let rim = 2.3 * max(inner.x, outer.x);
    let half2 = (rim * rim - dot(miss, miss)) / level;
    let start = max(max(min(low, high), closest - sqrt(max(half2, 0.0))), 0.0);
    let end = min(max(low, high), closest + sqrt(max(half2, 0.0)));
    if (half2 > 0.0 && end > start) {
      let centre = clamp(-eye.y * tilt, start, end);
      let reach = inner.x / max(abs(ray.y), 0.3);
      let angles = windCrowd(start, end, centre, reach);
      let steps = max(floor(maxSteps * 0.22), 8.0);
      let each = (angles.y - angles.x) / steps;
      for (var i = 0.0; i < steps; i += 1.0) {
        let angle = angles.x + each * (i + jitter);
        let c = max(cos(angle), 1e-4);
        let t = centre + reach * tan(angle);
        let dt = reach * each / (c * c);
        let p = eye + ray * t;
        let r = length(p.xz);
        if (r > rim) { continue; }
        let way = p.xz / max(r, 1e-6);
        let open = mix(0.12, 1.0, smoothstep(-0.6, 0.6, way.y * look.y));
        let beyond = windBeamed(rings.z, -dot(way, ray.xz));
        let first = vec2f((r - inner.x) / (2.0 * inner.y), (p.y - inner.w) / (1.8 * inner.z));
        let second = vec2f((r - outer.x) / (2.0 * outer.y), (p.y - outer.w) / (1.8 * outer.z));
        let tori = rings.x * exp(-dot(first, first)) + rings.y * exp(-dot(second, second));
        // The gas within the bow, fuller towards the middle.
        let within = vec2f(r / inner.x, p.y / (0.45 * inner.x));
        let inside = rings.x * exp(-dot(within, within)) * smoothstep(0.12, 0.5, r / inner.x);
        let streak = textureSampleLevel(noise, s, vec3f(way * 0.5, r / inner.x * 2.4 - phase), 0.0);
        let strands = 0.35 + 1.5 * windThread(streak.x, 4.0);
        // The bow's body, which joins the two arcs.
        let rimward = (r / inner.x - 0.9) / select(0.3, 0.22, r > 0.9 * inner.x);
        let level = p.y / max(abs(inner.w), 1e-6);
        let bow = rings.x * exp(-rimward * rimward - level * level * level * level * 0.45);
        // And a wide, faint haze round it all.
        let wide = vec2f(r / (1.5 * inner.x), (p.y + 0.3 * inner.x) / (0.75 * inner.x));
        let haze = rings.x * exp(-dot(wide, wide)) * (1.0 - smoothstep(1.9 * inner.x, rim, r));
        let gain = mix(glow, pale, clamp(tori, 0.0, 1.0) * 0.6)
          * ((tori * 0.24 + bow * 0.14 + inside * 0.2 + haze * 0.035) * strands * open * beyond * (dt / inner.x) * smoothstep(0.0, 0.25 * inner.x, t));
        light += gain;
        depth += vec2f(t, 1.0) * (gain.r + gain.b);
      }
    }
  }

  // The jets: twisted strands on a sheet through the axis that faces the camera. A strand's place on it is where a
  // winding one would show from this side, so they turn as one goes round.
  let apart = length(eye.xz);
  let face = vec3f(eye.x, 0.0, eye.z) / max(apart, 1e-6);
  let into = dot(ray, face);
  // Along the axis there is no such sheet.
  let side = smoothstep(0.08, 0.35, apart / max(length(eye), 1e-6));
  if (abs(into) > 1e-4 && side > 0.0) {
    var t = -dot(eye, face) / into;
    // The sheet follows the bend.
    let guess = clamp((eye.y + ray.y * t) * jetWay.x / jet.x, 0.0, 1.0);
    t += (jet.w * guess * guess * guess + jetWay.y * guess * sin(guess * 13.0)) * face.x / into;
    let p = eye + ray * t;
    let ahead = p.y * jetWay.x >= 0.0;
    let size = select(jetMore.z, jet.x, ahead);
    let out = abs(p.y) / size;
    if (t > 0.0 && out < 1.3) {
      let bend = select(0.0, jet.w * out * out * out + jetWay.y * out * sin(out * 13.0), ahead);
      let way = vec2f(-face.z, face.x);
      let wide = mix(jet.y, jet.z, out * out) * select(1.4, 1.0, ahead);
      let footprint = pixel * t;
      let along = out * size * jetWay.w;
      let drift = phase;
      let kink = textureSampleLevel(noise, s, vec3f(along * 0.3 - drift, select(0.5, 0.0, ahead), 0.21), 0.0);
      let curls = textureSampleLevel(noise, s, vec3f(p.xz * 1.7 * jetWay.w, along * 1.7 - drift), 0.0);
      let ragged = smoothstep(0.6, 1.0, out) * select(0.0, 1.0, ahead) * (1.0 - 0.8 * jetWay.z);
      var across = dot(p.xz - vec2f(bend, 0.0), way) + (kink.x - 0.5) * wide * 1.6 * out + (curls.x - 0.5) * wide * 2.6 * ragged;
      let u = across / wide;
      if (abs(u) < 4.0) {
        let turn = atan2(face.z, face.x);
        let grain = textureSampleLevel(noise, s, vec3f(u * 0.45 + 0.13, along * 0.8 - drift, 0.57), 0.0);
        let thin = max(0.11, 0.8 * footprint / wide);
        var strands = 0.0;
        for (var j = 0.0; j < 4.0; j += 1.0) {
          let angle = along * (6.5 + j * 0.9) + j * 1.7 - turn + (kink.y - 0.5) * 3.0;
          let d = (u - (0.3 + 0.35 * out + 0.5 * ragged) * sin(angle) - (grain[u32(j)] - 0.5) * (0.5 + 1.2 * ragged)) / thin;
          strands += exp(-d * d) * (0.65 + 0.35 * cos(angle)) * smoothstep(0.25, 0.65, curls[u32(j)]);
        }
        strands *= 0.11 / thin;
        let hair = mix(1.0, 0.4 + 2.4 * windThread(textureSampleLevel(noise, s, vec3f(u * 1.9 + along * 0.6, along * 1.1 - drift, 0.83), 0.0).y, 6.0),
          windSeen(0.12 * wide, footprint));
        let toEnd = (out - 0.93) / 0.12;
        let swell = select(0.0, exp(-toEnd * toEnd), ahead);
        let soft = exp(-u * u * 1.6);
        var head = swell * exp(-u * u * 0.8) * (0.45 + 1.3 * windThread(curls.y, 3.0)) * (1.0 - jetWay.z);
        if (ahead && jetWay.z > 0.0 && out > 0.7) {
          // Curls, one after another, to each side in turn: each an open hook with a bright bead at its end.
          for (var j = 0.0; j < 4.0; j += 1.0) {
            let turns = select(-1.0, 1.0, j % 2.0 < 0.5);
            let hook = vec2f((out - 0.8 - 0.07 * j) * size / wide + (curls.x - 0.5) * 0.7, u - turns * (0.55 + 0.2 * j) + (curls.w - 0.5) * 0.7);
            let round = atan2(hook.y * turns, hook.x) / 6.2832 + 0.5;
            let wound = fract(round + 0.31 * j);
            let d = (length(hook) - (0.35 + 0.75 * wound) * (0.75 + 0.12 * j)) / max(0.16, 0.8 * footprint / wide);
            head += jetWay.z * (exp(-d * d) * smoothstep(0.02, 0.3, wound) * (0.15 + 0.85 * wound) * 0.75
              + 0.13 * exp(-dot(hook, hook) * 0.9));
          }
        }
        let knot = textureSampleLevel(noise, s, vec3f(along * 0.9 - drift, 0.3, 0.9), 0.0);
        let knotted = 1.0 + jetWay.z * (3.5 * smoothstep(0.55, 0.75, knot.x) - 0.45);
        let amount = (0.55 + 1.1 * exp(-out * 4.0)) * smoothstep(0.01, 0.1, out) * (1.0 - smoothstep(0.92, 1.15 + 0.3 * (curls.z - 0.5), out)) * knotted;
        let cosine = select(ray.y, -ray.y, ahead) * jetWay.x;
        let gain = jetTint * ((amount * (0.2 * soft + 1.7 * strands * hair) + 0.8 * head) * jetMore.x * 1.5
          * windBeamed(jetMore.y, cosine) * select(jetMore.w, 1.0, ahead) * side * smoothstep(0.0, 0.08 / jetWay.w, t));
        light += gain;
        depth += vec2f(t, 1.0) * (gain.r + gain.b);
      }
    }
  }

  // The veil: filaments on egg-shaped shells, measured in the egg's own half-widths, so that each is a ball. Blue
  // within, then violet, then a little magenta.
  let shrunk = 1.0 / vec3f(cloud.x, cloud.y, cloud.x);
  let egg = eye * shrunk;
  let toward = ray * shrunk;
  let a = dot(toward, toward);
  let b = dot(egg, toward) / a;
  for (var shell = 0.0; shell < 3.0; shell += 1.0) {
    let size = 0.34 + 0.27 * shell;
    let under = b * b - (dot(egg, egg) - size * size) / a;
    if (under <= 0.0) { continue; }
    let tint = select(select(outTint, midTint, shell < 1.5), inTint, shell < 0.5);
    for (var far = -1.0; far <= 1.0; far += 2.0) {
      let t = -b + far * sqrt(under);
      if (t <= 0.0) { continue; }
      let p = eye + ray * t;
      let footprint = pixel * t;
      // Seen edge on a shell would show its rim as a hoop, so there it is gone.
      let square = abs(dot(normalize(p * shrunk), toward)) / sqrt(a);
      let bend = textureSampleLevel(noise, s, p * (0.13 * look.w) + 0.47 + shell * 0.29, 0.0);
      // Squeezed along the axis, so that the filaments run long round it.
      var q = p * (vec3f(0.09, 0.4, 0.09) * look.w) + (bend.xyz - 0.5) * 0.55 + shell * 0.37;
      var sharp = 9.0;
      if (look.x < 0.5) {
        // Round a torus they stream: slow to change round the axis, quick along it, and wound so that they sweep outwards.
        let flat = p.xz * shrunk.x;
        let out = length(flat);
        let wind = 2.2 * out + 0.9 * shell + (bend.x - 0.5) * 0.8;
        let way = mat2x2f(cos(wind), sin(wind), -sin(wind), cos(wind)) * (flat / max(out, 1e-4));
        let height = p.y * shrunk.y / size;
        q = vec3f(way * (0.2 + 0.06 * shell), height * 0.62 + out * 0.3 + (bend.y - 0.5) * 0.22 + shell * 0.37 - phase);
        sharp = 6.0;
      }
      // Read twice a little apart, so that the filaments flow and do not crackle.
      // Round a torus they stream outwards.
      let strands = 0.5 * (textureSampleLevel(noise, s, q, 0.0) + textureSampleLevel(noise, s, q + vec3f(0.05, 0.012, 0.035), 0.0));
      var thread = windThread(strands.x, sharp);
      thread += mix(0.1, windThread(textureSampleLevel(noise, s, q * 2.7 + (strands.yzw - 0.5) * 0.2, 0.0).y, 7.0), windSeen(0.09, footprint * look.w)) * 0.45;
      let near = windSeen(0.018, footprint * look.w);
      if (near > 0.0) {
        thread *= mix(1.0, 0.45 + 2.5 * windThread(textureSampleLevel(noise, s, q * 12.0, 0.0).z, 6.0), near);
      }
      // Round a torus the strands are whole, with broad dark between the sweeps.
      let patches = select(smoothstep(0.38, 0.72, bend.w) * smoothstep(0.36, 0.64, strands.w),
        0.8 * smoothstep(0.36, 0.68, bend.w), look.x < 0.5);
      let away = smoothstep(0.6 * cloud.z, 2.4 * cloud.z, length(p));
      let gain = tint * ((thread + look.z) * patches * smoothstep(0.05, 0.75, square) * away * (1.25 - 0.3 * shell)
        * cloud.w * smoothstep(0.0, 0.5 / look.w, t));
      light += gain;
      depth += vec2f(t, 1.0) * (gain.r + gain.b);
    }
  }

  if (depth.y > 1e-7) { volumeDepth = depth.x / depth.y; }
  // The brightest parts level off short of white, so that their colour and what is inside them show.
  let peak = max(light.r, max(light.g, light.b));
  let over = max(peak - 0.5, 0.0);
  light *= (min(peak, 0.5) + over / (1.0 + over / 0.75)) / max(peak, 1e-9);
  return vec4f(light, 1.0);
}`, [parts, volumeDepth]);
