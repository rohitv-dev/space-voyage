import { wgsl } from 'three/tsl';
import { NUCLEUS } from '../../world/nucleus';

const float = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value));
const vector = (value: readonly number[]) => `vec3f(${value.map(float).join(', ')})`;
const { haze, disc, grain } = NUCLEUS, { inner, outer } = disc;

/**
 * The light of the nucleus along a ray (world/nucleus.ts). eye: from the hole, in light-years. All along the
 * galaxy's axes (axesOf) for every caller, as the noise is fixed to them. strength: of the haze. flat: the disc's axis, and the blue disc's strength, 0 for no
 * disc. aside: as DiscPlane, and the ring's strength.
 */
export const nucleusLight = wgsl(/* wgsl */ `
fn nucleusHash(cell: vec3i) -> f32 {
  var v = bitcast<vec3u>(cell) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  return f32((v.x + v.y * v.z) >> 8u) / 16777216.0;
}

// Smooth noise, 0..1.
fn nucleusNoise(p: vec3f) -> f32 {
  let cell = vec3i(floor(p));
  let f = p - floor(p);
  let w = f * f * (3.0 - 2.0 * f);
  var sum = 0.0;
  for (var i = 0; i < 8; i++) {
    let c = vec3i(i & 1, (i >> 1) & 1, i >> 2);
    let k = select(1.0 - w, w, c == vec3i(1));
    sum += nucleusHash(cell + c) * k.x * k.y * k.z;
  }
  return sum;
}

// What the glow is multiplied by, about 1 on average: seen along a ray, at the far side of a sphere about the hole.
fn nucleusGrain(eye: vec3f, ray: vec3f) -> f32 {
  let closest = -dot(eye, ray);
  let half = sqrt(max(${float(grain.radius ** 2)} - max(dot(eye, eye) - closest * closest, 0.0), 0.0));
  let t = max(closest + half, ${float(grain.radius * 0.2)});
  // Each size is turned its own way, so that no lattice lines up or shows.
  let turn = mat3x3f(0.0, -0.8, -0.6, 0.8, 0.36, -0.48, 0.6, -0.48, 0.64);
  var p = turn * (eye + ray * t);
  var sum = 0.0;
${grain.cells.map((cell, i) => `  // Each size fades where it is too small for the pixels.
  sum += ${float(grain.weights[i])} * smoothstep(0.012, 0.03, ${float(cell)} / t) * (nucleusNoise(p * ${float(1 / cell)} + ${float(17 * i)}) - 0.5);
  p = turn * p;`).join('\n')}
  return 1.0 + ${float(grain.amount)} * sum;
}

fn nucleusLight(eye: vec3f, ray: vec3f, strength: f32, flat: vec4f, aside: vec4f) -> vec3f {
  let closest = -dot(eye, ray);
  let b2 = max(dot(eye, eye) - closest * closest, 0.0);
  // The haze, exactly: all that lies ahead of the eye on this line.
  let q2 = 1.0 + b2 / ${float(haze.core ** 2)};
  let ahead = closest / ${float(haze.core)};
  let column = (1.0 + ahead / sqrt(q2 + ahead * ahead)) / q2;
  // Uneven, read where the ray passes through the thick of it.
  let spot = (eye + ray * (max(closest, 0.0) + ${float(0.7 * haze.core)})) * ${float(3 / haze.core)};
  let uneven = 1.0 + ${float(2 * haze.mottle)} * (0.65 * nucleusNoise(spot) + 0.35 * nucleusNoise(spot * 2.7 + 11.0) - 0.5);
  var light = ${vector(haze.colour)} * (strength * column * uneven);

  if (flat.w <= 0.0) { return light; }
  // The disc: the blue one is thin, so it has steps of its own, only where the ray is in it.
  let z0 = dot(eye, flat.xyz);
  let rise = dot(ray, flat.xyz);
  let slope = select(rise, 1e-6, abs(rise) < 1e-6);
  var blue = 0.0;
  var red = 0.0;
  for (var part = 0; part < 2; part++) {
    let reach = select(${float(disc.reach)}, ${float(3 * inner.size)}, part == 0);
    let thick = select(${float(disc.reach)}, ${float(6 * inner.size * inner.flare)}, part == 0);
    let half2 = reach * reach - b2;
    if (half2 <= 0.0) { continue; }
    let a = (-thick - z0) / slope;
    let b = (thick - z0) / slope;
    let start = max(max(closest - sqrt(half2), min(a, b)), 0.0);
    let end = min(closest + sqrt(half2), max(a, b));
    if (end <= start) { continue; }
    // Steps are short near where the ray passes the hole, and longer further off.
    let short = 0.12;
    let low = asinh((start - closest) / short);
    let step = (asinh((end - closest) / short) - low) / 24.0;
    for (var i = 0; i < 24; i++) {
      let u = low + (f32(i) + 0.5) * step;
      let t = closest + short * sinh(u);
      let p = eye + ray * t;
      let z = dot(p, flat.xyz);
      let q = p - flat.xyz * z;
      let r2 = dot(q, q);
      let size = sqrt(r2 + ${float(disc.floor ** 2)});
      // How much of the disc's surface light this step passes through.
      let path = short * cosh(u) * step / (1.7725 * size);
      if (part == 0) {
        let thin = z / (${float(inner.flare)} * size);
        // Close by, its glow is its separate stars.
        blue += path * exp(-thin * thin - r2 / ${float(inner.size ** 2)}) / ${float(inner.flare)} * smoothstep(0.0, ${float(disc.near)}, t);
      } else {
        // The ring's middle is off the hole, and it is brighter on the side where it reaches further.
        let tall = z / (${float(outer.flare)} * size);
        let off = (length(q + aside.xyz * ${float(outer.off)}) - ${float(outer.radius)}) / ${float(outer.width)};
        red += path * exp(-tall * tall - off * off) / ${float(outer.flare)} * (1.0 - ${float(outer.uneven)} * dot(q, aside.xyz) / sqrt(r2 + 1e-6));
      }
    }
  }
  light += ${vector(inner.colour)} * (flat.w * ${float(inner.light)} * blue) + ${vector(outer.colour)} * (aside.w * ${float(outer.light)} * red * uneven);
  return light;
}`);
