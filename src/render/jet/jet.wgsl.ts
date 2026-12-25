import { wgsl, wgslFn } from 'three/tsl';
import { KNOTS } from '../../world/quasar';
import { skyAngle } from '../sky/sky.wgsl';
import { volumeDepth } from '../volume.wgsl';

/** The peak light of a hushed jet's beam, seen from the side: from near the hole, and from far off. */
const BEAM = { near: 0.04, far: 0.3 };

/**
 * Follows one ray through a jet. Lengths are in light-years from the hole, y along the jet.
 * shape: length, opening, half-width at the hole, strength. disc: radius of the disc, which hides what lies behind it.
 * unit: the length over 3C 273's, for which the distances in light-years here were made. tint: over its colours.
 * shade: the shadow of a hole in front of it (shadowOf in frontLens.ts), or a cosine over 1 for none.
 * soft: 1 for the disc to hide less and less towards its rim (Jet.soft), 0 for a sharp one.
 * fade: how much of its light is gone by its end. hush: how much is held back at its root (Jet). back: over the -y side.
 * The samples crowd where the ray passes nearest the axis, so that a thread of light stays smooth from any distance.
 * All its unevenness comes from the noise, read along the logarithm of the distance: it then grows with the jet's
 * width and never comes round again.
 * A hushed jet (M87's and the imagined ones) also has a smooth beam, worked out exactly and not from samples, so that
 * it is unbroken from the hole outwards at any distance. Its knots are swellings on it.
 */
