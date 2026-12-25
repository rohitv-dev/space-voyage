import { wgsl, wgslFn } from 'three/tsl';
import { PORTRAITS } from '../../world/catalogue/portraits';
import { CHANCE, RING_GALAXY } from '../../world/blueprints';
import { looksOf, shapeVectors } from '../../world/galaxyShape';
import { WORLD_SEED } from '../../world/seed';
import { RING_CODE, RING_IDS, RING_STEPS, ringShape } from '../../world/imaginedRings';
import { spiralArms } from '../galaxy/spiral.wgsl';
import { sprite } from './streak.wgsl';
import { VOID_SKY } from './voidSky';
import { float } from '../wgslNumber';

/** What placing and shading a galaxy must agree on. Sizes are in pixels. */
const shared = wgsl(/* wgsl */ `
// Width of the soft point that stands for a galaxy too small to show a shape.
const POINT: f32 = 0.75;

// How far the sprite of a galaxy reaches from its middle. radius: of the galaxy itself.
fn galaxyReach(radius: f32) -> f32 { return 2.4 + 1.25 * radius; }

// 0 while a galaxy is only a point, 1 once its shape shows.
fn galaxyShows(radius: f32) -> f32 { return smoothstep(1.5, 5.0, radius); }
`);

/** A share of all 32-bit numbers, as the first of them that is past it. */
const past = (share: number) => `${Math.ceil(share * 2 ** 32)}u`;

// Which imagined galaxies are ring galaxies: ringCodeOf in world/imaginedRings.ts, with mixSeed and seededRandom of
// world/random.ts, in whole numbers, so that both agree on every one. Copied as ringSlot in tests/volumeModel.ts.
const rolls = wgsl(/* wgsl */ `
fn ringMix(h: u32, part: u32) -> u32 {
  var m = (h ^ part) * 0x85ebca6bu;
  m = (m ^ (m >> 13u)) * 0xc2b2ae35u;
  return m ^ (m >> 16u);
}

fn ringDraw(state: u32) -> u32 {
  var t = (state ^ (state >> 15u)) * (state | 1u);
  t = (t + (t ^ (t >> 7u)) * (t | 61u)) ^ t;
  return t ^ (t >> 14u);
}

// The own number of an imagined galaxy as the pictures take it: a ring galaxy's is its code over 256.
fn ringOwn(own: f32) -> f32 {
  let seed = ringMix(ringMix(ringMix(0x9e3779b9u, ${WORLD_SEED >>> 0}u), ${RING_GALAXY.salt}u), bitcast<u32>(own));
  let step = 0x6d2b79f5u;
  var state = seed + step;
  let tier = ringDraw(state);
  if (tier >= ${past(CHANCE.striking + CHANCE.unusual)}) { return own; }
  state += step;
  let which = ringDraw(state);
  state += step;
  let variant = select(0u, 2u, tier < ${past(CHANCE.striking)}) + (which >> 31u);
  let look = ringDraw(state) >> ${32 - Math.log2(RING_STEPS)}u;
  return (f32(${RING_CODE}u + variant * ${RING_STEPS}u + look) + 0.5) / 256.0;
}
`);

/**
 * Places one galaxy, imagined or real. one.w: brightness. two: radius, height and turn of its axis, its own number.
 * clearness: how much of their light gets through to the camera. perSecond: frames per second, as moved is per frame.
 * voidDepth: how far the sky has gone dark, 0..1. voidRadius: of the void, in megaparsecs. voidWay: from the camera to
 * its middle. veil: the share of its light that a picture with a shape keeps (GALAXY_SKY in world/brightness.ts).
 * rings: 1 for imagined galaxies, of which a few are ring galaxies, 0 for real ones, which never are.
 * Leaves for the shade function, in spriteExtra: x, the share of the length that is streak, in thousandths, plus the own
 * number as a fraction; y, the radius in pixels, negative if the axis points away; zw, the axis as seen on screen.
 * And in spriteLight: x, brightness of the small picture; y, the angle from the disc's own zero to its long side on
 * screen; z, strength of the picture of a volume, which takes over from the small one as the galaxy grows.
 */
