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
 * surface, so that it stays sharp however near: threads on three flat sheets about the equator, the inner ring on the
 * middle one, the jets' strands on a sheet that turns with the camera, and the veil's filaments on three egg-shaped
 * shells. Only the soft glow is stepped through. Each has finer detail that comes in as one nears. Nothing is hidden
 * behind it. inner, outer: radius, half-width, thickness. rings: their light, then their speed.
 * jet: length, half-width at root and end, curl. jetMore: light, speed, the other's length and share of light.
 * cloud: half-width, half-length, empty middle, light. phase: 0..1, on which the wisps drift outwards.
 */
export const traceWind = wgslFn(/* wgsl */ `
fn traceWind(
  noise: texture_3d<f32>, s: sampler, eye: vec3f, ray: vec3f, pixel: f32, jitter: f32, maxSteps: f32, hidden: vec4f,
  inner: vec4f, outer: vec4f, rings: vec4f, jet: vec4f, jetMore: vec4f, cloud: vec4f, phase: f32,
) -> vec4f {
  volumeDepth = -1.0;
  let dark = vec4f(0.0, 0.0, 0.0, 1.0);
  if (dot(ray, hidden.xyz) > hidden.w) { return dark; }
  if (windBall(eye, ray, 1.05 * max(cloud.x, cloud.y)).y <= 0.0) { return dark; }
  var light = vec3f(0.0);
  var depth = vec2f(0.0);
  let rim = outer.x + 1.5;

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
    var gain = mix(vec3f(0.3, 0.45, 1.0), vec3f(0.66, 0.8, 1.0), exp(-out * out / 0.09))
      * ((body * (0.04 + thread) * patches + sheet * (0.015 + 0.17 * thread * patches)) * rings.y * beyond * ends * share);
    // The inner ring: a thin line with knots of many sizes, which make it wider and brighter.
    if (k == 0.0 && r < 1.5 * inner.x) {
      let big = textureSampleLevel(noise, s, vec3f(p.xz * 1.6, 0.37), 0.0);
      let small = textureSampleLevel(noise, s, vec3f(p.xz * 5.3, 0.71), 0.0);
      let knot = 1.1 * smoothstep(0.5, 0.82, big.x) + 0.7 * smoothstep(0.54, 0.82, small.y) * smoothstep(0.3, 0.6, big.z);
      let width = inner.y * (0.6 + 1.1 * knot);
      let drawn = max(width, 0.8 * footprint);
      let d = (r - inner.x + (big.y - 0.5) * 0.05 + (small.x - 0.5) * 0.012) / drawn;
      let line = (0.25 + 1.2 * knot) * exp(-d * d) * width / drawn
        + (0.1 + 0.7 * windThread(small.z, 6.0)) * 0.14 * exp(-abs(r - inner.x) / 0.06);
      gain += vec3f(0.74, 0.85, 1.0) * (line * rings.x * 2.6 * windBeamed(rings.z, cosine) * smoothstep(0.0, 0.08, t)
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
      let gain = vec3f(0.3, 0.46, 1.0) * ((torus * 0.4 + inside * 0.24) * rings.y * windBeamed(rings.w, cosine) * dt
        * smoothstep(0.0, 0.08, t));
      light += gain;
      depth += vec2f(t, 1.0) * (gain.r + gain.b);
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
    let guess = clamp((eye.y + ray.y * t) / jet.x, 0.0, 1.0);
    t += jet.w * guess * guess * guess * face.x / into;
    let p = eye + ray * t;
    let ahead = p.y >= 0.0;
    let size = select(jetMore.z, jet.x, ahead);
    let out = abs(p.y) / size;
    if (t > 0.0 && out < 1.3) {
      let bend = select(0.0, jet.w * out * out * out, ahead);
      let way = vec2f(-face.z, face.x);
      let wide = mix(jet.y, jet.z, out * out) * select(1.4, 1.0, ahead);
      let footprint = pixel * t;
      let along = out * size;
      let drift = phase;
      let kink = textureSampleLevel(noise, s, vec3f(along * 0.3 - drift, select(0.5, 0.0, ahead), 0.21), 0.0);
      let curls = textureSampleLevel(noise, s, vec3f(p.xz * 1.7, along * 1.7 - drift), 0.0);
      let ragged = smoothstep(0.6, 1.0, out) * select(0.0, 1.0, ahead);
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
        let head = swell * exp(-u * u * 0.8) * (0.45 + 1.3 * windThread(curls.y, 3.0));
        let amount = (0.55 + 1.1 * exp(-out * 4.0)) * smoothstep(0.01, 0.1, out) * (1.0 - smoothstep(0.92, 1.15 + 0.3 * (curls.z - 0.5), out));
        let cosine = select(ray.y, -ray.y, ahead);
        let gain = vec3f(0.66, 0.8, 1.0) * ((amount * (0.2 * soft + 1.7 * strands * hair) + 0.8 * head) * jetMore.x * 1.5
          * windBeamed(jetMore.y, cosine) * select(jetMore.w, 1.0, ahead) * side * smoothstep(0.0, 0.08, t));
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
    let tint = select(select(vec3f(0.62, 0.12, 0.6), vec3f(0.34, 0.2, 0.95), shell < 1.5), vec3f(0.13, 0.36, 1.0), shell < 0.5);
    for (var far = -1.0; far <= 1.0; far += 2.0) {
      let t = -b + far * sqrt(under);
      if (t <= 0.0) { continue; }
      let p = eye + ray * t;
      let footprint = pixel * t;
      // Seen edge on a shell would show its rim as a hoop, so there it is gone.
      let square = abs(dot(normalize(p * shrunk), toward)) / sqrt(a);
      let bend = textureSampleLevel(noise, s, p * 0.13 + 0.47 + shell * 0.29, 0.0);
      // Squeezed along the axis, so that the filaments run long round it.
      let q = p * vec3f(0.09, 0.4, 0.09) + (bend.xyz - 0.5) * 0.55 + shell * 0.37;
      // Read twice a little apart, so that the filaments flow and do not crackle.
      let strands = 0.5 * (textureSampleLevel(noise, s, q, 0.0) + textureSampleLevel(noise, s, q + vec3f(0.05, 0.012, 0.035), 0.0));
      var thread = windThread(strands.x, 9.0);
      thread += mix(0.1, windThread(textureSampleLevel(noise, s, q * 2.7 + (strands.yzw - 0.5) * 0.2, 0.0).y, 7.0), windSeen(0.09, footprint)) * 0.45;
      let near = windSeen(0.018, footprint);
      if (near > 0.0) {
        thread *= mix(1.0, 0.45 + 2.5 * windThread(textureSampleLevel(noise, s, q * 12.0, 0.0).z, 6.0), near);
      }
      let patches = smoothstep(0.38, 0.72, bend.w) * smoothstep(0.36, 0.64, strands.w);
      let away = smoothstep(0.6 * cloud.z, 2.4 * cloud.z, length(p));
      let gain = tint * ((thread + 0.025) * patches * smoothstep(0.05, 0.75, square) * away * (1.25 - 0.3 * shell)
        * cloud.w * smoothstep(0.0, 0.5, t));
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