export const traceJet = wgslFn(/* wgsl */ `
fn traceJet(
  knots: texture_2d<f32>, noise: texture_3d<f32>, noiseSampler: sampler,
  eye: vec3f, ray: vec3f, pixel: f32, jitter: f32, maxSteps: f32, hidden: vec4f,
  shape: vec4f, speed: f32, disc: f32, unit: f32, tint: vec3f, fade: f32, hush: f32, back: f32, shade: vec4f, soft: f32,
) -> vec4f {
  volumeDepth = -1.0;
  let none = vec4f(0.0, 0.0, 0.0, 1.0);
  if (dot(ray, hidden.xyz) > hidden.w || dot(ray, shade.xyz) > shade.w) { return none; }
  let size = shape.x;
  let flat = max(dot(ray.xz, ray.xz), 1e-6);
  let middle = -dot(eye.xz, ray.xz) / flat;
  let miss = length(eye.xz + ray.xz * middle);
  // Nothing is further from the axis than this: its glow, its kinks, and its bend at the end. From far off, the beam
  // of a hushed jet is a few pixels wide, which is more.
  let least = select(0.0, 6.0 * pixel * max(middle, 0.0), hush > 0.0);
  let wide = shape.y * size * 9.0 + shape.z * 8.0 + least;
  let half2 = (wide * wide - miss * miss) / flat;
  if (half2 <= 0.0) { return none; }
  let inverse = 1.0 / select(ray.y, 1e-9, abs(ray.y) < 1e-9);
  let a = (-1.15 * size - eye.y) * inverse;
  let b = (1.15 * size - eye.y) * inverse;
  var start = max(max(min(a, b), middle - sqrt(half2)), 0.0);
  let end = min(max(a, b), middle + sqrt(half2));
  if (end <= start) { return none; }
  // Where the ray goes through the disc, beyond which little is seen.
  var behind = 1e30;
  var through = 0.12; // the share that shows from there
  let cross = -eye.y * inverse;
  let rim = disc * (1.0 + soft / 3.0); // a soft one reaches to where the gas ends
  let crossed = length(eye.xz + ray.xz * cross);
  if (cross > 0.0 && crossed < rim) {
    behind = cross;
    if (soft > 0.0) { through = mix(0.12, 1.0, smoothstep(0.5 * disc, rim, crossed)); }
  }

  let there = abs(eye.y + ray.y * middle);
  let width = length(vec2f(shape.z, shape.y * there));
  // A ray that crosses the cone's way, and passes well outside it, meets none of it. Far out, where it bends, is left alone.
  if (there < 0.4 * size && flat > 100.0 * shape.y * shape.y && miss > 9.0 * (shape.z + shape.y * there) + least) { return none; }
  let reach = max(length(vec2f(miss, width)) / sqrt(flat), 1e-7);
  let first = atan((start - middle) / reach);
  let last = atan((end - middle) / reach);
  // Seen nearly end on, it lies over itself many times, and fewer samples tell the same.
  // From within it, all is soft and passing by, which fewer samples show as well.
  let outside = smoothstep(2.0, 8.0, length(eye.xz) / (shape.z + shape.y * abs(eye.y)));
  let steps = max(floor(maxSteps * min(mix(0.6, 1.0, smoothstep(0.02, 0.2, flat)), mix(0.45, 1.0, outside))), 8.0);
  let each = (last - first) / steps;
  // Seen from among the galaxy's stars, but not from beside the disc.
  let apart = length(eye);
  let inGalaxy = smoothstep(2e3 * unit, 2e4 * unit, apart) * (1.0 - smoothstep(2e5 * unit, 4e5 * unit, apart));
  var light = vec3f(0.0);
  var depth = vec2f(0.0);
  for (var i = 0.0; i < steps; i += 1.0) {
    let angle = first + each * (i + jitter);
    let c = max(cos(angle), 1e-4);
    let t = middle + reach * tan(angle);
    let dt = reach * each / (c * c);
    let p = eye + ray * t;
    let far = abs(p.y);
    let s = far / size;
    if (s > 1.12) { continue; }
    let side = select(-1.0, 1.0, p.y >= 0.0);
    let out = log(far + shape.z) + 3.7 * side;
    // Near the end it bends aside and loosens.
    let bend = smoothstep(0.7, 1.1, s);
    let w = length(vec2f(shape.z, shape.y * far)) * (1.0 + 0.8 * bend);
    // Thinner than the pixels can show, it widens, and dims by less than that, to stay in sight.
    let footprint = max(pixel * t, 1e-20);
    let off = bend * bend * size * 0.012 * vec2f(1.0, -0.6);
    // Too far out for any of it, however it kinks here.
    if (length(p.xz - off) > 5.5 * max(w, 1.4 * footprint) + 8.0 * w * (smoothstep(0.12, 0.6, s) + bend)) { continue; }
    // Beside the disc it is a smooth beam, which needs no noise at all.
    let rough = smoothstep(0.004, 0.03, s);
    var way = vec4f(0.5);
    if (rough > 0.0) { way = textureSampleLevel(noise, noiseSampler, vec3f(0.31 + 0.137 * out, 0.62 + 0.071 * out, 1.9 * out), 0.0); }
    // Small uneven kinks, more of them further out, and the last stretch torn about.
    let kink = (way.xy - 0.5) * w * (3.4 * smoothstep(0.12, 0.6, s) + 4.0 * smoothstep(0.72, 1.0, s));
    let q = p.xz - off - kink;
    // Among the stars it keeps a little wider still, or the galaxy's glow swallows it.
    let shown = max(w, (0.9 + 0.5 * inGalaxy) * footprint);
    let thin = sqrt(w / shown);
    let r2 = dot(q, q) / (shown * shown);
    if (r2 > 22.0) { continue; }
    // How many pixels wide it is decides which sizes of structure can be drawn.
    let across = w / footprint;
    let fine = smoothstep(1.5, 5.0, across) * rough;
    let coarse = smoothstep(0.15, 0.7, across) * rough;
    // Further out the beam between the knots is narrower than the jet, where the pixels can show it.
    let slim = r2 * mix(1.0, 2.2, fine * smoothstep(0.45, 0.7, s));
    var clump = 0.5;
    var grain = vec4f(0.5);
    var u = vec2f(0.0);
    var form = exp(-r2);
    if (coarse > 0.0 && r2 < 9.0) {
      // Turned further round the further out, so that what lies in it winds round the jet.
      let turn = 24.0 * side * out + 5.0 * way.z;
      u = vec2f(cos(turn) * q.x - sin(turn) * q.y, sin(turn) * q.x + cos(turn) * q.y) / shown;
      // Clumps and gaps, then threads longer than they are wide.
      let lump = textureSampleLevel(noise, noiseSampler, vec3f(u * 0.09 + out * vec2f(0.193, 0.327), 5.3 * out), 0.0);
      grain = textureSampleLevel(noise, noiseSampler, vec3f(u * 0.23 + out * vec2f(0.371, 0.613), 11.0 * out), 0.0);
      clump = mix(0.5, smoothstep(0.38, 0.62, lump.x), coarse);
      let ridge = max(1.0 - 4.0 * abs(grain.y - 0.5), 0.0);
      let r = sqrt(slim);
      let rim = exp(-(r - 0.95) * (r - 0.95) * 6.0);
      // Ragged threads at the edges, a broken middle, and dim gaps between.
      let torn = (0.08 + 2.0 * clump * clump) * (exp(-slim * 1.6) * (0.15 + 1.7 * smoothstep(0.35, 0.68, grain.x)) + rim * (0.08 + 2.6 * ridge * ridge));
      form = mix(exp(-r2) * (0.25 + 1.5 * clump), torn, fine);
    } else if (coarse > 0.0) {
      form = exp(-r2) * (1.0 - fine);
    }
    let ridge = max(1.0 - 4.0 * abs(grain.y - 0.5), 0.0);
    let strand = ridge * ridge;
    // Bright as it leaves the hole, dim for a long way, and brighter again in its outer half.
    let along = 2.6 * pow(1.0 + far / (0.01 * unit), -0.36) + 0.3 + 0.22 * smoothstep(0.3, 0.75, s);
    let ends = smoothstep(shape.z, 4.0 * shape.z, far) * (1.0 - smoothstep(0.82, 1.1, s));
    // A faint wide sheath round the thread.
    // Long bright stretches and dim gaps, uneven in length. The root stays whole.
    // Too thin to show its insides, the gaps stay shallower, or the line would break into dashes.
    let gap = smoothstep(0.4, 0.6, way.w);
    let beads = mix(1.0, mix(0.45 + 1.1 * gap, 0.05 + 1.9 * gap * gap, fine), coarse);
    // Out there the knots carry the light, and the beam between them is faint.
    var thread = along * beads * mix(1.0, 0.6, fine * smoothstep(0.55, 0.7, s)) * (form + 0.012 * exp(-r2 * 0.15));
    // Where it leaves the hole, a narrow bright beam.
    let root = far / (90.0 * shape.z);
    thread += 6.0 * exp(-r2 * 5.0) / (1.0 + root * root) * (1.0 - step(1e-3, hush));
    var bright = 0.0;
    // The innermost knot is past a tenth of the way out, and each stays within a few widths of the axis.
    let knotty = select(0, ${KNOTS}, s > 0.08 && r2 < 14.0 && t < behind);
    for (var k = 0; k < knotty; k++) {
      let knot = textureLoad(knots, vec2i(k, 0), 0);
      let broad = knot.y * w;
      var ds = (s - knot.x) * size;
      if (ds < -8.0 * broad || ds > 30.0 * broad) { continue; }
      let aside = vec2f(cos(knot.w), sin(knot.w));
      let at = q - 0.4 * w * aside;
      // A sharp slanted face towards the core, as shocks have, and a short ragged tail away from it.
      ds += 0.8 * dot(at, aside) + mix(0.0, 5.0 * (grain.z - 0.5) * broad, coarse);
      let sharp = max(0.4 * broad, 0.9 * footprint);
      let tail = max(3.2 * broad, 0.9 * footprint);
      let longwise = ds / select(tail, sharp, ds < 0.0);
      let blur = max(0.9 * broad, 0.9 * footprint);
      let ragged = length(at) + mix(0.0, 2.2 * (grain.w - 0.5) * w, fine);
      let inside = exp(-ragged * ragged * ragged * ragged / (blur * blur * blur * blur));
      let body = inside * exp(-longwise * longwise);
      if (body < 0.003) { continue; }
      // Inside, dark cells and bright folds, and a face brighter than all behind it.
      var cells = 1.0;
      if (fine > 0.0) {
        let cell = textureSampleLevel(noise, noiseSampler, vec3f(u * 0.4 + knot.ww, 13.0 * out), 0.0);
        let fold = max(1.0 - 5.0 * abs(cell.y - 0.5), 0.0);
        // Fading behind the face.
        cells = mix(1.0, (0.04 + 1.7 * smoothstep(0.44, 0.58, cell.x) + 1.3 * fold * fold) * (0.3 + 0.7 * exp(-max(ds, 0.0) / (2.0 * broad))), fine);
      }
      let face = 1.0 + 3.0 * exp(-ds * ds / (1.5 * sharp * sharp));
      bright += 0.42 * knot.z * cells * face * body;
    }
    bright *= mix(1.6, 0.16, smoothstep(4.0, 45.0, across));
    // Light from gas coming this way is beamed up, from gas going away down.
    let cosine = -side * ray.y;
    let shift = sqrt(1.0 - speed * speed) / (1.0 - speed * cosine);
    var beamed = clamp(shift * shift * shift, 0.05, 4.0);
    // Only one side is seen from home. Away from the hole the other is kept faint.
    if (side < 0.0) { beamed *= mix(1.0, 0.4, smoothstep(5.0 * unit, 500.0 * unit, far)); }
    var gain = (thread * vec3f(0.34, 0.42, 1.0) + bright * vec3f(0.64, 0.58, 1.0)) * (beamed * ends * thin * dt / (1.772 * shown));
    // A hushed root keeps its own violet-blue, and takes its colour and light only well away from the hole.
    let rise = 1.0 - hush * (1.0 - smoothstep(0.015, 0.11, s));
    gain *= mix(vec3f(1.0), tint, rise) * (rise * (1.0 - fade * smoothstep(0.4, 1.0, s)));
    if (side < 0.0) { gain *= back; }
    // Among the stars, a thread only a few pixels wide is brightened, to stand out from the galaxy's glow.
    gain *= 1.0 + select(3.0, 18.0, side > 0.0) * inGalaxy * (1.0 - smoothstep(1.0, 9.0, across)) * (1.0 - step(1e-3, hush));
    // Close up, where it fills much of the picture, the eye turns down so that its insides show.
    gain *= mix(1.0, mix(0.45, 0.16, outside), smoothstep(10.0, 80.0, across) * smoothstep(0.02, 0.1, s));
    // Gas right round the camera thins out, and breaks into strands that pass by.
    gain *= mix(0.04, 1.0, smoothstep(0.0, 9.0 * w, t));
    gain *= mix(1.0, 0.08 + 3.0 * strand * smoothstep(0.4, 0.62, grain.w), 1.0 - smoothstep(5.0 * w, 28.0 * w, t));
    if (t > behind) { gain *= through; }
    light += gain;
    depth += vec2f(t, 1.0) * (gain.r + gain.b);
  }
  // The brightest parts level off short of white, so that their colour and what is inside them show.
  light *= shape.w;
  // The beam: a round gaussian about the axis, whose light along a whole ray is known exactly.
  if (hush > 0.0) {
    var high = abs(eye.y + ray.y * middle);
    let s = high / size;
    let side = select(-1.0, 1.0, eye.y + ray.y * middle >= 0.0);
    // It follows the thread's bend and kinks, so that the knots sit on it.
    let bend = smoothstep(0.7, 1.1, s);
    var centre = bend * bend * size * 0.012 * vec2f(1.0, -0.6);
    if (s > 0.12) {
      let out = log(high + shape.z) + 3.7 * side;
      let way = textureSampleLevel(noise, noiseSampler, vec3f(0.31 + 0.137 * out, 0.62 + 0.071 * out, 1.9 * out), 0.0);
      let w = length(vec2f(shape.z, shape.y * high)) * (1.0 + 0.8 * bend);
      centre += (way.xy - 0.5) * w * (3.4 * smoothstep(0.12, 0.6, s) + 4.0 * smoothstep(0.72, 1.0, s));
    }
    let beside = eye.xz - centre;
    let at = -dot(beside, ray.xz) / flat;
    high = abs(eye.y + ray.y * at);
    // Narrow where it leaves the hole, and never thinner than the pixels can show, without dimming.
    let thick = length(vec2f(0.25 * shape.z, 0.7 * shape.y * high)) * (1.0 + 0.8 * bend);
    let shown = max(thick, 1.4 * pixel * max(at, 0.0));
    let q = length(beside + ray.xz * at) / shown;
    let front = smoothstep(-1.5, 1.5, at * sqrt(flat) / shown);
    // Brighter from further off, where it is seen against the galaxy's glow.
    let strong = mix(${BEAM.near}, ${BEAM.far}, smoothstep(-13.0, -2.0, log(max(apart, 1e-9) / size)));
    // See-through over the hole and its ring.
    let along = smoothstep(0.5 * shape.z, 2.0 * shape.z, high) * mix(0.5, 1.0, smoothstep(2.0 * shape.z, 12.0 * shape.z, high))
      * (1.0 - fade * smoothstep(0.4, 1.0, high / size)) * (1.0 - smoothstep(0.82, 1.1, high / size));
    var beam = strong * along * exp(-q * q) * front / max(sqrt(flat), 0.3);
    if (side < 0.0) { beam *= back; }
    if (at > behind) { beam *= through; }
    light += beam * vec3f(0.5, 0.68, 1.0);
    depth += vec2f(at, 1.0) * (1.5 * beam / max(shape.w, 1e-3));
  }
  if (depth.y > 1e-9) { volumeDepth = depth.x / depth.y; }
  let peak = max(light.r, max(light.g, light.b));
  let over = max(peak - 0.35, 0.0);
  light *= (min(peak, 0.35) + over / (1.0 + over / 0.65)) / max(peak, 1e-9);
  return vec4f(light, 1.0);
}`, [volumeDepth]);