// The dimming behind a void is copied as kept in tests/void.test.ts: change both together.
export const placeGalaxy = wgslFn(/* wgsl */ `
fn placeCellGalaxy(
  way: vec3f, moved: vec3f, one: vec4f, two: vec4f, size: f32, shows: f32, fadeFrom: f32, density: f32,
  right: vec3f, up: vec3f, forward: vec3f, scale: vec2f, screen: vec2f, clearness: f32, perSecond: f32,
  voidDepth: f32, voidRadius: f32, voidWay: vec3f, veil: f32, rings: f32,
) -> vec4f {
  let nothing = vec4f(0.0);
  let d = length(way);
  var presence = shows * (1.0 - smoothstep(fadeFrom, 2.0, d / size));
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
  var own = two.w;
  if (rings > 0.5) { own = ringOwn(two.w); }
  // Arms are fixed to the disc. Find which way its long side on screen points within the disc.
  let side = across * way2.y - above * way2.x;
  var zero = vec3f(-sin(turn), 0.0, cos(turn));
  // A portrait's arms and a ring galaxy's rings are placed against its volume's own axes, as sidesOf in world/directions.ts.
  if (own >= 1.0) { zero = normalize(cross(axis, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(axis.y) < 0.9))); }
  let start = atan2(dot(side, cross(axis, zero)), dot(side, zero));

  // From the screen's directions to the sprite's own, which follow the streak.
  let c = cos(s.angle); let n = sin(s.angle);
  spriteLight = vec4f(light, start, volume, s.angle);
  spriteExtra = vec4f(
    floor(999.0 * long / (long + reach)) + (floor(clamp(own, 0.0, 1.999) * 256.0) + 0.5) / 512.0, // portraits are above 1, ring galaxies above 1.5
    select(radius, -radius, dot(axis, sight) > 0.0),
    lean.x * c + lean.y * n, lean.y * c - lean.x * n,
  );
  return vec4f(s.middle, long + reach, reach);
}`, [sprite, shared, rolls]);

const vector = (values: readonly number[]) => `vec${values.length}f(${values.map(float).join(', ')})`;

