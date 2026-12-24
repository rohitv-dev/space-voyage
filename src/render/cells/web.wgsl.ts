import { wgsl, wgslFn } from 'three/tsl';
import { sprite } from './streak.wgsl';
import { VOID_SKY } from './voidSky';

/** What placing and shading a galaxy must agree on. Sizes are in pixels. */
const shared = wgsl(/* wgsl */ `
// Width of the soft point that stands for a galaxy too small to show a shape.
const POINT: f32 = 0.75;

// How far the sprite of a galaxy reaches from its middle. radius: of the galaxy itself.
fn galaxyReach(radius: f32) -> f32 { return 2.4 + 1.25 * radius; }

// 0 while a galaxy is only a point, 1 once its shape shows.
fn galaxyShows(radius: f32) -> f32 { return smoothstep(1.5, 5.0, radius); }
`);

/**
 * Places one galaxy, imagined or real. one.w: brightness. two: radius, height and turn of its axis, its own number.
 * clearness: how much of their light gets through to the camera. perSecond: frames per second, as moved is per frame.
 * voidDepth: how far the sky has gone dark, 0..1. voidRadius: of the void, in megaparsecs. voidWay: from the camera to
 * its middle. veil: the share of its light that a picture with a shape keeps (GALAXY_SKY in world/brightness.ts).
 * Leaves for the shade function, in spriteExtra: x, the share of the length that is streak, in thousandths, plus the own
 * number as a fraction; y, the radius in pixels, negative if the axis points away; zw, the axis as seen on screen.
 * And in spriteLight: x, brightness of the small picture; y, the angle from the disc's own zero to its long side on
 * screen; z, strength of the picture of a volume, which takes over from the small one as the galaxy grows.
 */
export const placeGalaxy = wgslFn(/* wgsl */ `
fn placeCellGalaxy(
  way: vec3f, moved: vec3f, one: vec4f, two: vec4f, size: f32, shows: f32, density: f32,
  right: vec3f, up: vec3f, forward: vec3f, scale: vec2f, screen: vec2f, clearness: f32, perSecond: f32,
  voidDepth: f32, voidRadius: f32, voidWay: vec3f, veil: f32,
) -> vec4f {
  let nothing = vec4f(0.0);
  let d = length(way);
  var presence = shows * (1.0 - smoothstep(1.5, 2.0, d / size));
  let ahead = dot(way, forward);
  if (presence <= 0.0 || ahead <= 0.02 * d) { return nothing; }

  // As a point: light compressed as for stars, all of it kept however small the galaxy looks.
  let bright = 0.34 * clearness * pow(one.w / (d * d), 0.70);
  // The brightest look a few pixels wide from afar, so that the sky is more than dots. Close by, only the true size counts.
  let halo = 17.0 * sqrt(density) * smoothstep(0.10, 1.9, bright);
  let solid = two.x / max(ahead, 0.3 * d) * 0.5 * screen.y / scale.y;
  // From here the picture turns into that of the volume it will hand over to (VOLUME_FROM), which has no halo.
  // Not for what rushes past, which is never visited: its volume's picture would flash by for a frame or two.
  let pace = length(moved) * perSecond / d; // share of its distance covered in a second; visits stop at 2
  let near = smoothstep(8.0, 40.0, solid) * (1.0 - smoothstep(2.1, 4.2, pace));
  let radius = length(vec2f(solid, halo * (1.0 - near)));
  // So close that it would fill the view, a flat sprite cannot stand for a galaxy any more.
  presence *= 1.0 - smoothstep(0.35, 0.7, radius / screen.y);
  if (presence <= 0.0) { return nothing; }

  let s = streakOf(way, moved, Lookout(right, up, forward, scale, screen), 0.35 * screen.y);
  // A disc larger than its streak stays sharp.
  let long = s.long * smoothstep(0.6, 1.5, s.long / max(radius, 1e-3));
  let reach = galaxyReach(radius);
  if (any(abs(s.middle) > vec2f(1.0) + 2.0 * (long + reach) / screen)) { return nothing; }

  let point = min(bright, 5.0) * density * 0.5 / (POINT * POINT);
  // With a shape: how bright its surface is. That does not change with distance, and dwarfs are dim.
  let surface = clamp(pow(one.w / (two.x * two.x) / 1.2e7, 0.4), 0.25, 1.4);
  let width = max(POINT, 0.3 * radius);
  // Its light spreads along the streak, so speed never brightens the picture. As for stars, much is given back.
  let spread = pow(width / sqrt(width * width + 0.6 * long * long), 0.45);
  // Inside a known void only a faint trace of its walls is left (voidSky.ts). Sizes stay as they are. What really lies
  // inside the void is not dimmed.
  let wall = ${VOID_SKY.trace.toFixed(4)} * (1.0 - smoothstep(${VOID_SKY.behind[0].toFixed(4)} * voidRadius, ${VOID_SKY.behind[1].toFixed(4)} * voidRadius, d));
  let within = 1.0 - smoothstep(${VOID_SKY.within[0].toFixed(4)} * voidRadius, ${VOID_SKY.within[1].toFixed(4)} * voidRadius, length(way - voidWay));
  let hush = mix(mix(1.0, wall, voidDepth), 1.0, within);
  let light = mix(point, surface * veil, galaxyShows(radius)) * presence * spread * (1.0 - near) * hush;
  let volume = presence * spread * near * hush * veil;
  if (light + volume < 0.0015) { return nothing; }

  // The axis as seen from here: across, up, and towards the camera. Same axis as galaxyAxis in world/imagined.ts.
  let level = sqrt(max(1.0 - two.y * two.y, 0.0));
  let turn = two.z * 6.2831853;
  let axis = vec3f(level * cos(turn), two.y, level * sin(turn));
  let sight = way / d;
  let across = normalize(right - sight * dot(right, sight));
  let above = normalize(up - sight * dot(up, sight) - across * dot(up, across));
  var lean = vec2f(dot(axis, across), dot(axis, above));
  // Seen face-on, the axis has no direction on screen. Any will do, if the shade function gets the same one.
  let tilt = length(lean);
  let way2 = select(vec2f(0.0, 1.0), lean / max(tilt, 1e-6), tilt > 1e-3);
  lean = way2 * clamp(tilt, 1e-3, 1.0);
  // Arms are fixed to the disc. Find which way its long side on screen points within the disc.
  let side = across * way2.y - above * way2.x;
  let zero = vec3f(-sin(turn), 0.0, cos(turn));
  let start = atan2(dot(side, cross(axis, zero)), dot(side, zero));

  // From the screen's directions to the sprite's own, which follow the streak.
  let c = cos(s.angle); let n = sin(s.angle);
  spriteLight = vec4f(light, start, volume, s.angle);
  spriteExtra = vec4f(
    floor(999.0 * long / (long + reach)) + (floor(clamp(two.w, 0.0, 0.999) * 256.0) + 0.5) / 256.0,
    select(radius, -radius, dot(axis, sight) > 0.0),
    lean.x * c + lean.y * n, lean.y * c - lean.x * n,
  );
  return vec4f(s.middle, long + reach, reach);
}`, [sprite, shared]);

