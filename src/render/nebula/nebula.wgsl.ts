import { wgslFn } from 'three/tsl';
import { NEBULA_FORMS } from '../../world/nebula';
import { volumeDepth } from '../volume.wgsl';
import { lobes } from './forms/lobes.wgsl';
import { bicone } from './forms/bicone.wgsl';
import { shells } from './forms/shells.wgsl';
import { cocoon } from './forms/cocoon.wgsl';
import { dustdisc } from './forms/dustdisc.wgsl';
import { stream } from './forms/stream.wgsl';
import { towers } from './forms/towers.wgsl';
import { threads } from './forms/threads.wgsl';
import { blister } from './forms/blister.wgsl';
import { wings } from './forms/wings.wgsl';
import { parts } from './parts.wgsl';

/** The bounds between which a form's number lies. */
const above = (form: (typeof NEBULA_FORMS)[number]) => NEBULA_FORMS.indexOf(form) - 0.5;
const below = (form: (typeof NEBULA_FORMS)[number]) => NEBULA_FORMS.indexOf(form) + 0.5;

/**
 * Follows one ray through a nebula (world/nebula.ts). eye and ray are in its axes, lengths in its sizes, y the axis of
 * symmetry. pixel: the angle one covers, in radians. form: its number in NEBULA_FORMS, whose numbers and tints these are.
 * Empty space is leapt over. The number of steps is bounded: when they run short, they grow longer. Returns light, and
 * how much of what lies behind shows through. solid above 0: a ball of that radius at x = 1, which the ray ends at.
 */