/** The numbers of the portraits' small pictures, from world/catalogue/portraits.ts. */
// galaxyPortrait is copied as portraitSprite in tests/volumeModel.ts: change both together.
const table = wgsl(/* wgsl */ `
struct Portrait { middle: vec2f, body: vec2f, disc: vec2f, thin: f32, gain: f32, inner: vec3f, outer: vec3f, ring: vec3f, arms: vec4f, size: f32, more: vec2f, cloud: vec4f }

fn portraitOf(own: f32) -> Portrait {
  var all = array<Portrait, ${PORTRAITS.length}>(
    ${PORTRAITS.map(({ small: s, shape }) => `Portrait(${[
    vector(s.middle), vector(s.body), vector(s.disc), float(s.thin), float(s.gain), vector(s.inner), vector(s.outer), vector(s.ring),
    // Bold arms: how many, 1 / tan(pitch), their turn, and how clear.
    vector([shape.arms, 1 / Math.tan(shape.pitch), shape.turn, looksOf(shape).beaded]),
    float(looksOf(shape).size),
    // Two arms that lead, how dark the lanes are, and the one great cloud.
    vector([looksOf(shape).leading, Math.min(1, looksOf(shape).dust)]),
    vector([...(shape.cloud?.at ?? [0, 0]), shape.cloud?.size ?? 0, shape.cloud?.light ?? 0]),
  ].join(', ')})`).join(',\n    ')},
  );
  return all[u32((own - 1.0) * 256.0)];
}

// The picture of a portrait's volume, as galaxyVolume has it for the others: a sharp middle, a round glow and a flat disc,
// and its dust ring, dark on the near half in front of them and faint on the far half. radius: in pixels.
// start: as for galaxyArms, but from the volume's x.
fn galaxyPortrait(x: f32, y: f32, face: f32, toward: f32, start: f32, own: f32, pixels: f32) -> vec3f {
  let one = portraitOf(own);
  let along = x / one.size; let high = y / one.size; let radius = pixels * one.size;
  let ratio = sqrt(one.thin * one.thin + (1.0 - one.thin * one.thin) * face * face);
  let r = length(vec2f(along, high / ratio));
  // Nothing is sharper than a pixel.
  let soft = 0.6 / radius;
  let width = max(one.middle.y, 1.0 / radius);
  let core = one.middle.x * (one.middle.y * one.middle.y) / (width * width) * exp(-sqrt(r * r + soft * soft) / width);
  let broad = one.body.x * exp(-sqrt(r * r + soft * soft) / one.body.y);
  // The disc and ring lie flat. Their thickness keeps them from vanishing edge-on.
  let lean = sqrt(face * face + 0.0016 + soft * soft);
  let flat = vec2f(along, high / lean);
  let out = length(flat);
  let disc = one.disc.x * exp(-pow(out / one.disc.y, 4.0)) * min(inverseSqrt(lean), 2.5);
  // How far apart on screen two radii of the ring are here, to keep its edges a pixel wide.
  let steep = length(vec2f(along, high / (lean * lean))) / max(out, 1e-4);
  let wide = max(one.ring.y, steep / radius);
  let off = (out - one.ring.x) / wide;
  let near = smoothstep(-0.3, 0.3, -toward * high / (lean * one.ring.x));
  let dust = one.ring.z * min(1.2 * sqrt(one.ring.y / wide), 1.0) * exp(-off * off) * mix(mix(1.0, 0.2, 1.0 - face), 1.0, near);
  var tint = mix(one.inner, one.outer, smoothstep(0.0, 0.5, r));
  // Bold arms where the volume has them: bright, with a brown lane along the inner edge.
  var arm = 1.0;
  var lane = 0.0;
  var glow = 0.0;
  if (one.arms.w > 0.0) {
    let up = high * toward / lean;
    let c = cos(start); let s = sin(start);
    let spot = vec2f(along * c - up * s, along * s + up * c); // along the volume's x, and against its z
    let far = length(spot);
    let angle = select(0.0, atan2(-spot.y, spot.x), far > 1e-4);
    let phase = sign(one.arms.y) * one.arms.x * (angle - one.arms.z - log(max(far, 0.02) * 10.0) * one.arms.y);
    // Arms closer than a few pixels melt into an even glow.
    let clear = one.arms.w * smoothstep(0.04, 0.2, far) * smoothstep(3.5, 10.0, 6.28 * far * radius * lean / (one.arms.x * abs(one.arms.y)));
    let wave = pow(0.5 + 0.5 * cos(phase - 0.2), 3.0);
    arm = 1.0 + 0.7 * clear * (wave / 0.3125 - 1.0);
    arm += 4.0 * one.more.x * clear * (pow(max(cos(0.5 * phase), 0.0), 6.0) - 0.156) * (1.0 - smoothstep(0.3, 0.65, far));
    lane = 0.45 * one.more.y * clear * pow(0.5 + 0.5 * cos(phase - 1.2), 16.0);
    tint = mix(tint, vec3f(0.68, 0.8, 1.0), 0.6 * clear * wave);
    // A hint of the beads of pink clouds, in clumps along each arm.
    let bead = clear * smoothstep(12.0, 32.0, radius) * pow(0.5 + 0.5 * cos(phase - 0.2), 6.0) * pow(0.5 + 0.5 * cos(log(max(far, 0.02)) * 23.0), 3.0);
    arm += 1.4 * bead;
    // A ragged galaxy's arms are soft: it is mostly one cloud of light.
    if (one.more.x > 0.0) { arm = 1.0 + 0.5 * (arm - 1.0); }
    tint = mix(tint, vec3f(1.0, 0.45, 0.66), min(1.1 * bead, 1.0) * select(1.0, 0.2, one.more.x > 0.0));
    if (one.cloud.w > 0.0) {
      let wide = max(one.cloud.z, 0.8 / radius);
      let off = (spot - vec2f(one.cloud.x, -one.cloud.y)) / wide;
      glow = 0.05 * one.cloud.w * (one.cloud.z * one.cloud.z) / (wide * wide) * exp(-dot(off, off));
    }
  }
  let light = ((core + broad * arm) * pow(ratio, -one.gain) + disc * arm) * (1.0 - smoothstep(0.7, 1.15, length(vec2f(along, high))));
  return tint * (1.0 - dust * vec3f(0.75, 0.9, 1.0)) * (1.0 - lane * vec3f(0.6, 0.85, 1.0)) * (light / dot(tint, vec3f(0.2126, 0.7152, 0.0722))) + glow * vec3f(1.0, 0.15, 0.22);
}
`);

const RING_LOOKS = RING_IDS.length * RING_STEPS;
/** What a ring galaxy's picture takes from the shape of its volume. */
const ringRow = (look: number) => {
  const v = shapeVectors(ringShape(RING_CODE + look));
  return `Ring(${[
    v.hoopA, v.tintA, v.placeA, v.hoopB, v.tintB, v.placeB, v.spokes, v.spokeWay, v.warmth,
    [v.build[2], v.glow[0], v.glow[1], v.glow[2]], [v.build[0], v.more[2], v.more[3], 0],
  ].map(vector).join(', ')})`;
};

