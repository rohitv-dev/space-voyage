import { wgsl, wgslFn } from 'three/tsl';
import { HELIX_BUNCHES, HELIX_PIECES } from '../../world/precession';
import { volumeDepth } from '../volume.wgsl';

/** Winitzki's, good to about 1 in 10,000. */
const errorFunction = wgsl(/* wgsl */ `
fn helixErf(x: f32) -> f32 {
  let s = x * x;
  return sign(x) * sqrt(1.0 - exp(-s * (1.273240 + 0.147 * s) / (1.0 + 0.147 * s)));
}`);

/**
 * The light of a ray from two precessing jets. Lengths are in light-years from the hole, y the middle of the cone.
 * shape: length, opening, half-width at the hole, strength. disc: radius of the disc, which stands across the jet as it
 * leaves now and hides what lies behind it. star: the companion's place in the jet's axes and its radius, which hides
 * what lies behind it too.
 * points: one jet's points from the hole out, and how far along each is (jetPoints in precession.ts). The other jet is
 * opposite, point for point.
 * A jet is a chain of straight pieces, each with a round gaussian across it, whose light along a whole ray is known
 * exactly: there are no steps and no noise, so nothing bands. Thinner than a pixel, it is widened to one and dimmed by
 * less than that, as jet.wgsl.ts does. Bright clumps are tied to when the gas left, so they fly outwards with it.
 */
export const traceHelix = wgslFn(/* wgsl */ `
fn traceHelix(
  points: texture_2d<f32>, eye: vec3f, ray: vec3f, pixel: f32, hidden: vec4f, shape: vec4f, helix: vec3f, disc: f32, star: vec4f,
  speed: f32,
) -> vec4f {
  volumeDepth = -1.0;
  if (dot(ray, hidden.xyz) > hidden.w) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let size = shape.x;
  let lean = sin(helix.x);
  let rise = cos(helix.x);
  // Where the ray goes through the disc, beyond which little is seen.
  let pole = vec3f(lean * cos(6.2831853 * helix.y), rise, lean * sin(6.2831853 * helix.y));
  var behind = 1e30;
  let slope = dot(ray, pole);
  let meets = -dot(eye, pole) / select(slope, 1e-9, abs(slope) < 1e-9);
  if (meets > 0.0 && length(eye + ray * meets) < disc) { behind = meets; }
  // And where it meets the star, behind which nothing is. By the cross product, which stays exact for a small ball far off.
  var covered = 1e30;
  let toStar = star.xyz - eye;
  let past = length(cross(toStar, ray));
  let ahead = dot(toStar, ray);
  if (past < star.w && ahead > 0.0) { covered = ahead - sqrt(star.w * star.w - past * past); }
  var light = vec3f(0.0);
  var depth = vec2f(0.0);
  for (var one = 0; one < 2; one++) {
    let side = select(-1.0, 1.0, one == 0);
    for (var bunch = 0; bunch < ${HELIX_BUNCHES}; bunch++) {
      let first = bunch * ${HELIX_PIECES};
      let low = textureLoad(points, vec2i(first, 0), 0).w;
      let high = textureLoad(points, vec2i(first + ${HELIX_PIECES}, 0), 0).w;
      // A ball round the whole bunch. A ray that passes it by meets none of its pieces.
      let middle = vec3f(0.0, side * 0.5 * (low + high) * rise, 0.0) - eye;
      let ahead = dot(middle, ray);
      let around = 0.5 * (high - low) * rise + high * lean;
      let ball = around + 5.0 * max(shape.z + shape.y * high, pixel * max(ahead + around, 0.0));
      if (ahead < -ball || length(middle - ray * ahead) > ball) { continue; }
      var here = textureLoad(points, vec2i(first, 0), 0);
      for (var i = 0; i < ${HELIX_PIECES}; i++) {
        let before = here;
        let after = textureLoad(points, vec2i(first + i + 1, 0), 0);
        let a = side * before.xyz - eye;
        let e = side * (after.xyz - before.xyz);
        let inner = before.w;
        let outer = after.w;
        here = after;
        let ta = dot(a, ray);
        let te = dot(e, ray);
        // Only what lies ahead of the camera.
        if (ta <= 0.0 && ta + te <= 0.0) { continue; }
        var lo = 0.0;
        var hi = 1.0;
        if (ta < 0.0) { lo = -ta / te; }
        if (ta + te < 0.0) { hi = -ta / te; }
        let p = a - ray * ta;
        let q = e - ray * te;
        let qq = dot(q, q);
        let u0 = select(0.5, -dot(p, q) / qq, qq > 1e-30);
        let at = clamp(u0, lo, hi);
        let far = mix(inner, outer, at);
        // Nothing shows this near the root (ends, below), where the way out from the hole has no direction.
        if (far <= shape.z) { continue; }
        let t = max(ta + at * te, 0.0);
        let w = shape.z + shape.y * far;
        let shown = max(max(w, pixel * t), 1e-20);
        let miss = p + q * u0;
        if (dot(miss, miss) > 20.0 * shown * shown) { continue; }
        let k = sqrt(qq) / shown;
        var amount = 0.0;
        if (k < 0.2) {
          // Seen end on: its middle stands for all of it.
          let v = p + q * (0.5 * (lo + hi));
          amount = length(e) * (hi - lo) / (1.772454 * shown) * exp(-dot(v, v) / (shown * shown));
        } else {
          amount = length(e) / sqrt(qq) * exp(-dot(miss, miss) / (shown * shown))
            * 0.5 * (helixErf(k * (hi - u0)) - helixErf(k * (lo - u0)));
        }
        let s = far / size;
        // When it left, in turns: clumps, which fade where the pixels cannot part them.
        let left = 6.2831853 * (helix.y - far / helix.z);
        let parted = smoothstep(3.0 * pixel * max(t, 1e-6), 8.0 * pixel * max(t, 1e-6), 0.2 * helix.z);
        let clumps = 1.0 + 0.75 * parted * sin(5.0 * left) * sin(3.0 * left + 1.3);
        let along = 0.35 + 1.4 / (1.0 + far / (0.3 * helix.z));
        let ends = smoothstep(shape.z, 4.0 * shape.z, far) * (1.0 - smoothstep(0.6, 1.0, s));
        // Each blob flies straight out from the hole, so its way is that to where it is.
        let cosine = -side * dot(normalize(mix(before.xyz, after.xyz, at)), ray);
        let shift = sqrt(1.0 - speed * speed) / (1.0 - speed * cosine);
        var gain = amount * along * clumps * ends * sqrt(w / shown) * clamp(shift * shift * shift, 0.4, 2.2);
        // Gas right round the camera thins out.
        gain *= mix(0.04, 1.0, smoothstep(0.0, 9.0 * w, t));
        if (t > behind) { gain *= 0.12; }
        if (t > covered) { gain = 0.0; }
        light += gain * mix(vec3f(0.55, 0.68, 1.0), vec3f(1.0, 0.6, 0.45), smoothstep(0.15, 0.8, s));
        depth += vec2f(t, 1.0) * gain;
      }
    }
  }
  light *= shape.w;
  if (depth.y > 1e-9) { volumeDepth = depth.x / depth.y; }
  let peak = max(light.r, max(light.g, light.b));
  let over = max(peak - 0.35, 0.0);
  light *= (min(peak, 0.35) + over / (1.0 + over / 0.65)) / max(peak, 1e-9);
  return vec4f(light, 1.0);
}`, [volumeDepth, errorFunction]);