export const traceNebula = wgslFn(/* wgsl */ `
fn traceNebula(
  noise: texture_3d<f32>, s: sampler, ends: texture_2d<f32>, knots: texture_2d<f32>, balls: texture_2d<f32>,
  eye: vec3f, ray: vec3f, pixel: f32, jitter: f32, maxSteps: f32, hidden: vec4f, solid: f32,
  form: f32, bound: f32, seed: vec3f, halo: vec4f, n0: vec4f, n1: vec4f, n2: vec4f, n3: vec4f,
  t0: vec3f, t1: vec3f, t2: vec3f, t3: vec3f, t4: vec3f,
) -> vec4f {
  volumeDepth = -1.0;
  let dark = vec4f(0.0, 0.0, 0.0, 1.0);
  if (dot(ray, hidden.xyz) > hidden.w) { return dark; }
  let b = dot(eye, ray);
  // From the middle to the ray's nearest point. Not dot(eye, eye) - b * b, whose figures run out while the cloud is small.
  let across = eye - ray * b;
  let miss = dot(across, across);
  let under = bound * bound - miss;
  var light = vec3f(0.0);
  var through = 1.0;
  var depth = vec2f(0.0);
  let inside = under > 0.0 && -b + sqrt(under) > 0.0;
  if (inside) {
    var end = -b + sqrt(under);
    if (solid > 0.0) {
      let off = eye - vec3f(1.0, 0.0, 0.0);
      let near = dot(off, ray);
      let meets = near * near - dot(off, off) + solid * solid;
      if (meets > 0.0 && -near - sqrt(meets) > 0.0) { end = min(end, -near - sqrt(meets)); }
    }
    var t = max(-b - sqrt(under), 0.0);
    var steps = 0.0;
    var fresh = true;
    while (t < end && steps < maxSteps) {
      steps += 1.0;
      let p = eye + ray * t;
      // What would take the rest of the ray to its end.
      let rest = (end - t) / max(maxSteps - steps, 1.0);
      var gas: NebulaGas;
      // One branch for each form.
      if (form < ${below('lobes')}) { gas = nebulaLobes(noise, s, p, ray, pixel * t, n0, n1, n2, n3, t0, t1, t2, t3, seed); }
      else if (form < ${below('bicone')}) { gas = nebulaBicone(noise, s, p, ray, pixel * t, n0, n1, n2, n3, t0, t1, t2, t3, seed); }
      else if (form < ${below('shells')}) { gas = nebulaShells(noise, s, p, pixel * t, rest, n0, n1, n2, n3, t0, t1, t2, t3, seed); }
      else if (form < ${below('cocoon')}) { gas = nebulaCocoon(noise, s, p, ray, pixel * t, n0, n1, t1, t2, t3, seed); }
      else if (form < ${below('dustdisc')}) { gas = nebulaDisc(noise, s, p, ray, pixel * t, n0, n1, n2, n3, t0, t1, seed); }
      else if (form < ${below('stream')}) { gas = nebulaStream(noise, s, p, n0, n1, n2, t0, t1, t2, t3, seed); }
      else if (form < ${below('towers')}) { gas = nebulaTowers(noise, s, ends, balls, p, pixel * t, n0, t0, t1, t2, t3, seed); }
      else if (form < ${below('threads')}) { gas = nebulaHaze(noise, s, p, n0, t2, seed); }
      else if (form < ${below('blister')}) { gas = nebulaBlister(noise, s, p, ray, pixel * t, n0, t0, t1, t2, t3, seed); }
      else { gas = nebulaWings(noise, s, p, ray, pixel * t, n0, n1, n2, n3, t0, t1, t2, t3, seed); }
      // A ray that grazes a part must not spend all its steps beside it and never see what is behind.
      if (gas.gap > 0.0) {
        t += max(max(gas.gap, 0.5 * gas.fine), 0.7 * rest);
        fresh = true;
        continue;
      }
      let dt = max(gas.fine, rest);
      // Coming out of empty space, each pixel starts at its own depth, or the steps would show as rings.
      if (fresh) {
        fresh = false;
        t += dt * jitter;
        continue;
      }
      let taken = gas.dust * dt;
      let reach = select(dt, (1.0 - exp(-taken)) / max(gas.dust, 1e-6), taken > 1e-4);
      let gain = gas.glow * (reach * through);
      light += gain;
      depth += vec2f(t, 1.0) * (gain.r + gain.g + gain.b);
      through *= exp(-taken);
      if (through < 0.02) { through = 0.0; break; }
      t += dt;
    }
  }
  // The soft glow round it all, worked out along the whole ray.
  let front = smoothstep(-halo.x, halo.x, -b);
  light += t4 * (halo.y * exp(-miss / (halo.x * halo.x)) * front * (0.5 + 0.5 * through));
  if (depth.y > 1e-7) { volumeDepth = depth.x / depth.y; }
  if (form < ${below('lobes')}) { light += nebulaPoint(miss, -b, pixel, through, n3.y); }
  if (form > ${above('dustdisc')} && form < ${below('dustdisc')}) { light += nebulaBorn(eye, ray, pixel, n2, n3, t2, t3); }
  if (inside && form > ${above('threads')} && form < ${below('threads')}) {
    let fine = nebulaThreads(noise, s, knots, balls, eye, ray, pixel, n0, t0, t1);
    // Past frames follow the threads where they are the brighter.
    if (fine.w >= 0.0 && dot(fine.rgb, vec3f(1.0)) > depth.y) { volumeDepth = fine.w; }
    light += fine.rgb;
  }
  if (form > ${above('towers')} && form < ${below('towers')}) { light += nebulaYoung(eye, ray, pixel, through); }
  // The brightest parts level off short of white, so that their colour shows.
  let peak = max(light.r, max(light.g, light.b));
  let over = max(peak - 0.5, 0.0);
  light *= (min(peak, 0.5) + over / (1.0 + over / 0.75)) / max(peak, 1e-9);
  // The shine of what is in the middle, which finds its way out through the dust and may blaze.
  if (halo.w > 0.0) {
    let tight = miss / (halo.z * halo.z);
    let shine = 0.3 * exp(-tight) + exp(-12.0 * tight);
    light += vec3f(1.0, 0.92, 0.84) * (halo.w * shine * smoothstep(-halo.z, halo.z, -b) * (0.6 + 0.4 * through));
  }
  return vec4f(light, through);
}`, [parts, lobes, bicone, shells, cocoon, dustdisc, stream, towers, threads, blister, wings, volumeDepth]);
