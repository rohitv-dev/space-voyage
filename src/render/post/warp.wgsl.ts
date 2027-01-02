import { wgslFn } from 'three/tsl';

/** One reading of the scene and its glow, black past a soft round border. */
const warpSeen = wgslFn(/* wgsl */ `
fn warpSeen(source: texture_2d<f32>, glow: texture_2d<f32>, s: sampler, q: vec2f, strength: f32, soft: f32) -> vec3f {
  // Round, so that a small view does not show as a box. With no softness it is past all the view, and a pinch, which
  // reads just outside, leaves no black rim.
  let rim = 2.0 - clamp(soft / 0.2, 0.0, 1.0);
  let inside = 1.0 - smoothstep(rim - max(soft * 3.0, 0.001), rim, length(q - 0.5) * 2.0);
  // Past a border the picture is read back mirrored: the edge pixels drawn out would show as lines. Inside it q is as is.
  var back = select(q, -q, q < vec2f(0.0));
  back = select(back, 2.0 - back, back > vec2f(1.0));
  let here = textureSampleLevel(source, s, back, 0.0);
  return (here.rgb + textureSampleLevel(glow, s, back, 0.0).rgb * strength * here.a) * inside;
}`);

/**
 * The light of a warp jump, for develop to turn into the picture: the scene and its glow, bent by a lens and a ring,
 * smeared about the middle into a trail, under streaks rushing out of it. view: inner and outer size, how
 * much shows, softness of the border. tube: strength of the streaks, how far they have parted, their length, and how
 * far along. lens: bulge of the middle, the ring's radius and strength, and the parting of the colours. With sizes of
 * 1 and nothing else it is the light as it is. Streaks and swell are divided by the exposure, which is then without
 * effect on them.
 */