const parts = wgsl(/* wgsl */ `
// A random number in 0..1 for each whole step of a flat grid. The same as galaxyHash in world/imagined.ts.
fn galaxyHash(p: vec2f, seed: f32) -> f32 {
  let q = vec2u(vec2i(floor(p)));
  var h = (q.x * 0x8da6b343u) ^ (q.y * 0xd8163841u) ^ (u32(seed * 256.0) * 0xcb1ab31fu);
  h = (h ^ (h >> 15u)) * 0x85ebca6bu;
  h = (h ^ (h >> 13u)) * 0xc2b2ae35u;
  return f32((h ^ (h >> 16u)) & 65535u) / 65535.0;
}

// The same, joined up smoothly.
fn galaxyNoise(p: vec2f, seed: f32) -> f32 {
  let f = fract(p);
  let t = f * f * (3.0 - 2.0 * f);
  let low = mix(galaxyHash(p, seed), galaxyHash(p + vec2f(1.0, 0.0), seed), t.x);
  let high = mix(galaxyHash(p + vec2f(0.0, 1.0), seed), galaxyHash(p + vec2f(1.0, 1.0), seed), t.x);
  return mix(low, high, t.y);
}

// The colour of a whole galaxy: mostly cream and white, some orange, a few pale blue. Real ones have their own number
// chosen to suit their type: tintSuits in world/catalogue/galaxies.ts follows this.
fn galaxyTint(own: f32) -> vec3f {
  let pick = galaxyHash(vec2f(3.0, 7.0), own);
  let pale = mix(vec3f(1.0, 0.72, 0.46), vec3f(1.0, 0.90, 0.76), fract(pick * 7.0));
  if (own >= 0.85) { return mix(pale, vec3f(0.46, 0.68, 1.0), 0.8); }
  if (pick < 0.22) { return vec3f(1.0, 0.45, 0.18); }
  if (pick > 0.86 && own < 0.6) { return vec3f(0.48, 0.68, 1.0); }
  return pale;
}

// The arms of a spiral at a place in its plane, in radii. fine: pixels per radius, after tilting.
// Returns their strength, 0.375 on average, how sharp they are, and the place unwound.
fn galaxyArms(p: vec2f, start: f32, own: f32, fine: f32) -> vec4f {
  let r = length(p);
  let count = 2.0 + floor(galaxyHash(vec2f(1.0, 5.0), own) * 2.999);
  let open = 1.7 + 1.2 * galaxyHash(vec2f(2.0, 9.0), own); // 1 / tan(pitch)
  let wound = log(max(r, 0.03) * 10.0) * open;
  // Unwound, the arms are straight spokes, so noise taken here is drawn out along them.
  let c = cos(start - wound); let s = sin(start - wound);
  let flat = vec2f(p.x * c - p.y * s, p.x * s + p.y * c);
  let broad = galaxyNoise(flat * 3.5 + 40.0, own);
  let angle = select(0.0, atan2(flat.y, flat.x), r > 1e-4) + (broad - 0.5) * 1.9;
  let wave = 0.5 + 0.5 * cos(count * angle);
  // Pixels from one arm to the next. Arms closer than a few pixels melt into an even glow, so they cannot shimmer.
  let apart = 6.28 * r * fine / (count * open);
  let sharp = smoothstep(3.5, 10.0, apart);
  let arm = mix(0.375, wave * wave * (0.2 + 1.6 * galaxyNoise(mix(p, flat, 0.6) * 4.0 + 90.0, own)), sharp);
  return vec4f(arm, sharp, flat);
}

// The disc of a spiral.
fn galaxyDisc(p: vec2f, start: f32, own: f32, fine: f32) -> vec3f {
  let r = length(p);
  let arms = galaxyArms(p, start, own, fine);
  let arm = arms.x;
  let sharp = arms.y;
  let flat = arms.zw;
  let knots = galaxyNoise(mix(p, flat, 0.5) * 11.0 + 60.0, own);
  let knotty = mix(1.0, 0.55 + 1.5 * knots * knots, smoothstep(25.0, 60.0, fine) * sharp);
  let old = vec3f(1.0, 0.78, 0.58) * exp(-r / 0.17) * 0.16;
  let young = vec3f(0.62, 0.78, 1.0) * exp(-r / 0.30) * smoothstep(0.04, 0.26, r) * arm * knotty * 0.5;
  return (old + young) * (1.0 - smoothstep(0.55, 1.05, r));
}

// What the volume of each kind looks like from outside (galaxy/galaxy.wgsl.ts), fitted along lines of sight: a sharp
// middle and a broad body. tests/galaxy.test.ts holds the two together. along, high: on screen, in radii, high the way
// the axis leans. toward: -1 when the axis points away.
fn galaxyVolume(along: f32, high: f32, face: f32, toward: f32, start: f32, own: f32, radius: f32, fine: f32) -> vec3f {
  // Per kind: brightness and width of the middle, the same of the body, flatness seen edge-on, and how much brighter then.
  var middle = vec2f(0.570, 0.058);
  var body = vec2f(0.097, 0.576);
  var thin = 0.005;
  var gain = 0.715;
  var inner = vec3f(1.0, 0.66, 0.49);
  var outer = vec3f(0.70, 0.77, 1.0);
  if (own >= 0.85) {
    middle = vec2f(1.05, 0.012);
    body = vec2f(0.084, 0.599);
    thin = 0.143;
    gain = 0.58;
    inner = vec3f(1.0, 0.65, 0.53);
  } else if (own >= 0.6) {
    middle = vec2f(0.252, 0.260);
    body = vec2f(0.22, 0.453);
    thin = 0.590;
    gain = 0.647;
    inner = vec3f(1.0, 0.67, 0.48);
    outer = vec3f(1.0, 0.76, 0.64);
  }
  let ratio = sqrt(thin * thin + (1.0 - thin * thin) * face * face);
  let p = vec2f(along, high / ratio);
  let r = length(p);
  // Never sharper than a pixel: a narrower middle is widened and dimmed, keeping its light.
  let soft = 0.6 / radius;
  let width = max(middle.y, 1.0 / radius);
  let core = middle.x * (middle.y * middle.y) / (width * width) * exp(-sqrt(r * r + soft * soft) / width);
  var broad = body.x * exp(-r * r / (body.y * body.y));
  if (own < 0.6) {
    let arms = galaxyArms(vec2f(along, high * toward / ratio), start, own, fine * ratio);
    broad *= mix(1.0, arms.x / 0.375, 0.5 * smoothstep(0.04, 0.26, r));
  }
  let tint = mix(inner, outer, smoothstep(0.0, 0.5, r));
  let light = (core + broad) * pow(ratio, -gain) * (1.0 - smoothstep(0.7, 1.15, length(vec2f(along, high))));
  return tint * (light / dot(tint, vec3f(0.2126, 0.7152, 0.0722)));
}
`);

