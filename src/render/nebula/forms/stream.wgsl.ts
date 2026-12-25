import { wgsl } from 'three/tsl';
import { parts } from '../parts.wgsl';

/**
 * Form 'stream' (world/wasp12.ts), turning with a planet at x = 1 round a star at the middle: air puffed round the planet,
 * a stream that leaves its near side and bends forward and in, and the ring of gas that it feeds, streaked along the way
 * round and brightest where the stream strikes it.
 */
export const stream = wgsl(/* wgsl */ `
fn nebulaStream(
  noise: texture_3d<f32>, s: sampler, p: vec3f, shape: vec4f, flow: vec4f, disc: vec4f,
  hot: vec3f, inner: vec3f, outer: vec3f, air: vec3f, seed: vec3f,
) -> NebulaGas {
  var gas = nebNothing();
  let rho = max(length(p.xz), 1e-4);
  // The angle on from the planet, the way it goes.
  let phi = atan2(-p.z, p.x);

  // The ring.
  let h = disc.y;
  let beside = max(abs(rho - shape.z) - 2.2 * shape.w, abs(p.y) - 3.0 * h);
  if (beside <= 0.0) {
    let way = p.xz / rho;
    let broad = textureSampleLevel(noise, s, vec3f(way * 0.7, rho * 2.0) + seed, 0.0);
    let fine = textureSampleLevel(noise, s, vec3f(way * 0.7 + (broad.yz - 0.5) * 0.15, rho * 7.0 + (broad.w - 0.5) * 0.4) + seed.zyx, 0.0);
    let band = (rho - shape.z - 0.08 * (broad.x - 0.5)) / shape.w;
    let since = fract((phi - flow.x) / 6.2831853) * 6.2831853;
    let knock = (since - 6.2831853 * step(3.14159265, since)) / 0.22;
    let up = p.y / h;
    let much = exp(-band * band * 1.2 - up * up) * smoothstep(shape.z - 2.2 * shape.w, shape.z - 0.8 * shape.w, rho)
      * (0.25 + 1.6 * smoothstep(0.35, 0.68, fine.x)) * (0.6 + 0.8 * broad.y)
      * (0.55 + 0.6 * exp(-since / 2.0) * smoothstep(0.0, 0.3, since) + 1.5 * exp(-knock * knock))
      * (0.35 + 1.3 * smoothstep(-0.5, 0.9, sin(2.0 * phi + 34.0 * rho + 3.0 * (broad.z - 0.5))));
    nebAdd(&gas, mix(inner, outer, smoothstep(-0.9, 0.9, band)) * (disc.x * much / (1.77 * h)), 0.35 * much / h, 0.0, 0.6 * h);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, beside, 0.6 * h);
  }

  // The stream: a bent line of short pieces from the planet's near side in to the ring.
  let away = max(max(shape.z - 0.15 - rho, rho - shape.y - 0.12), abs(p.y) - 0.15);
  if (away <= 0.0) {
    var near = 1e3;
    var along = 0.0;
    var last = vec2f(shape.y, 0.0);
    for (var i = 1; i <= 7; i++) {
      let u = f32(i) / 7.0;
      let angle = flow.x * u * u;
      let to = (shape.y + (shape.z - shape.y) * u) * vec2f(cos(angle), -sin(angle));
      let piece = to - last;
      let f = clamp(dot(p.xz - last, piece) / dot(piece, piece), 0.0, 1.0);
      let d = length(vec3f(p.xz - last - piece * f, p.y).xzy);
      if (d < near) { near = d; along = (f32(i) - 1.0 + f) / 7.0; }
      last = to;
    }
    let lumps = textureSampleLevel(noise, s, p * 5.0 + seed.yxz, 0.0);
    let width = mix(flow.y, flow.z, along) * (0.7 + 0.6 * lumps.x);
    let off = near / width;
    if (off < 2.5) {
      let much = exp(-off * off) * (0.4 + 1.2 * smoothstep(0.3, 0.7, lumps.y)) * (1.0 - smoothstep(0.75, 1.0, along));
      nebAdd(&gas, hot * (flow.w * mix(1.5, 0.7, along) * much / (1.77 * width)), 0.3 * much / width, 0.0, 0.012);
    } else {
      nebAdd(&gas, vec3f(0.0), 0.0, 0.6 * (near - 2.5 * width), 0.012);
    }
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, away, 0.012);
  }

  // Air puffed out round the planet, most towards the star.
  let round = vec3f((p.x - 1.0) / 1.2, p.y, p.z);
  let far = length(round);
  if (far < 2.5 * disc.z) {
    let torn = textureSampleLevel(noise, s, p * 8.0 + seed.zxy, 0.0);
    let out = far / (disc.z * (0.3 + 1.4 * torn.x));
    let lit = 0.3 + 0.7 * smoothstep(shape.x, -shape.x, p.x - 1.0);
    let streak = smoothstep(0.35, 0.65, textureSampleLevel(noise, s, p * vec3f(5.0, 26.0, 26.0) + seed, 0.0).x);
    nebAdd(&gas, air * (disc.w * lit * (0.25 + 1.5 * streak) * exp(-out * out) / (1.77 * disc.z)), 0.0, 0.0, 0.35 * disc.z);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, far - 2.5 * disc.z, 0.35 * disc.z);
  }
  return gas;
}`, [parts]);
