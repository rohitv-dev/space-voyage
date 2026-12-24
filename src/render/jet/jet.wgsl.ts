import { wgslFn } from 'three/tsl';
import { KNOTS } from '../../world/quasar';
import { volumeDepth } from '../volume.wgsl';

/**
 * Follows one ray through a jet. Lengths are in light-years from the hole, y along the jet.
 * shape: length, opening, half-width at the hole, strength. disc: radius of the disc, which hides what lies behind it.
 * The samples crowd where the ray passes nearest the axis, so that a thread of light stays smooth from any distance.
 * All its unevenness comes from the noise, read along the logarithm of the distance: it then grows with the jet's
 * width and never comes round again.
 */
export const traceJet = wgslFn(/* wgsl */ `
fn traceJet(
  knots: texture_2d<f32>, noise: texture_3d<f32>, noiseSampler: sampler,
  eye: vec3f, ray: vec3f, pixel: f32, jitter: f32, maxSteps: f32, hidden: vec4f,
  shape: vec4f, speed: f32, disc: f32,
) -> vec4f {
  volumeDepth = -1.0;
  let none = vec4f(0.0, 0.0, 0.0, 1.0);
  if (dot(ray, hidden.xyz) > hidden.w) { return none; }
  let size = shape.x;
  let flat = max(dot(ray.xz, ray.xz), 1e-6);
  let middle = -dot(eye.xz, ray.xz) / flat;
  let miss = length(eye.xz + ray.xz * middle);
  // Nothing is further from the axis than this: its glow, its kinks, and its bend at the end.
  let wide = shape.y * size * 9.0 + shape.z * 8.0;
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
  let cross = -eye.y * inverse;
  if (cross > 0.0 && length(eye.xz + ray.xz * cross) < disc) { behind = cross; }

  let there = abs(eye.y + ray.y * middle);
  let width = length(vec2f(shape.z, shape.y * there));
  // A ray that crosses the cone's way, and passes well outside it, meets none of it. Far out, where it bends, is left alone.
  if (there < 0.4 * size && flat > 100.0 * shape.y * shape.y && miss > 9.0 * (shape.z + shape.y * there)) { return none; }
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
  let inGalaxy = smoothstep(2e3, 2e4, apart) * (1.0 - smoothstep(2e5, 4e5, apart));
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
    let along = 2.6 * pow(1.0 + far / 0.01, -0.36) + 0.3 + 0.22 * smoothstep(0.3, 0.75, s);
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
    thread += 6.0 * exp(-r2 * 5.0) / (1.0 + root * root);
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
    if (side < 0.0) { beamed *= mix(1.0, 0.4, smoothstep(5.0, 500.0, far)); }
    var gain = (thread * vec3f(0.34, 0.42, 1.0) + bright * vec3f(0.64, 0.58, 1.0)) * (beamed * ends * thin * dt / (1.772 * shown));
    // Among the stars, a thread only a few pixels wide is brightened, to stand out from the galaxy's glow.
    gain *= 1.0 + select(3.0, 18.0, side > 0.0) * inGalaxy * (1.0 - smoothstep(1.0, 9.0, across));
    // Close up, where it fills much of the picture, the eye turns down so that its insides show.
    gain *= mix(1.0, mix(0.45, 0.16, outside), smoothstep(10.0, 80.0, across) * smoothstep(0.02, 0.1, s));
    // Gas right round the camera thins out, and breaks into strands that pass by.
    gain *= mix(0.04, 1.0, smoothstep(0.0, 9.0 * w, t));
    gain *= mix(1.0, 0.08 + 3.0 * strand * smoothstep(0.4, 0.62, grain.w), 1.0 - smoothstep(5.0 * w, 28.0 * w, t));
    if (t > behind) { gain *= 0.12; }
    light += gain;
    depth += vec2f(t, 1.0) * (gain.r + gain.b);
  }
  if (depth.y > 1e-9) { volumeDepth = depth.x / depth.y; }
  // The brightest parts level off short of white, so that their colour and what is inside them show.
  light *= shape.w;
  let peak = max(light.r, max(light.g, light.b));
  let over = max(peak - 0.35, 0.0);
  light *= (min(peak, 0.35) + over / (1.0 + over / 0.65)) / max(peak, 1e-9);
  return vec4f(light, 1.0);
}`, [volumeDepth]);

/**
 * The glare of a quasar's core. toward: the way to it. pixels: the width of its point, and of its halo, in radians.
 * strength: of the point, and of the halo. hole: the angle of the black shadow, which the halo leaves dark.
 */
export const coreGlare = wgslFn(/* wgsl */ `
fn coreGlare(ray: vec3f, toward: vec3f, right: vec3f, up: vec3f, widths: vec2f, strength: vec2f, hole: f32) -> vec4f {
  if (dot(ray, toward) <= 0.0) { return vec4f(0.0); }
  let away = length(cross(ray, toward));
  let point = away / widths.x;
  let halo = away / widths.y;
  let core = strength.x * exp(-point * point);
  let soft = strength.y * (pow(1.0 + halo * halo, -1.4) + 0.06 * pow(1.0 + halo * halo / 36.0, -1.2));
  let outside = smoothstep(hole, 1.8 * hole + 1e-9, away);
  // Four faint spikes, as a telescope gives anything this bright.
  let flat = vec2f(dot(ray - toward, right) + dot(ray - toward, up), dot(ray - toward, up) - dot(ray - toward, right)) * 0.7071;
  let thin = 0.45 * widths.x;
  let spikes = exp(-flat.y * flat.y / (thin * thin) - abs(flat.x) / (2.2 * widths.y))
    + exp(-flat.x * flat.x / (thin * thin) - abs(flat.y) / (2.2 * widths.y));
  return vec4f(vec3f(0.72, 0.80, 1.0) * (core + 0.05 * strength.x * spikes) + vec3f(0.38, 0.45, 1.0) * soft * outside, 0.0);
}`);