/** A soft point, a streak or a small galaxy. See placeGalaxy for what light and extra hold. */
export const shadeGalaxy = wgslFn(/* wgsl */ `
fn shadeCellGalaxy(corner: vec2f, light: vec3f, extra: vec4f) -> vec3f {
  let share = floor(extra.x) / 999.0;
  let own = (floor(fract(extra.x) * 256.0) + 0.5) / 256.0;
  let radius = abs(extra.y);
  // Along a streak, the middle of the galaxy is drawn out into a line.
  let past = sign(corner.x) * max(abs(corner.x) - share, 0.0) / max(1.0 - share, 1e-3);
  let spot = vec2f(past, corner.y);
  let out2 = dot(spot, spot);
  if (out2 >= 1.0) { return vec3f(0.0); }
  let edge = light.x * (1.0 - smoothstep(0.45, 1.0, out2));
  let pixels = spot * galaxyReach(radius);
  let point = exp(-dot(pixels, pixels) / (2.0 * POINT * POINT));
  let tint = galaxyTint(own);
  let shown = galaxyShows(radius);
  if (shown <= 0.0) { return tint * (point * edge); }

  let q = pixels / radius;
  let lean = extra.zw / max(length(extra.zw), 1e-6);
  let face = sqrt(max(1.0 - dot(extra.zw, extra.zw), 0.0)); // 1 face-on, 0 edge-on
  let along = q.x * lean.y - q.y * lean.x;
  let high = dot(q, lean);
  // Nothing in it is ever sharper than a pixel.
  let soft = 0.6 / radius;
  // A streak keeps no pattern: arms drawn out along it would turn into stripes.
  let fine = radius * (1.0 - smoothstep(0.0, 0.35, share));
  var shape: vec3f;
  if (own < 0.6) {
    let ratio = sqrt(0.0064 + 0.9936 * face * face + soft * soft);
    let toward = select(1.0, -1.0, extra.y < 0.0);
    let disc = galaxyDisc(vec2f(along, high * toward / ratio), light.y, own, fine * ratio);
    let ball = length(vec2f(along, high * 1.25));
    let core = exp(-(sqrt(ball * ball + soft * soft) - soft) / 0.045) + 0.10 * exp(-ball * ball / 0.018);
    // Seen from the side, a line of dust crosses in front of the bulge, on the near half of the disc.
    let line = (high + toward * face * 0.10) / 0.028;
    let dust = 0.75 * exp(-line * line) * (1.0 - smoothstep(0.12, 0.3, face)) * (1.0 - smoothstep(0.35, 0.8, abs(along))) * smoothstep(25.0, 60.0, radius);
    // A disc seen from the side is brighter, because more of it lies along the view.
    shape = (vec3f(1.0, 0.76, 0.52) * core + disc * inverseSqrt(ratio)) * (1.0 - dust * vec3f(0.8, 0.95, 1.0));
    shape = mix(shape, shape * tint, 0.4);
  } else if (own < 0.85) {
    // Rounder or flatter, each in its own way.
    let flatness = 0.55 + 0.45 * galaxyHash(vec2f(4.0, 2.0), own);
    let ratio = sqrt(flatness * flatness + (1.0 - flatness * flatness) * face * face);
    let r2 = along * along + high * high / (ratio * ratio);
    let core2 = 0.0025 + soft * soft;
    shape = tint * pow(core2 / (core2 + r2), 1.4) * (1.0 - out2) * (1.0 - out2);
  } else {
    let ratio = sqrt(0.16 + 0.84 * face * face);
    let p = vec2f(along, high / ratio);
    // Turned with the disc, so the patches stay where they are.
    let c = cos(light.y); let s = sin(light.y);
    let fixedSpot = vec2f(p.x * c - p.y * s, p.x * s + p.y * c);
    let patches = mix(0.5, 0.6 * galaxyNoise(fixedSpot * 3.1 + 30.0, own) + 0.4 * galaxyNoise(vec2f(fixedSpot.x + fixedSpot.y, fixedSpot.y - fixedSpot.x) * 4.3 + 50.0, own),
      smoothstep(6.0, 20.0, fine * ratio));
    let aside = (vec2f(galaxyHash(vec2f(5.0, 1.0), own), galaxyHash(vec2f(6.0, 1.0), own)) - 0.5) * 0.25;
    // One soft body, and a brighter patch off to one side.
    let body = exp(-dot(fixedSpot, fixedSpot) / 0.12);
    let heart = exp(-dot(fixedSpot - aside, fixedSpot - aside) / 0.02);
    shape = tint * (body * (0.03 + 0.4 * patches * patches) + 0.12 * heart);
  }
  let small = mix(tint * point, shape, shown) * edge;
  if (light.z <= 0.0) { return small; }
  let volume = galaxyVolume(along, high, face, select(1.0, -1.0, extra.y < 0.0), light.y, own, radius, fine);
  return small + volume * light.z * (1.0 - smoothstep(0.8, 1.0, out2));
}`, [shared, parts]);