export const warpLight = wgslFn(/* wgsl */ `
fn warpLight(source: texture_2d<f32>, glow: texture_2d<f32>, s: sampler, pixel: vec2f, strength: f32, exposure: f32, frame: f32, view: vec4f, tube: vec4f, lens: vec4f, swell: f32) -> vec4f {
  let size = vec2f(textureDimensions(source));
  let p = pixel / size - 0.5;
  // In half heights of the picture, so that the lens, the ring and the tunnel are round.
  let wide = vec2f(size.x / size.y, 1.0) * 2.0;
  let a = p * wide;
  let r = max(length(a), 0.001);
  let noise = fract(52.9829189 * fract(dot(pixel + 5.588238 * (frame % 64.0), vec2f(0.06711056, 0.00583715))));
  // The ring shifts what it passes in and then out, as rippled glass does. Not at the very middle, and not by so much
  // that the view would fold.
  let x = (r - lens.y) / 0.1;
  let shift = lens.z * 2.33 * x * exp(-x * x) * smoothstep(0.0, 0.3, r);
  var seen = vec3f(0.0);
  if (view.z > 0.0) {
    let bent = a / (1.0 + lens.x * exp(-2.0 * r * r)) / wide;
    let low = 1.0 / max(view.y, 0.001);
    let high = max(1.0 / max(view.x, 0.001), low);
    let spans = high / low;
    // The thing itself, at the near end of its trail. At the ring red is shifted a little more than green, blue less.
    for (var i = 0; i < 3; i++) {
      let q = bent * (1.0 + shift * (1.2 - 0.2 * f32(i)) / r) * high + 0.5;
      seen[i] = warpSeen(source, glow, s, q, strength, view.w)[i];
    }
    let smear = 1.0 - 1.0 / spans;
    if (smear > 0.001) {
      var sum = vec3f(0.0);
      var total = vec3f(0.0);
      var most = vec3f(0.0);
      for (var i = 0; i < 32; i++) {
        // 0 at the near end and 1 at the far one, spaced by ratio and started by noise so that there are no bands.
        let along = (f32(i) + noise) / 32.0;
        let c = warpSeen(source, glow, s, bent * (1.0 + shift / r) * (high * pow(spans, -along)) + 0.5, strength, view.w);
        // Down to nothing at the far end, so that it has no edge and no second copy of the thing shows.
        let rest = (1.0 - along) * (1.0 - along);
        let fall = exp(-3.0 * along) * rest;
        // Red leans to the far end and blue to the near one. Each is divided by its own weights.
        let lean = lens.w * (1.0 - 2.0 * along);
        let weight = fall * vec3f(1.0 - lean, 1.0, 1.0 + lean);
        sum += c * weight;
        total += weight;
        most = max(most, c * rest);
      }
      // An average alone would lose a small bright thing in a long streak. It is added where it is brighter than the
      // thing itself, mostly over the dark, so that the thing is not washed out.
      let trail = mix(sum / total, most, 0.35) * smoothstep(0.0, 0.2, smear);
      let dark = 1.0 / (1.0 + 12.0 * max(seen.r, max(seen.g, seen.b)));
      seen += max(trail - seen, vec3f(0.0)) * (0.2 + 0.8 * dark);
    }
    seen *= view.z;
  }
  var added = vec3f(0.45, 0.6, 1.0) * (swell * 0.035 / (1.0 + 3.0 * r * r));
  // Only over the dark: blue light over a bright picture turns it milky.
  added /= 1.0 + 8.0 * max(seen.r, max(seen.g, seen.b));
  if (tube.x > 0.0) {
    // Nudged, as there is no angle at the very middle.
    let turn = atan2(a.y, a.x + 0.000001) / 6.2831853 + 0.5;
    var streaks = vec3f(0.0);
    // Stars on four tubes about the way flown, one within the next, so that they are met at every distance from the
    // middle. A narrow tube passes close: few stars, fast, bright and wide. A wide one is far off: many, faint and thin.
    // Per tube: radius, cells round (whole, so that there is no seam), spacing along it, length of a streak as a share,
    // brightness, widening outward, and share of cells with a star.
    let radii = vec4f(0.35, 0.8, 1.6, 3.0);
    let counts = vec4i(60, 110, 160, 220);
    let periods = vec4f(1.6, 1.5, 1.4, 1.5);
    let lengths = vec4f(1.0, 1.0, 0.95, 0.9);
    let glows = vec4f(1.3, 1.0, 0.75, 0.55);
    let widens = vec4f(2.1, 1.6, 1.1, 0.7);
    let fills = vec4f(0.7, 0.75, 0.8, 0.8);
    for (var layer = 0; layer < 4; layer++) {
      let radius = radii[layer];
      let count = counts[layer];
      let period = periods[layer];
      let at = turn * f32(count);
      let cell = i32(floor(at)) % count;
      let h = fract(sin(f32(cell + 311 * layer + 1) * vec4f(12.9898, 78.233, 37.719, 4.581)) * 43758.5453);
      let along = fract((radius / r + tube.w) / period + h.x);
      // The head leads outward, and the tail fades towards the middle. The head is soft over a pixel or more.
      let long = (0.08 + 0.62 * tube.z) * lengths[layer];
      let head = max(0.04 * long, 3.0 * radius / (size.y * r * r * period));
      let tail = clamp(1.0 - along / long, 0.0, 1.0);
      let body = smoothstep(0.0, head, along) * tail * tail;
      // Across in pixels: about one wide near the middle, wider further out, and in step with the picture's size.
      let off = abs(fract(at) - 0.3 - 0.4 * h.y) * 6.2831853 * r * size.y * 0.5 / f32(count);
      let width = max(0.9, (0.9 + widens[layer] * min(r, 2.0)) * size.y / 1080.0);
      let thin = 1.0 - smoothstep(0.0, width, off);
      let tint = select(mix(vec3f(0.5, 0.7, 1.0), vec3f(0.9, 0.95, 1.0), h.y), vec3f(1.0, 0.72, 0.45), h.z < 0.1);
      // Many faint and a few bright.
      let bright = (0.15 + 9.0 * h.w * h.w * h.w * h.w) * glows[layer];
      // The middle is left dark, further out for the far tubes, whose stars would crowd into grain there.
      let clear = smoothstep(0.06, 0.3 + 0.25 * radius, r);
      streaks += tint * (body * thin * bright * clear * step(h.z, fills[layer]));
    }
    let parted = smoothstep(tube.y * 0.7, tube.y * 1.7 + 0.001, r);
    added += streaks * (tube.x * parted);
  }
  return vec4f(seen + added / max(exposure, 0.001), 1.0);
}`, [warpSeen as never]); // the types do not know that a function can be included
