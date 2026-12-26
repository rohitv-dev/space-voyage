import { wgsl } from 'three/tsl';
import { parts } from '../parts.wgsl';

/**
 * Form 'bicone' (world/redRectangle.ts): the thin walls of two cones along the y axis, brighter along rings, which seen
 * from the side are rungs; a dark flared ring of dust in the equator, and a glow above and below it. core.w above 0
 * ends the walls there with a bright rim, as cups.
 */
export const bicone = wgsl(/* wgsl */ `
fn nebulaBicone(
  noise: texture_3d<f32>, s: sampler, p: vec3f, ray: vec3f, foot: f32, cone: vec4f, wall: vec4f, ring: vec4f, core: vec4f,
  middle: vec3f, mid: vec3f, outer: vec3f, soot: vec3f, seed: vec3f,
) -> NebulaGas {
  var gas = nebNothing();
  let a = abs(p.y);
  let rho = max(length(p.xz), 1e-4);
  let r = length(p);
  let lit = 0.1 + 1.0 / (1.0 + (a / 0.25) * (a / 0.25));

  // The walls. They start a little off the axis, at the ring's inner edge.
  let slant = mix(cone.x, cone.y, smoothstep(0.0, cone.z, a));
  let lean = sqrt(1.0 + slant * slant);
  let d = (rho - ring.x - a * slant) / lean;
  let h = wall.x + wall.y * a;
  let reach = 1.6 * h;
  if (abs(d) < reach && a < 1.3) {
    let way = p.xz / rho;
    let normal = vec3f(way.x, -sign(p.y) * slant, way.y) / lean;
    let facing = dot(ray, normal);
    // Read where the ray meets the wall's middle.
    let q = p - ray * clamp(d / select(facing, 1e-3, abs(facing) < 1e-3), -4.0 * h, 4.0 * h);
    let round = q.xz / max(length(q.xz), 1e-4);
    let along = abs(q.y);
    // Streaks that run out along the wall.
    let streak = textureSampleLevel(noise, s, vec3f(round * 0.9, along * 0.35 + select(0.0, 0.5, q.y < 0.0)) + seed, 0.0);
    let grain = textureSampleLevel(noise, s, q * 2.2 + seed.yzx, 0.0);
    // Rungs: closer together near the middle, each a little uneven and not all as bright.
    let u = wall.z * pow(max(along, 1e-4), 0.7) + 0.18 * (streak.y - 0.5);
    let each = textureSampleLevel(noise, s, vec3f(floor(u) * 0.173 + select(0.11, 0.57, q.y < 0.0), 0.29, 0.83) + seed.zxy, 0.0);
    let off = (fract(u) - 0.5) / 0.19;
    // Gone to their mean before they are closer than pixels.
    let seen = nebSeen(0.5 * pow(max(along, 0.02), 0.3) / (0.7 * wall.z), foot);
    // The far wall's are kept dim, or each would close into a ring and the X would read as a stack of hoops.
    // Seen along the axis they would be a stack of circles, so there the cups without rims (the Red Rectangle) lose them.
    let level = select(1.0 - 0.75 * smoothstep(0.2, 0.65, abs(ray.y)), 1.0, core.w > 0.0);
    let rung = mix(0.3, exp(-off * off) * (0.4 + 1.4 * smoothstep(0.3, 0.7, each.x)), seen * level) * smoothstep(0.04, 0.12, along)
      * mix(1.0, 0.2, smoothstep(-0.15, 0.35, facing)) * (1.0 - smoothstep(0.65, 1.0, along + 0.3 * (streak.z - 0.5)));
    // Where the ray only grazes the wall it shines along its whole length: the two arms of the X.
    let edge = 1.0 + select(8.0, 5.0, core.w > 0.0) * exp(-facing * facing / select(0.085, 0.035, core.w > 0.0));
    let torn = (0.55 + 0.9 * smoothstep(0.32, 0.68, streak.x)) * (1.0 + 0.8 * (grain.x - 0.5) * nebSeen(0.06, foot));
    // The arms reach on beyond the last rung.
    var ends = 1.0 - smoothstep(0.8, 1.25, along + 0.3 * (streak.z - 0.5));
    var rim = 1.0;
    if (core.w > 0.0) {
      let below = (along - core.w + 0.035 + 0.04 * (streak.z - 0.5)) / 0.028;
      ends = 1.0 - smoothstep(1.0, 1.9, below);
      rim = 1.0 + 3.5 * exp(-below * below);
    }
    let w = (1.0 - smoothstep(0.2 * h, reach, abs(d))) * ends * (1.0 - smoothstep(1.2, 1.3, a));
    let far = mix(mid, outer, smoothstep(0.2, 0.8, along));
    let colour = mix(middle, far, smoothstep(0.04, 0.32, length(q)));
    let glow = wall.w * (lit * (0.14 + cone.w * rung) + 0.13 * sqrt(lit) * (edge - 1.0)) * torn * rim * w / h * 0.04;
    nebAdd(&gas, colour * glow, 0.25 * w, 0.0, 0.6 * h);
  } else {
    // The slant grows outwards, so the way to the wall is taken short.
    nebAdd(&gas, vec3f(0.0), 0.0, max(0.6 * (abs(d) - reach), a - 1.3), 0.6 * h);
  }

  // Thin gas filling the cones, in upright curtains, which joins the arms and the rungs into one body.
  if (d < 0.0 && a < select(1.0, core.w, core.w > 0.0)) {
    let curtain = textureSampleLevel(noise, s, vec3f(p.x * 2.6, p.y * 0.45, p.z * 2.6) + seed.yxz, 0.0);
    let thin = (0.2 + 1.8 * smoothstep(0.4, 0.68, curtain.x)) * (1.0 - smoothstep(0.55, 1.0, a)) * smoothstep(0.0, 0.05, -d);
    let tint = mix(middle * 0.8, mid, smoothstep(0.08, 0.45, a));
    nebAdd(&gas, tint * (select(0.65, 0.3, core.w > 0.0) * thin / (1.0 + a * a / 0.09)), 0.0, 0.0, 0.05);
  }

  // The dust ring, thicker further out.
  let thick = ring.z * (0.4 + 1.2 * rho / ring.y);
  let outside = max(max(a - 1.5 * thick, rho - 1.3 * ring.y), 0.5 * ring.x - rho);
  if (outside <= 0.0) {
    let clumps = textureSampleLevel(noise, s, p * 7.0 + seed, 0.0);
    let body = (1.0 - smoothstep(0.5 * thick, 1.5 * thick, a)) * smoothstep(0.5 * ring.x, ring.x, rho)
      * (1.0 - smoothstep(0.6 * ring.y, ring.y * (0.7 + 0.6 * clumps.x), rho));
    let dust = ring.w / (2.0 * ring.z) * body * (0.5 + clumps.y);
    // Its faces catch a little of the light.
    nebAdd(&gas, soot * (0.2 * lit * dust * smoothstep(0.3, 1.2, a / thick)), dust, 0.0, 0.4 * ring.z);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, 0.7 * outside, 0.4 * ring.z);
  }

  // The glow of dust lit from the middle, above and below the ring.
  let apart = length(vec2f(rho, a - core.y));
  if (apart < 3.0 * core.z) {
    nebAdd(&gas, middle * (core.x * exp(-apart * apart / (core.z * core.z)) / core.z), 0.0, 0.0, 0.35 * core.z);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, apart - 3.0 * core.z, 0.35 * core.z);
  }
  return gas;
}`, [parts]);
