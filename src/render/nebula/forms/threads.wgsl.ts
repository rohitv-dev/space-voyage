import { wgsl } from 'three/tsl';
import { THREAD_KNOTS, THREADS } from '../../../world/perseus';
import { parts } from '../parts.wgsl';
import { BALLS } from '../tables';

/**
 * Form 'threads' (world/perseus.ts): thin bent threads of glowing gas round a galaxy, and a faint torn haze among them.
 * The threads are far thinner than a step, so each is worked out along the whole ray (nebulaThreads); only the haze is
 * stepped through.
 */
export const threads = wgsl(/* wgsl */ `
fn nebulaHaze(noise: texture_3d<f32>, s: sampler, p: vec3f, shape: vec4f, tint: vec3f, seed: vec3f) -> NebulaGas {
  var gas = nebNothing();
  let r = length(p);
  if (r < 1.1) {
    let broad = textureSampleLevel(noise, s, p * 1.3 + seed, 0.0);
    let torn = textureSampleLevel(noise, s, p * 4.0 + vec3f(broad.y, 0.0, broad.z) * 0.3 + seed.zyx, 0.0);
    let much = exp(-(r / shape.w) * (r / shape.w)) * smoothstep(0.4, 0.7, broad.x) * (0.2 + 1.8 * smoothstep(0.45, 0.7, torn.y))
      * (1.0 - smoothstep(0.8, 1.1, r));
    nebAdd(&gas, tint * (shape.z * much), 0.0, 0.0, 0.05);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, r - 1.1, 0.05);
  }
  return gas;
}

// The light of the threads along one ray: rgb, and w how far off the brightest is. A thread seen thinner than a pixel is
// spread over one, so that it does not shimmer.
fn nebulaThreads(
  noise: texture_3d<f32>, s: sampler, knots: texture_2d<f32>, balls: texture_2d<f32>, eye: vec3f, ray: vec3f, pixel: f32,
  shape: vec4f, inner: vec3f, outer: vec3f,
) -> vec4f {
  var light = vec3f(0.0);
  var brightest = 0.0;
  var off = -1.0;
  for (var i = 0; i < ${THREADS.length}; i++) {
    let ball = textureLoad(balls, vec2i(i, ${BALLS.threads}), 0);
    let toBall = ball.xyz - eye;
    let ahead = max(dot(toBall, ray), 0.0);
    if (length(toBall - ray * ahead) > ball.w + 0.045 + 4.0 * pixel * ahead) { continue; }
    var best = 0.0;
    var spot = vec3f(0.0);
    var there = 0.0;
    var b = textureLoad(knots, vec2i(0, i), 0);
    for (var j = 0; j < ${THREAD_KNOTS - 1}; j++) {
      let a = b;
      b = textureLoad(knots, vec2i(j + 1, i), 0);
      let e = b.xyz - a.xyz;
      let w = eye - a.xyz;
      let along = dot(ray, e);
      let long = max(dot(e, e), 1e-8);
      var v = clamp((dot(e, w) - along * dot(ray, w)) / max(long - along * along, 1e-7), 0.0, 1.0);
      let far = max(dot(a.xyz + e * v - eye, ray), 0.0);
      v = clamp(dot(eye + ray * far - a.xyz, e) / long, 0.0, 1.0);
      let at = a.xyz + e * v;
      let d = length(eye + ray * far - at);
      let width = max(shape.x, 1.3 * pixel * far);
      let soft = d / (6.0 * shape.x);
      let lum = mix(a.w, b.w, v) * (shape.x / width * exp(-(d / width) * (d / width)) + 0.13 * exp(-soft * soft))
        * smoothstep(0.004, 0.04, far);
      if (lum > best) { best = lum; spot = at; there = far; }
    }
    if (best > 0.002) {
      // Clumps along it.
      let small = textureSampleLevel(noise, s, spot * 5.0, 0.0);
      let broad = textureSampleLevel(noise, s, spot * 3.0 + vec3f(0.5, 0.0, 0.0), 0.0);
      let knot = textureSampleLevel(noise, s, spot * 19.0, 0.0);
      let much = best * (0.15 + 1.4 * smoothstep(0.35, 0.7, small.x) + 1.6 * smoothstep(0.62, 0.8, knot.x)) * (0.15 + 1.8 * smoothstep(0.35, 0.7, broad.y));
      let warm = mix(inner, vec3f(1.0, 0.55, 0.42), smoothstep(0.5, 0.75, knot.y));
      light += mix(warm, outer, smoothstep(0.15, 0.8, length(spot))) * (shape.y * much);
      if (much > brightest) { brightest = much; off = there; }
    }
  }
  return vec4f(light, off);
}`, [parts]);