// galaxyRing is copied as ringSprite in tests/volumeModel.ts: change both together.
const rings = wgsl(/* wgsl */ `
struct Ring { bandA: vec4f, tintA: vec4f, placeA: vec4f, bandB: vec4f, tintB: vec4f, placeB: vec4f, spokes: vec4f, way: vec4f, warmth: vec4f, ball: vec4f, flatDisc: vec4f }

// One hoop seen face on: its haze and its knots, as hoopLight in galaxy.wgsl.ts gives them on average. Its sides are
// never sharper than a pixel.
fn ringHoop(p: vec2f, band: vec4f, tint: vec4f, place: vec4f, pixel: f32) -> vec3f {
  if (band.w + tint.w <= 0.0) { return vec3f(0.0); }
  let at = p - place.xy;
  let r = length(at);
  let inner = max(band.y, pixel);
  let outer = max(band.z, pixel);
  let within = smoothstep(band.x - inner, band.x, r) * (1.0 - smoothstep(band.x, band.x + outer, r)) * (band.y + band.z) / (inner + outer);
  return (tint.rgb * band.w + vec3f(0.62, 0.8, 1.0) * (tint.w * 0.8)) * within * (1.0 + dot(at, place.zw) / max(r, 1e-4));
}

// The light along a line past an exponential ball of this scale, as far from it as r: nearly 2 r K1(r / scale).
fn ringBall(r: f32, scale: f32, pixel: f32) -> f32 {
  let wide = max(scale, pixel);
  let x = r / wide;
  return 2.0 * scale * (scale * scale) / (wide * wide) * sqrt(1.0 + 1.5708 * x) * exp(-x);
}

// The picture of a ring galaxy's volume. start: as for galaxyArms, but from the volume's x. radius: in pixels.
fn galaxyRing(along: f32, high: f32, face: f32, toward: f32, start: f32, own: f32, radius: f32) -> vec3f {
  var all = array<Ring, ${RING_LOOKS}>(
    ${Array.from({ length: RING_LOOKS }, (_, look) => ringRow(look)).join(',\n    ')},
  );
  let one = all[u32(own * 256.0) - ${RING_CODE}u];
  let pixel = 0.6 / radius;
  let lean = sqrt(face * face + 0.0016 + pixel * pixel);
  let up = high * toward / lean;
  let c = cos(start); let s = sin(start);
  let p = vec2f(along * c - up * s, -(along * s + up * c)); // along the volume's x and z
  let r = length(p);
  var flatLight = ringHoop(p, one.bandA, one.tintA, one.placeA, pixel) + ringHoop(p, one.bandB, one.tintB, one.placeB, pixel);
  if (one.spokes.y > 0.0) {
    let angle = select(0.0, atan2(p.y, p.x), r > 1e-4) + one.spokes.w * log(max(r, 0.05));
    // Spokes closer than a few pixels melt into an even glow.
    let clear = smoothstep(3.5, 10.0, 6.28 * r * radius * lean / one.spokes.x);
    let main = mix(0.2256, pow(0.5 + 0.5 * cos(one.spokes.x * angle), 6.0), clear);
    let span = smoothstep(one.spokes.z * 0.8, one.spokes.z * 1.3, r) * (1.0 - smoothstep(one.bandA.x - one.bandA.y, one.bandA.x, length(p - one.placeA.xy)));
    flatLight += vec3f(0.55, 0.58, 0.68) * (one.spokes.y * (main + 0.12) * span * (1.0 + dot(p, one.way.xy) / max(r, 1e-4)));
  }
  let aged = mix(vec3f(1.0, 0.56, 0.32), vec3f(0.8, 0.74, 0.78), smoothstep(0.15, 0.6, r));
  flatLight += aged * (0.7 * exp(-r / one.flatDisc.x) * (1.0 - smoothstep(one.flatDisc.y, one.flatDisc.z, r)));
  // The bulge and halo are round, a little flattened.
  let q = 1.0 / one.ball.w;
  let ratio = sqrt(q * q + (1.0 - q * q) * face * face);
  let out = length(vec2f(along, high / ratio));
  let round = (ringBall(out, one.ball.x, 1.0 / radius) + one.ball.z * ringBall(out, one.ball.y, 1.0 / radius)) * 1.5 * q / (one.ball.x * ratio);
  let warm = select(vec3f(1.0), one.warmth.rgb, one.warmth.w > 0.0);
  return 0.36 * (flatLight / lean + vec3f(1.0, 0.692, 0.464) * warm * round);
}
`);