/** Four faint spikes, as a telescope gives anything this bright, seen along d round a point of it at toward. */
const spikesAlong = wgsl(/* wgsl */ `
fn spikesAlong(d: vec3f, toward: vec3f, right: vec3f, up: vec3f, widths: vec2f) -> f32 {
  if (dot(d, toward) <= 0.0) { return 0.0; }
  let flat = vec2f(dot(d - toward, right) + dot(d - toward, up), dot(d - toward, up) - dot(d - toward, right)) * 0.7071;
  let thin = 0.45 * widths.x;
  return exp(-flat.y * flat.y / (thin * thin) - abs(flat.x) / (2.2 * widths.y))
    + exp(-flat.x * flat.x / (thin * thin) - abs(flat.y) / (2.2 * widths.y));
}`);

/** The glare's light seen along d, but for its spikes. extra: how much more of the sky a pixel holds than without a lens. keep: of its sharp parts. */
const glareAlong = wgsl(/* wgsl */ `
fn glareAlong(d: vec3f, toward: vec3f, widths: vec2f, strength: vec2f, hole: f32, extra: f32, keep: f32) -> vec3f {
  if (dot(d, toward) <= 0.0) { return vec3f(0.0); }
  let away = length(cross(d, toward));
  let point = away / sqrt(widths.x * widths.x + extra * extra);
  let halo = away / widths.y;
  let core = keep * strength.x * exp(-point * point);
  let soft = strength.y * (pow(1.0 + halo * halo, -1.4) + 0.06 * pow(1.0 + halo * halo / 36.0, -1.2));
  let outside = smoothstep(hole, 1.8 * hole + 1e-9, away);
  return vec3f(0.72, 0.80, 1.0) * core + vec3f(0.38, 0.45, 1.0) * soft * outside;
}`);

