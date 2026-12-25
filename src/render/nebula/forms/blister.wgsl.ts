import { wgsl } from 'three/tsl';
import { parts } from '../parts.wgsl';

/**
 * Form 'blister' (world/orion.ts): a lumpy hollow in the face of a dark cloud, open towards z, its wall glowing and
 * brightest round the stars in its middle; a wider faint loop to the south, and a dark bay of dust that reaches in from
 * the east (-x), in front.
 */
export const blister = wgsl(/* wgsl */ `
fn nebulaBlister(
  noise: texture_3d<f32>, s: sampler, p: vec3f, ray: vec3f, foot: f32, shape: vec4f, inner: vec3f, mid: vec3f, rim: vec3f,
  soot: vec3f, seed: vec3f,
) -> NebulaGas {
  var gas = nebNothing();
  // Two walls: the bright hollow round the stars, and the faint loop.
  for (var k = 0; k < 2; k++) {
    let centre = select(vec3f(0.0, 0.0, 0.2), vec3f(0.12, -0.3, 0.25), k == 1);
    let size = select(shape.x, 1.8 * shape.x, k == 1);
    let h = shape.y * select(1.0, 1.3, k == 1);
    let apart = p - centre;
    let r = max(length(apart), 1e-4);
    let dir = apart / r;
    let big = textureSampleLevel(noise, s, dir * 0.8 + seed, 0.0);
    let small = textureSampleLevel(noise, s, dir * 2.4 + seed.zyx, 0.0);
    let d = r - size * (1.0 + 0.5 * (big.x - 0.5) + 0.25 * (small.x - 0.5));
    if (abs(d) >= 2.0 * h || dir.z > 0.65) {
      nebAdd(&gas, vec3f(0.0), 0.0, max(0.5 * (abs(d) - 2.0 * h), 0.03), 0.6 * h);
      continue;
    }
    // Read where the ray meets the wall's middle, or it smears into streaks.
    let facing = dot(ray, dir);
    let q = p - ray * clamp(d / select(facing, select(0.3, -0.3, facing < 0.0), abs(facing) < 0.3), -3.0 * h, 3.0 * h);
    let cells = textureSampleLevel(noise, s, q * 2.0 + seed.yzx + (big.yzw - 0.5) * 0.4, 0.0);
    let fine = textureSampleLevel(noise, s, q * 6.0 + (cells.yzw - 0.5) * 0.35, 0.0);
    let torn = (0.25 + 1.5 * smoothstep(0.32, 0.7, cells.x)) * (1.0 + 1.1 * (smoothstep(0.3, 0.7, fine.x) - 0.5) * nebSeen(0.04, foot));
    let near = length(q);
    var colour = mix(inner, mid, smoothstep(0.08, 0.38, near + 0.2 * (cells.y - 0.5)));
    colour = mix(colour, rim, smoothstep(0.4, 0.75, near));
    let w = (1.0 - smoothstep(0.2 * h, 2.0 * h, abs(d))) * (1.0 - smoothstep(0.3, 0.65, dir.z));
    let lit = select(0.08 + 1.8 / (1.0 + (near / 0.22) * (near / 0.22)), 0.07, k == 1);
    nebAdd(&gas, colour * (shape.z * lit * torn * w / (2.0 * h) * 0.5), 0.6 * w * torn, 0.0, 0.6 * h);
  }
  // The dark bay, ragged.
  let start = vec3f(-0.62, 0.26, 0.2);
  let piece = vec3f(0.56, -0.19, -0.06);
  let along = clamp(dot(p - start, piece) / dot(piece, piece), 0.0, 1.0);
  let off = length(p - start - piece * along);
  let width = mix(0.28, 0.07, along);
  if (off < 1.8 * width) {
    let lumps = textureSampleLevel(noise, s, p * 4.0 + seed.zxy, 0.0);
    let body = 1.0 - smoothstep(0.5, 1.2, off / width + 1.8 * (lumps.x - 0.5));
    nebAdd(&gas, soot * (body * 0.6), shape.w * body, 0.0, 0.025);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, off - 1.8 * width, 0.025);
  }
  return gas;
}`, [parts]);