// galaxyTint below is followed by tintSuits in world/catalogue/galaxies.ts: change both together.
const parts = wgsl(/* wgsl */ `
// The colour of a whole galaxy: mostly cream and white, some orange, a few pale blue. Real ones have their own number
// chosen to suit their type: tintSuits in world/catalogue/galaxies.ts follows this.
fn galaxyTint(own: f32) -> vec3f {
  if (own >= 1.5) { return vec3f(0.72, 0.82, 1.0); } // ring galaxies: mostly young stars
  if (own >= 1.0) { return portraitOf(own).inner; }
  let pick = galaxyHash(vec2f(3.0, 7.0), own);
  let pale = mix(vec3f(1.0, 0.72, 0.46), vec3f(1.0, 0.90, 0.76), fract(pick * 7.0));
  if (own >= 0.85) { return mix(pale, vec3f(0.46, 0.68, 1.0), 0.8); }
  if (pick < 0.22) { return vec3f(1.0, 0.45, 0.18); }
  if (pick > 0.86 && own < 0.6) { return vec3f(0.48, 0.68, 1.0); }
  return pale;
}

// The disc of a spiral.
fn galaxyDisc(p: vec2f, start: f32, own: f32, fine: f32) -> vec3f {
  let r = length(p);
  let arms = galaxyArms(p, start, own, fine);
  let arm = arms.arm;
  let sharp = arms.sharp;
  let knots = galaxyNoise(mix(arms.spot, arms.flat, 0.5) * 11.0 + 60.0, own);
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
  // A spiral's, then the others'.
  var middle = vec2f(0.48, 0.049);
  var body = vec2f(0.082, 0.576);
  var thin = 0.007;
  var gain = 0.715;
  var inner = vec3f(1.0, 0.65, 0.4);
  var outer = vec3f(0.92, 1.0, 1.0);
  if (own >= 0.85) {
    middle = vec2f(1.05, 0.012);
    body = vec2f(0.084, 0.599);
    thin = 0.143;
    gain = 0.58;
    inner = vec3f(1.0, 0.65, 0.53);
    outer = vec3f(0.70, 0.77, 1.0);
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
  var blue = 0.0;
  if (own < 0.6) {
    let arms = galaxyArms(vec2f(along, high * toward / ratio), start, own, fine * ratio);
    let out = smoothstep(0.04, 0.26, r);
    broad *= mix(1.0, 0.3 + 0.7 * arms.arm / 0.375, out);
    blue = 0.72 * out * min(arms.arm, 1.0);
  }
  let tint = mix(mix(inner, outer, smoothstep(0.0, 0.5, r)), vec3f(0.62, 0.78, 1.0), blue);
  let light = (core + broad) * pow(ratio, -gain) * (1.0 - smoothstep(0.7, 1.15, length(vec2f(along, high))));
  return tint * (light / dot(tint, vec3f(0.2126, 0.7152, 0.0722)));
}
`, [spiralArms]);

/** A soft point, a streak or a small galaxy. See placeGalaxy for what light and extra hold. */
export const shadeGalaxy = wgslFn(/* wgsl */ `
fn shadeCellGalaxy(corner: vec2f, light: vec3f, extra: vec4f) -> vec3f {
  let share = floor(extra.x) / 999.0;
  let own = (floor(fract(extra.x) * 512.0) + 0.5) / 256.0;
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
  if (own >= 1.5) {
    shape = galaxyRing(along, high, face, select(1.0, -1.0, extra.y < 0.0), light.y, own, radius);
  } else if (own >= 1.0) {
    shape = galaxyPortrait(along, high, face, select(1.0, -1.0, extra.y < 0.0), light.y, own, radius);
  } else if (own < 0.6) {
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
  let toward = select(1.0, -1.0, extra.y < 0.0);
  var volume: vec3f;
  if (own >= 1.0) { volume = shape; } else { volume = galaxyVolume(along, high, face, toward, light.y, own, radius, fine); }
  return small + volume * light.z * (1.0 - smoothstep(0.8, 1.0, out2));
}`, [shared, table, rings, parts]);