/**
 * The glare of a quasar's core. toward: the way to it. widths: of its point, and of its halo, in radians.
 * strength: of the point, and of the halo. hole: the angle of its own black shadow, which the halo leaves dark.
 * A hole or neutron star in front (frontLens.ts) bends it as the rest of the sky, or hides it. eye: from that one, in
 * horizon radii. front: how far its bent sky shows, a neutron star's radius, and how much of that is drawn as a ball.
 * The spikes are the camera's and stay straight: they stand on the images of the core, near and far (imagesOf in
 * frontLens.ts), each the way to it and its brightness.
 */
export const coreGlare = wgslFn(/* wgsl */ `
fn coreGlare(
  lut: texture_2d<f32>, lutSampler: sampler, ray: vec3f, toward: vec3f, right: vec3f, up: vec3f, widths: vec2f,
  strength: vec2f, hole: f32, eye: vec3f, front: vec3f, near: vec4f, far: vec4f, pixelAngle: f32,
) -> vec4f {
  let spike = vec3f(0.72, 0.80, 1.0) * 0.05 * strength.x;
  let plain = glareAlong(ray, toward, widths, strength, hole, 0.0, 1.0) + spike * spikesAlong(ray, toward, right, up, widths);
  if (front.x <= 0.0) { return vec4f(plain, 0.0); }
  // The ray is bent as lensPicture (bare.wgsl.ts) bends it.
  let rc = length(eye);
  let outward = eye / rc;
  let side = cross(outward, ray);
  let sine = length(side);
  var across = normalize(cross(outward, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(outward.x) > 0.9)));
  if (sine > 1e-6) { across = cross(side, outward) / sine; }
  let seen = atan2(sine, -dot(outward, ray));
  let source = skyAngle(lut, lutSampler, seen, rc);
  var bent = vec3f(0.0);
  if (source > -1e8) {
    let half = 0.6 * pixelAngle;
    let low = skyAngle(lut, lutSampler, max(seen - half, 0.0), rc);
    let high = skyAngle(lut, lutSampler, min(seen + half, 3.14159265), rc);
    // By the ring one pixel holds much sky, where the sharp point would sparkle: it widens and dims, and at the very
    // edge it is left out. As for the stars, the lens brightens it twelve times at most.
    var extra = 0.0;
    var keep = 0.0;
    if (low > -1e8 && high > -1e8) {
      let radial = abs(high - low) / (2.0 * half);
      let around = abs(sin(source)) / max(sin(seen), 1e-6);
      extra = max(max(radial, around) - 1.0, 0.0) * 2.0 * half;
      keep = widths.x * widths.x / (widths.x * widths.x + extra * extra) * min(1.0, 12.0 * radial * around);
    }
    bent = glareAlong(sin(source) * across - cos(source) * outward, toward, widths, strength, hole, extra, keep);
  }
  // A neutron star's ball hides what is behind it.
  if (front.y > 0.0) {
    let edge = front.y / sqrt(1.0 - 1.0 / front.y);
    let rim = asin(min(edge * sqrt(1.0 - 1.0 / rc) / rc, 1.0));
    bent *= 1.0 - clamp(0.5 + (rim - seen) / pixelAngle, 0.0, 1.0) * front.z;
  }
  bent += spike * (near.w * spikesAlong(ray, near.xyz, right, up, widths) + far.w * spikesAlong(ray, far.xyz, right, up, widths));
  return vec4f(mix(plain, bent, front.x), 0.0);
}`, [glareAlong, spikesAlong, skyAngle]);
