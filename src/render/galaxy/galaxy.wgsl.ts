import { wgsl, wgslFn } from 'three/tsl';
import { BEND_SPAN, BULGE_END, FINE_STARS, FLARE_FROM, HAZY_STARS, SLAB, STARS, TORN_YOUNG } from '../../world/galaxyShape';
import { volumeDepth } from '../volume.wgsl';
import { nucleusLight } from './nucleus.wgsl';
import { spiralArms } from './spiral.wgsl';
import { float } from '../wgslNumber';

const vec4f = (values: readonly number[]) => `vec4f(${values.map(float).join(', ')})`;

/**
 * The light and dust of a galaxy at a point. Lengths are in galaxy radii, y along the axis. The arms follow
 * world/galaxyShape.ts, so that the stars placed there agree with the glow drawn here. traceGalaxy takes the galaxy's
 * numbers packed, as shapeVectors gives them, and unpacks them into a Shape.
 */
// The arithmetic of this file is copied in tests/volumeModel.ts, under the same names: change both together.
export const galaxyMatter = wgsl(/* wgsl */ `
// dust: how fast it dims red, green and blue.
struct Matter { light: vec3f, dust: vec3f }

// A galaxy's numbers, as GalaxyShape in world/galaxyShape.ts has them.
struct Shape {
  // winding: 1 / tan(pitch).
  arms: f32, winding: f32, turn: f32, seed: f32,
  // disc: its length. narrowLanes: how dark the lanes are that are wound as tight as rings.
  disc: f32, thickness: f32, bulge: f32, narrowLanes: f32,
  armed: f32, order: f32, dust: f32, young: f32,
  ringRadius: f32, ringWidth: f32, ringDust: f32, ringYoung: f32,
  haloSize: f32, haloLight: f32, flatness: f32, pale: f32,
  // edge: where the disc fades from and to.
  core: f32, pink: f32, edge: vec2f,
  // Where the ring's dust fades in and out.
  ringFade: vec4f,
  // torn: how torn the ring is. fine: 0 or 1. wander, tall: how far its edges wander and how high its dust reaches.
  torn: f32, fine: f32, wander: f32, tall: f32,
  // How the ring's plane tips. rim: how much further out its young stars lie. lit: how much light its dust scatters.
  bendX: vec3f, rim: f32, bendZ: vec3f, lit: f32,
  haze: f32, beaded: f32, leading: f32, spiral: f32,
  // The one great cloud of gas: x, z, size, light.
  cloud: vec4f,
  // A wheel's two rings, each as radius, soft sides and light; colour and knots; middle and unevenness. All 0 if none.
  hoopA: vec4f, tintA: vec4f, placeA: vec4f, hoopB: vec4f, tintB: vec4f, placeB: vec4f,
  // Its spokes: count, light, start, bend; the way they are brighter. warmth: w is 1 where it tints the bulge.
  spokes: vec4f, spokeWay: vec4f, warmth: vec4f,
}

// The noise at a point, and where it was read: unwound, the arms are straight spokes.
struct Noise { broad: vec4f, mid: vec4f, fine: vec4f, finer: vec4f, unwound: vec2f, offset: vec3f }

// phase: whole turns at each arm, falling outwards. arm: its strength. lane: its dust. bough, angle: of a beaded one.
struct Limbs { phase: f32, arm: f32, lane: f32, bough: f32, angle: f32 }

// The smooth light of the disc. knots: clusters of new stars. speck, patchy, spread: what the ring and beads share.
struct DiscLight { old: vec3f, fresh: vec3f, faint: f32, spread: f32, patchy: f32, speck: f32, knots: f32 }

// thick: its dust. glint: bright threads in it. lit: how much light it scatters.
struct RingMatter { thick: f32, glint: f32, lit: f32, stars: vec3f }

const WARM = vec3f(1.0, 0.56, 0.32);
// Some of the knots are pink clouds of glowing gas.
const ROSE = vec3f(1.0, 0.35, 0.45);

fn swirl(p: vec2f, angle: f32) -> vec2f {
  let c = cos(angle); let s = sin(angle);
  return vec2f(p.x * c + p.y * s, p.y * c - p.x * s);
}

// The noise repeats along its own axes. Cutting through it at a slant hides that.
const SLANT = mat3x3f(0.36, 0.48, -0.80, -0.80, 0.60, 0.0, 0.48, 0.64, 0.60);

// Noise whose detail suits the distance it is seen from: finer as the camera nears, and never finer than a pixel.
fn fittingNoise(noise: texture_3d<f32>, s: sampler, p: vec3f, finest: f32) -> vec4f {
  let level = clamp(log2(finest), 0.0, 9.0);
  let whole = floor(level);
  let a = textureSampleLevel(noise, s, p * exp2(whole) + 0.37 * whole, 0.0);
  let t = level - whole;
  // From afar the level is whole, and the second pattern has no share: it is not read.
  var b = a;
  if (t > 0.0) { b = textureSampleLevel(noise, s, p * exp2(whole + 1.0) + 0.37 * (whole + 1.0), 0.0); }
  // Blending two patterns flattens both, so stretch the result again.
  return (mix(a, b, t) - 0.5) / sqrt(t * t + (1.0 - t) * (1.0 - t)) + 0.5;
}

// How much of the ring's dust and of its young stars there is at this radius. As ringAt in world/galaxyShape.ts.
fn ringAt(r: f32, shape: Shape) -> vec2f {
  let off = (r - shape.ringRadius) / shape.ringWidth;
  let stars = mix(select(${vec4f(STARS)}, ${vec4f(FINE_STARS)}, shape.fine > 0.0), ${vec4f(HAZY_STARS)}, shape.haze);
  return vec2f(
    smoothstep(shape.ringFade.x, shape.ringFade.y, off) * (1.0 - smoothstep(shape.ringFade.z, shape.ringFade.w, off)),
    smoothstep(stars.x, stars.y, off - shape.rim) * (1.0 - smoothstep(stars.z, stars.w, off - shape.rim)),
  );
}

fn bent(shape: Shape) -> bool { return any(shape.bendX != vec3f(0.0)) || any(shape.bendZ != vec3f(0.0)); }

// How the ring's plane tips at this radius: its height is the dot of this with (x, z). As ringLift.
fn ringTip(r: f32, shape: Shape) -> vec2f {
  let l = log(clamp(r / shape.ringRadius, ${float(BEND_SPAN[0])}, ${float(BEND_SPAN[1])}));
  return vec2f(shape.bendX.x + l * (shape.bendX.y + l * shape.bendX.z), shape.bendZ.x + l * (shape.bendZ.y + l * shape.bendZ.z));
}

// The bulge and halo.
fn bulgeAt(p: vec3f, r: f32, top: f32, shape: Shape) -> vec3f {
  let cream = vec3f(1.0, 0.78, 0.56);
  let end = length(vec2f(r / ${float(BULGE_END.radius)}, p.y / top));
  let round = length(vec2f(r, p.y * shape.flatness));
  let bulge = (exp(-round / shape.bulge) + shape.haloLight * exp(-round / shape.haloSize)) * (1.0 - smoothstep(${float(BULGE_END.from)}, ${float(BULGE_END.to)}, end));
  var light = mix(mix(WARM, cream, 0.6), vec3f(1.0, 0.89, 0.80), shape.pale) * bulge * 1.5 / shape.bulge * mix(vec3f(1.0), vec3f(1.08, 0.95, 0.76), shape.beaded);
  if (shape.warmth.w > 0.0) { light *= shape.warmth.rgb; }
  return light;
}

// apart: how far the camera is, to choose the detail.
fn noiseAt(noise: texture_3d<f32>, s: sampler, p: vec3f, apart: f32, wound: f32, shape: Shape) -> Noise {
  // Noise taken unwound is drawn out along the arms. Half unwound, it leans with them.
  let unwound = swirl(p.xz, shape.turn + wound);
  let lean = swirl(p.xz, shape.turn + 0.45 * wound);
  let offset = shape.seed * vec3f(0.731, 0.417, 0.289);
  let broad = textureSampleLevel(noise, s, vec3f(unwound.x, p.y * 2.0, unwound.y) * 0.9 + offset, 0.0);
  let mid = textureSampleLevel(noise, s, vec3f(lean.x, p.y * 2.0, lean.y) * 3.3 + offset.zxy + (broad.yzw - 0.5) * 0.25, 0.0);
  let q = SLANT * (vec3f(p.x, p.y * 1.3, p.z) + (mid.xyz - 0.5) * 0.03);
  let detail = 0.45 / max(apart, 1e-4);
  let fine = fittingNoise(noise, s, q * 4.0 + offset, detail);
  let turned = SLANT * q;
  let finer = fittingNoise(noise, s, turned * 15.0 + offset.yzx, detail);
  return Noise(broad, mid, fine, finer, unwound, offset);
}

fn armsAt(p: vec3f, r: f32, wound: f32, n: Noise, shape: Shape) -> Limbs {
  // Arms split and wander.
  // Whichever way they wind, dust stays on their inner side.
  let phase = sign(shape.winding) * shape.arms * (atan2(n.unwound.y, n.unwound.x) + ((n.broad.x - 0.5) * 2.2 + (n.mid.w - 0.5) * 0.7) * shape.order);
  // Without arms, both patterns are their averages.
  let arm = mix(0.35, pow(max(0.5 + 0.5 * cos(phase), 0.0), 1.6) * smoothstep(0.18, 0.55, n.broad.z + 0.25 * n.mid.y), shape.armed);
  // Dust gathers along the inner edge of each arm.
  let lane = mix(0.34, pow(max(0.5 + 0.5 * cos(phase + 1.0), 0.0), 2.5), shape.armed);
  var limbs = Limbs(phase, arm, lane, 0.0, 0.0);
  // A spiral that has a far picture keeps that picture's arms. turn takes the disc's x and z to the picture's plane.
  if (shape.spiral > 0.0) {
    let c = cos(shape.turn); let d = sin(shape.turn);
    let far = galaxyArms(vec2f(p.x * c + p.z * d, p.x * d - p.z * c), 0.0, shape.spiral, 90.0);
    limbs.arm = far.arm;
    limbs.lane = pow(max(0.5 + 0.5 * cos(far.phase - 1.0), 0.0), 2.5);
  }
  if (shape.beaded > 0.0) { beadArms(&limbs, r, wound, n, shape); }
  return limbs;
}

// A beaded galaxy's arms are bright in uneven pieces, and spurs, more openly wound, leave them outwards.
fn beadArms(limbs: ptr<function, Limbs>, r: f32, wound: f32, n: Noise, shape: Shape) {
  let angle = atan2(n.unwound.y, n.unwound.x);
  let piece = smoothstep(0.43, 0.59, 0.5 * n.broad.w + 0.3 * n.mid.x + 0.2 * n.fine.y);
  let bough = 7.0 * (angle + 0.55 * wound) + (n.broad.x - 0.5) * 9.0 + (n.mid.z - 0.5) * 3.0;
  let spur = pow(0.5 + 0.5 * cos(bough), 6.0) * smoothstep(0.44, 0.58, 0.6 * n.broad.y + 0.4 * n.mid.y) * smoothstep(0.12, 0.25, r);
  var arm = mix((*limbs).arm, (*limbs).arm * (0.04 + 1.55 * piece) + 0.9 * spur, shape.beaded);
  // Two smoother arms of the four lead out from the middle, hardly wandering, so that the far picture has them too.
  let main = sign(shape.winding) * 0.5 * shape.arms * (atan2(n.unwound.y, n.unwound.x) + (n.broad.x - 0.5) * 0.5);
  arm += 2.0 * shape.leading * pow(max(cos(main), 0.0), 6.0) * (0.4 + 1.2 * piece) * (1.0 - smoothstep(0.3, 0.65, r));
  (*limbs).arm = arm;
  (*limbs).bough = bough;
  (*limbs).angle = angle;
}

fn discLightAt(r: f32, height: f32, rim: f32, apart: f32, arm: f32, n: Noise, shape: Shape) -> DiscLight {
  let disc = exp(-r / shape.disc - height) * rim;
  let blue = vec3f(0.36, 0.56, 1.0);
  let young = smoothstep(0.08, 0.40, r + 0.10 * arm);
  let aged = mix(WARM, vec3f(0.80, 0.74, 0.78), smoothstep(0.15, 0.6, r));
  // In a hazy disc the gold ends near the middle, in pale grey, and blue-grey follows.
  let veiled = mix(mix(WARM, vec3f(0.84, 0.66, 0.52), smoothstep(0.2, 0.36, r)), vec3f(0.56, 0.68, 0.92), smoothstep(0.34, 0.62, r));
  var old = mix(mix(aged, vec3f(0.93, 0.88, 0.87), shape.pale), veiled, shape.haze) * disc * (0.5 + 0.4 * mix(0.5, n.mid.x, shape.armed));
  // Between the arms of a beaded galaxy it is grey-blue.
  old *= mix(vec3f(1.0), mix(vec3f(1.25, 1.17, 1.05), vec3f(1.25, 1.55, 1.95), smoothstep(0.2, 0.55, r)), shape.beaded * smoothstep(0.1, 0.3, r));
  old *= mix(1.0, 0.72 + 0.6 * min(arm, 1.0), shape.beaded * smoothstep(0.15, 0.3, r));
  // Dark between bold arms.
  if (shape.spiral > 0.0) { old *= 0.25 + 0.5 * min(arm, 1.2); }
  // A haze is dim against its core, and grainy.
  let faint = 1.0 - shape.haze * (0.55 - 0.5 * (n.fine.y - 0.5) - 0.9 * (n.finer.y - 0.5) * (1.0 - smoothstep(0.06, 0.25, apart)));
  let spread = exp(-r / (shape.disc * 2.6) - height * 1.5) * rim;
  let patchy = mix(smoothstep(0.25, 0.85, 0.55 * n.mid.y + 0.45 * n.fine.x), 0.5, shape.haze);
  var fresh = blue * spread * (arm + 0.10) * patchy * young * 1.15 * shape.young;
  // Theirs are blue-white, and gathered nearer the middle, as from afar.
  // Blue-white star cloud, smoother.
  fresh *= mix(vec3f(1.0), vec3f(1.3, 1.28, 1.18), shape.beaded);
  if (shape.spiral > 0.0) { fresh = vec3f(0.62, 0.78, 1.0) * exp(-r / 0.34 - height * 1.5) * rim * arm * (0.6 + 0.8 * patchy) * young * 1.7; }
  // Clusters of new stars, bright knots along the arms.
  let speck = smoothstep(0.50, 0.95, 0.62 * n.finer.y + 0.38 * n.fine.w + 0.12 * (n.mid.z - 0.5));
  let knots = speck * speck * (arm + 0.05) * young * spread * shape.young * (1.0 - shape.haze);
  return DiscLight(old, fresh, faint, spread, patchy, speck, knots);
}

// A ragged galaxy (leading above 0): one soft, grainy disc of stars, its arms only the brighter places in it, many
// small clusters, and a pale yellow glow in the middle. More of it lies away from the great cloud.
fn raggedDiscAt(p: vec3f, r: f32, height: f32, rim: f32, arm: f32, close: f32, speck: f32, n: Noise, shape: Shape) -> vec3f {
  let tint = mix(mix(vec3f(1.0, 0.93, 0.74), vec3f(0.72, 0.83, 1.0), smoothstep(0.05, 0.3, r)), vec3f(0.52, 0.66, 1.0), smoothstep(0.35, 0.75, r));
  let aside = -dot(p.xz, normalize(shape.cloud.xy + vec2f(1e-6))) / max(r, 1e-3);
  let uneven = 1.0 + 0.4 * aside * smoothstep(0.25, 0.6, r);
  // The noise repeats, the finest soonest: the grain mixes reads that do not repeat together, and melts from afar.
  let grain = max(1.0 + 2.2 * close * (n.finer.y - 0.5) + (0.5 + close) * (n.fine.z - 0.5) + 0.6 * (n.mid.x - 0.5), 0.15);
  let cloudy = 0.7 + 0.6 * smoothstep(0.3, 0.7, 0.6 * n.mid.y + 0.4 * n.fine.x);
  // The middle third is one bright cloud.
  let level = (0.4 + 0.85 * min(arm, 1.8)) * cloudy * uneven * (1.0 + 0.6 * (1.0 - smoothstep(0.15, 0.45, r)));
  let spread = exp(-r / 0.36 - height * 1.5) * rim;
  let knots = mix(0.04, speck * speck, 0.25 + 0.75 * close);
  let clusters = vec3f(0.66, 0.80, 1.0) * knots * (0.15 + min(arm, 1.8)) * smoothstep(0.08, 0.2, r) * uneven * 18.0;
  // A tiny pale yellow core in a broad soft glow.
  let heart = vec3f(1.0, 0.9, 0.62) * exp(-r * r / 0.0012) * 0.8 + mix(vec3f(1.0, 0.95, 0.8), vec3f(0.78, 0.87, 1.0), smoothstep(0.03, 0.14, r)) * exp(-r * r / 0.018) * 0.55;
  return (tint * level * (0.6 + 0.4 * grain) * 0.85 + clusters) * spread + heart * exp(-height) * (0.5 + 0.5 * grain);
}

// Its pink clouds: small, round and apart, most of them along the pieces of arm.
fn raggedCloudsAt(r: f32, height: f32, rim: f32, arm: f32, close: f32, n: Noise, shape: Shape) -> vec3f {
  let spot = smoothstep(0.68, 0.86, 0.68 * n.finer.y + 0.32 * n.fine.w + 0.25 * (n.mid.z - 0.5));
  let dots = mix(0.025, spot * spot, 0.25 + 0.75 * close);
  let along = min(arm, 1.5);
  return vec3f(3.0, 0.14, 0.34) * dots * (0.04 + along * along) * shape.pink * smoothstep(0.08, 0.2, r) * exp(-r / 0.32 - height) * rim * 20.0;
}

// The dust of disc and arms. sheet, billow: torn sheets and clouds of the noise. jag: phase, roughened.
fn armLanesAt(r: f32, height: f32, rim: f32, wound: f32, jag: f32, sheet: f32, billow: f32, limbs: Limbs, n: Noise, shape: Shape) -> f32 {
  let clouds = 0.03 + 3.6 * limbs.lane * billow + 2.7 * billow * billow + 1.3 * sheet * (0.2 + billow);
  var lanes = mix(0.048 * exp(-height * height * 6.0), clouds, shape.armed) * exp(-r / (shape.disc * 1.9) - height * 1.7) * smoothstep(0.01, 0.08, r) * rim * shape.dust;
  // In a beaded galaxy the dust is a thin line inside each arm, with fine feathers elsewhere. Outwards is falling phase.
  if (shape.beaded > 0.0) {
    // The lane: uneven in width and darkness, with two thinner threads beside it.
    let line = pow(0.5 + 0.5 * cos(jag - 1.1), 90.0 - 68.0 * smoothstep(0.4, 0.6, n.mid.y)) * (0.3 + 1.5 * smoothstep(0.4, 0.6, n.broad.z))
      + 0.75 * pow(0.5 + 0.5 * cos(jag - 1.75 + (n.mid.x - 0.5) * 2.4), 110.0) + 0.55 * pow(0.5 + 0.5 * cos(jag - 0.65 + (n.fine.w - 0.5) * 2.2), 150.0);
    // Dust feathers: thinner threads that branch off and run on between the arms.
    let feather = pow(0.5 + 0.5 * cos(3.0 * jag + (n.mid.x - 0.5) * 11.0), 12.0) * (0.2 + 1.3 * billow);
    let spur = pow(0.5 + 0.5 * cos(limbs.bough + 1.3), 14.0) * smoothstep(0.42, 0.56, 0.6 * n.broad.y + 0.4 * n.mid.y);
    // Fine brown filaments, branching, across the inner disc towards the core.
    let web = (n.broad.y - 0.5) * 10.0 + (n.mid.x - 0.5) * 8.0 + (n.fine.w - 0.5) * 3.0;
    let filament = (pow(0.5 + 0.5 * cos(11.0 * (limbs.angle + 0.6 * wound) + web), 14.0) + pow(0.5 + 0.5 * cos(19.0 * (limbs.angle + 0.3 * wound) - web + (n.finer.z - 0.5) * 4.0), 20.0))
      * (0.3 + 1.4 * billow) * (1.0 - smoothstep(0.32, 0.7, r));
    let thread = shape.armed * shape.dust * (5.6 * line * (0.55 + 0.9 * billow) + 1.1 * sheet * billow + 0.25 * sheet + 1.3 * feather + 2.2 * spur * billow + 4.8 * filament);
    // A ragged galaxy has only the thin threads.
    lanes = mix(lanes, thread * exp(-r / (shape.disc * 3.0) - height * 1.7) * smoothstep(0.03, 0.09, r) * rim, select(shape.beaded, 1.0, shape.leading > 0.0));
  }
  return lanes;
}

// A few long thin lanes of dust, wound nearly as rings, darkest in front of the middle and faint on the far side.
fn narrowLanesAt(p: vec3f, r: f32, height: f32, outward: f32, level: f32, n: Noise, shape: Shape) -> f32 {
  if (shape.narrowLanes <= 0.0) { return 0.0; }
  let wind = r * 5.5 - atan2(p.z, p.x) * 0.1591549 + (n.broad.x - 0.5) * 1.3 + (n.mid.x - 0.5) * 0.45 + (n.fine.z - 0.5) * 0.3;
  // Their width and darkness change along the way, and here and there one branches.
  let lane = pow(0.5 + 0.5 * cos(wind * 6.2831853), 3.0 + 22.0 * smoothstep(0.3, 0.7, n.mid.y));
  let branch = pow(0.5 + 0.5 * cos((wind * 2.0 + n.broad.y) * 6.2831853), 14.0) * smoothstep(0.55, 0.7, n.broad.z);
  return shape.narrowLanes * max(lane, 0.6 * branch) * smoothstep(0.25, 0.55, n.broad.w + 0.3 * (n.mid.w - 0.5)) * (0.3 + 1.4 * smoothstep(0.3, 0.7, n.fine.w)) * smoothstep(0.05, 0.11, r)
    * (1.0 + exp(-r / 0.2)) * (1.0 - 0.5 * smoothstep(0.45, 0.65, r)) * (1.0 - smoothstep(0.72, 0.95, r)) * exp(-height * height) * (1.0 - 0.85 * smoothstep(-0.6, 0.3, outward) * smoothstep(0.55, 0.95, level));
}

// The ring: threads of dust with gaps between, of uneven height, and young stars mostly inside them.
fn ringMatterAt(
  noise: texture_3d<f32>, s: sampler, p: vec3f, r: f32, aloft: f32, above: f32, apart: f32, outward: f32, rosy: f32, sheet: f32,
  light: DiscLight, n: Noise, shape: Shape,
) -> RingMatter {
  var ring = RingMatter(0.0, 0.0, shape.lit, vec3f(0.0));
  // The noise moves its edges in and out.
  let out = r + ((n.mid.x - 0.5) * 0.11 + (n.fine.w - 0.5) * 0.03) * shape.wander;
  let band = ringAt(out, shape);
  if (band.x * shape.ringDust + band.y * shape.ringYoung > 0.0) {
    // Noise laid round the ring, drawn out along it. A whole number of times round, so that there is no seam.
    // Fine threads are three times finer round and across the ring.
    let close = 1.0 + 2.0 * shape.fine;
    let grain = textureSampleLevel(noise, s, vec3f(atan2(p.z, p.x) * max(2.0, floor(shape.ringRadius * 22.0 + 0.5)) * close * 0.15915494 + (n.fine.x - 0.5) * 1.4 * shape.fine, out * 10.0 * close + (n.mid.y - 0.5) * 0.3, aloft * 70.0 * (1.0 - 0.7 * shape.torn * smoothstep(0.1, 0.4, r)) + (n.finer.x - 0.5) * 0.5) + n.offset.yzx, 0.0);
    // From afar the threads are finer than pixels.
    let calm = select(smoothstep(4.0, 12.0, apart), smoothstep(2.5, 7.0, apart), shape.fine > 0.0);
    let wisp = grain.x + 0.22 * (n.finer.z - 0.5);
    // Right at the middle the noise would turn into spokes.
    let strand = mix(0.4, mix(max(smoothstep(0.52, 0.62, wisp), 1.0 - smoothstep(0.0, 0.035, abs(wisp - 0.42))), 0.4, calm), smoothstep(0.03, 0.09, r));
    // Bright threads, where more light gets through the dust.
    ring.glint = mix(smoothstep(0.50, 0.66, grain.y + 0.35 * (n.finer.x - 0.5)), 0.25, calm);
    // How high the dust reaches, in thicknesses: its top is flatter, and spikes hang below.
    var tall = select(0.35 + 1.8 * smoothstep(0.52, 0.80, grain.w), 0.5 + 0.7 * smoothstep(0.40, 0.70, grain.z), aloft > 0.0);
    tall = mix(tall, 0.8, shape.fine * calm) * shape.tall;
    // A torn ring: 0 in its middle, 1 towards its ends, where it flares.
    let far = smoothstep(shape.ringRadius * ${float(FLARE_FROM)}, shape.ringRadius + shape.ringFade.w * shape.ringWidth, out);
    let reach = above / (tall * (1.0 + 1.8 * shape.torn * far));
    let fall = reach * reach;
    ring.thick = shape.ringDust * (band.x * (0.1 + 3.0 * strand * strand + 2.0 * sheet * strand) + (0.7 - 0.45 * shape.fine) * band.y * strand * strand) * exp(-fall * fall) * smoothstep(0.02, 0.05, r);
    // Torn: further out it breaks into thin clumps with gaps between, and the middle stays dense and dark.
    let clump = smoothstep(0.45, 0.57, (n.fine.y + n.finer.w + grain.z) / 3.0);
    ring.thick *= mix(1.0, (0.02 + 1.4 * clump) * (1.0 - 0.45 * far), shape.torn * smoothstep(0.05, 0.4, far)) * (1.0 + 2.0 * shape.torn * (1.0 - far));
    ring.lit *= 1.0 - 0.75 * shape.torn * (1.0 - far);
    // A fine ring's inner face, lit by the bright middle, shows hardly any brown.
    ring.thick *= 1.0 - 0.85 * shape.fine * smoothstep(0.5, 0.95, outward);
    let knot = smoothstep(0.55, 0.85, grain.y);
    let pale = vec3f(0.74, 0.82, 1.0);
    // A haze has fine grains in place of clumps.
    let clumps = mix(mix(9.0 * knot * knot, 0.6, shape.fine * calm) + 5.0 * light.speck * light.speck, 0.6 + 5.0 * knot * knot, shape.haze);
    // A torn ring keeps its middle dark.
    ring.stars = shape.ringYoung * band.y * 2.5 * mix(1.0, 0.5 * smoothstep(${float(TORN_YOUNG[0])}, ${float(TORN_YOUNG[1])}, far), shape.torn) * exp(-above * 2.2) * (pale * (0.08 + 0.7 * light.patchy) + mix(pale, ROSE * 3.0, rosy) * clumps);
    if (shape.torn > 0.0) {
      // Small separate beads along its upper rim: pink clouds, and blue-white knots of new stars.
      let crest = aloft / (shape.thickness * tall) - 1.3;
      let bead = smoothstep(0.66, 0.78, n.finer.y) * smoothstep(0.3, 0.5, far) * (1.0 - smoothstep(0.75, 0.95, far));
      ring.stars += shape.torn * shape.ringYoung * bead * exp(-4.0 * crest * crest) * 35.0 * mix(pale, ROSE * 1.4, shape.pink * smoothstep(0.42, 0.52, n.mid.w));
    }
  }
  return ring;
}

// Small strong red clouds of glowing gas strung along the outer side of each lane of a beaded arm, in clumps, some
// larger, and blue-white grains of new stars beside them.
fn beadStringsAt(r: f32, jag: f32, spread: f32, n: Noise, shape: Shape) -> vec3f {
  let clumped = smoothstep(0.48, 0.64, n.fine.x);
  let dots = smoothstep(0.76 - 0.08 * clumped, 0.81 - 0.07 * clumped, n.finer.y) * smoothstep(0.44, 0.6, n.finer.z) * (0.3 + 1.1 * clumped);
  let big = smoothstep(0.7, 0.78, n.fine.w) * clumped;
  let gap = 1.0 - pow(0.5 + 0.5 * cos(jag - 1.1), 30.0);
  let red = pow(0.5 + 0.5 * cos(jag - 0.45), 14.0) * max(dots, 0.8 * big) * gap * shape.pink;
  let grain = pow(0.5 + 0.5 * cos(jag - 0.1), 6.0) * smoothstep(0.66, 0.75, n.finer.w) * gap;
  return shape.beaded * shape.armed * smoothstep(0.1, 0.2, r) * spread * (30.0 * red * vec3f(3.0, 0.07, 0.18) + 9.0 * grain * vec3f(0.72, 0.85, 1.0));
}

// The one great cloud of gas: uneven, with a paler heart.
fn gasCloudAt(p: vec3f, height: f32, n: Noise, shape: Shape) -> vec3f {
  let off = (p.xz - shape.cloud.xy) / shape.cloud.z + (vec2f(n.finer.x, n.finer.z) - 0.5) * 2.2;
  let near = dot(off, off) + height * height * 0.2;
  return shape.cloud.w * (vec3f(1.0, 0.015, 0.06) * exp(-near * near * 1.6) + vec3f(0.22, 0.04, 0.06) * exp(-near * 7.0)) * (0.4 + 1.2 * n.fine.x);
}

// One ring of a wheel: a mottled haze, and clumps of new stars in it. As hoopAt in world/galaxyShape.ts, with noise.
fn hoopLightAt(p: vec2f, band: vec4f, tint: vec4f, place: vec4f, close: f32, n: Noise) -> vec3f {
  if (band.w + tint.w <= 0.0) { return vec3f(0.0); }
  let q = p - place.xy;
  let r = length(q);
  // The noise moves its edges, by no more than its narrower side.
  let out = r + ((n.mid.x - 0.5) * 0.9 + (n.fine.w - 0.5) * 0.5) * min(0.09, min(band.y, band.z));
  let within = smoothstep(band.x - band.y, band.x, out) * (1.0 - smoothstep(band.x, band.x + band.z, out));
  if (within <= 0.0) { return vec3f(0.0); }
  let mottle = 0.45 + 1.1 * smoothstep(0.35, 0.65, 0.4 * n.mid.y + 0.35 * n.fine.x + 0.25 * n.broad.w);
  let grain = 1.0 + close * 1.4 * (n.finer.x - 0.5);
  let speck = smoothstep(0.56, 0.84, 0.55 * n.finer.y + 0.3 * n.fine.z + 0.15 * n.mid.z + 0.1);
  // From afar the clumps are finer than pixels: their average is left.
  // Larger clumps too, which still show from afar.
  let clump = smoothstep(0.6, 0.78, 0.6 * n.mid.z + 0.4 * n.fine.y);
  let knots = tint.w * (mix(0.12, speck * speck, 0.3 + 0.7 * close) + 0.45 * clump * clump);
  let lean = 1.0 + dot(q, place.zw) / max(r, 1e-4);
  return (tint.rgb * band.w * mottle * grain + vec3f(0.62, 0.8, 1.0) * knots * 5.0) * within * lean;
}

// Both rings of a wheel, and the spokes between the middle and the first.
fn wheelAt(p: vec3f, r: f32, apart: f32, n: Noise, shape: Shape) -> vec3f {
  let close = 1.0 - smoothstep(1.2, 4.5, apart);
  var light = hoopLightAt(p.xz, shape.hoopA, shape.tintA, shape.placeA, close, n) + hoopLightAt(p.xz, shape.hoopB, shape.tintB, shape.placeB, close, n);
  if (shape.spokes.y > 0.0) {
    let angle = atan2(p.z, p.x) + shape.spokes.w * log(max(r, 0.05)) + (n.broad.x - 0.5) * 0.3 + (n.mid.w - 0.5) * 0.12;
    let main = pow(0.5 + 0.5 * cos(shape.spokes.x * angle), 6.0) * (0.7 + 0.6 * smoothstep(0.35, 0.6, n.broad.z));
    // Thinner branches between them.
    let branch = pow(0.5 + 0.5 * cos((2.0 * shape.spokes.x + 1.0) * angle + n.broad.y * 9.0), 10.0) * smoothstep(0.42, 0.6, n.mid.y);
    let span = smoothstep(shape.spokes.z * 0.8, shape.spokes.z * 1.3, r)
      * (1.0 - smoothstep(shape.hoopA.x - shape.hoopA.y, shape.hoopA.x, length(p.xz - shape.placeA.xy)));
    let lean = 1.0 + dot(p.xz, shape.spokeWay.xy) / max(r, 1e-4);
    // With a very faint veil between them.
    light += vec3f(0.55, 0.58, 0.68) * shape.spokes.y * (main + 0.45 * branch + 0.08) * (0.45 + 1.1 * smoothstep(0.35, 0.65, n.fine.y)) * span * lean;
  }
  return light;
}

// apart: as for noiseAt. outward, level: how much the ray heads away from the middle, and along the plane.
fn matterAt(noise: texture_3d<f32>, s: sampler, p: vec3f, apart: f32, top: f32, shape: Shape, givesWay: f32, outward: f32, level: f32) -> Matter {
  let r = length(p.xz);
  let rim = 1.0 - smoothstep(shape.edge.x, shape.edge.y, r);
  let height = abs(p.y) / shape.thickness;
  let ragged = shape.leading > 0.0;
  let ball = bulgeAt(p, r, top, shape) * select(1.0, 0.4, ragged);
  // Close by, the glow turns into separate stars, which are drawn as such.
  // givesWay is 0 for a galaxy whose stars are not there. The tiny number keeps that from dividing nothing by nothing.
  let merged = (apart * apart + 1e-20) / (apart * apart + givesWay + 1e-20);
  var m: Matter;
  m.light = merged * ball;
  m.dust = vec3f(0.0);
  // The ring's own plane, which may be bent.
  var lift = 0.0;
  if (bent(shape)) { lift = dot(ringTip(r, shape), p.xz); }
  let aloft = p.y - lift;
  let above = abs(aloft) / shape.thickness;
  // High above the disc and ring, or far outside them, there is only the round glow, and the noise need not be read.
  let ringNear = shape.ringDust + shape.ringYoung > 0.0 && above <= 9.0 && r > shape.ringRadius - 4.0 * shape.ringWidth - 0.1 && r < shape.ringRadius + shape.ringFade.w * shape.ringWidth + 0.1;
  let wheeled = shape.hoopA.w + shape.hoopB.w > 0.0;
  if ((height > 9.0 || r > 30.0 * shape.disc) && !ringNear && !(wheeled && height <= 9.0)) { return m; }
  // Past the disc's edge of a galaxy with nothing that reaches further, all the rest comes to nothing.
  if (rim <= 0.0 && !ragged && !wheeled && shape.ringDust + shape.ringYoung <= 0.0 && shape.cloud.w <= 0.0 && (shape.narrowLanes <= 0.0 || r >= 0.95)) { return m; }

  let wound = log(max(r, 0.02) / 0.1) * shape.winding;
  let n = noiseAt(noise, s, p, apart, wound, shape);
  let limbs = armsAt(p, r, wound, n, shape);
  var disc = discLightAt(r, height, rim, apart, limbs.arm, n, shape);
  let close = 1.0 - smoothstep(1.2, 4.5, apart);
  if (ragged) { disc = DiscLight(vec3f(0.0), raggedDiscAt(p, r, height, rim, limbs.arm, close, disc.speck, n, shape), 1.0, disc.spread, disc.patchy, disc.speck, 0.0); }
  // Thin, torn sheets where the noise crosses its middle, over broader clouds.
  let creases = n.fine.z - 0.5 + 0.75 * (n.finer.x - 0.5);
  let sheet = 1.0 - smoothstep(0.0, 0.11, abs(creases));
  let billow = smoothstep(0.48, 0.62, 0.30 * n.mid.z + 0.35 * n.fine.z + 0.35 * n.finer.z);
  let jag = limbs.phase + (n.fine.z - 0.5) * 0.7 + shape.beaded * ((n.mid.z - 0.5) * 1.3 + (n.finer.x - 0.5) * 0.7);
  let lanes = armLanesAt(r, height, rim, wound, jag, sheet, billow, limbs, n, shape) * select(1.0, 0.3 + 0.7 * close, ragged);
  let narrow = narrowLanesAt(p, r, height, outward, level, n, shape);
  let rosy = shape.pink * smoothstep(0.47, 0.57, n.mid.w);
  let ring = ringMatterAt(noise, s, p, r, aloft, above, apart, outward, rosy, sheet, disc, n, shape);
  var stars = ring.stars;
  if (ragged) { stars += raggedCloudsAt(r, height, rim, limbs.arm, close, n, shape); }
  else if (shape.beaded > 0.0) { stars += beadStringsAt(r, jag, disc.spread, n, shape); }
  if (shape.cloud.w > 0.0) { stars += gasCloudAt(p, height, n, shape); }
  if (wheeled) { stars += wheelAt(p, r, apart, n, shape) * exp(-height); }

  m.light = merged * (((disc.old + disc.fresh) * disc.faint + stars + mix(vec3f(0.60, 0.74, 1.0), ROSE * 1.5, rosy * (1.0 - shape.beaded)) * disc.knots * 15.0) / (2.0 * shape.thickness) + ball);
  // Thick dust is not black: the starlight it scatters shows it golden brown below, and darker on top.
  m.light += merged * mix(vec3f(0.135, 0.095, 0.047), vec3f(0.125, 0.089, 0.05), shape.fine) * ring.lit * ring.thick * (0.45 + 2.2 * ring.glint) * mix(1.5, 0.4, smoothstep(-0.9, 0.9, aloft / shape.thickness)) / shape.thickness;
  // The ring's dust reddens more, so that what shows through it turns orange.
  m.dust = (lanes * select(mix(vec3f(0.78, 1.0, 1.28), vec3f(0.74, 1.0, 1.4), shape.beaded), vec3f(0.9, 1.0, 1.12), ragged) + narrow * vec3f(0.55, 1.0, 1.75) + ring.thick * mix(vec3f(0.62, 1.0, 1.6), vec3f(0.7, 1.0, 1.45), shape.fine)) / shape.thickness;
  return m;
}`, [spiralArms]);

/**
 * How much the short steps near a ring must be lengthened, so that a ray running along it takes no more of them than
 * budget, and still reaches its end. The ray's length there is its chords through the ring's annulus within a thin slab;
 * a bent plane is taken as flat, with its tip at the ring's radius. middle and miss: see traceGalaxy.
 */
const ringStretch = wgsl(/* wgsl */ `
fn ringLength(y: f32, rise: f32, half: f32, inner: f32, outer: f32, miss: f32, flat: f32, middle: f32, span: vec2f) -> f32 {
  let inverse = 1.0 / select(rise, 1e-6, abs(rise) < 1e-6);
  let a = (-half - y) * inverse; let b = (half - y) * inverse;
  let low = max(min(a, b), span.x); let high = min(max(a, b), span.y);
  let wide = sqrt(max(outer * outer - miss, 0.0) / flat);
  let narrow = sqrt(max(inner * abs(inner) - miss, 0.0) / flat);
  return max(min(high, middle + wide) - max(low, middle - wide), 0.0) - max(min(high, middle + narrow) - max(low, middle - narrow), 0.0);
}

fn ringStretch(eye: vec3f, ray: vec3f, shape: Shape, miss: f32, flat: f32, middle: f32, span: vec2f, budget: f32) -> f32 {
  if (shape.ringDust <= 0.0) { return 1.0; }
  var tip = vec2f(0.0);
  if (bent(shape)) { tip = ringTip(shape.ringRadius, shape); }
  let y = eye.y - dot(tip, eye.xz); let rise = ray.y - dot(tip, ray.xz);
  let inner = shape.ringRadius - 2.5 * shape.ringWidth;
  var steps = ringLength(y, rise, 4.0 * shape.thickness, inner, shape.ringRadius + max(2.5, shape.ringFade.w + 1.0) * shape.ringWidth, miss, flat, middle, span) / 0.022;
  if (shape.fine > 0.0) {
    steps += ringLength(eye.y, ray.y, 2.5 * shape.thickness, inner, shape.ringRadius + 2.5 * shape.ringWidth, miss, flat, middle, span) * (1.0 / 0.009 - 1.0 / 0.022);
  }
  return max(steps / budget, 1.0);
}`, [galaxyMatter]);

/**
 * What a companion adds to a ray: its light, what it lets through of what lies behind, and how far along the ray it
 * is, or -1 for nothing. ball: its middle and core radius; toward.w: how bright; side.w: how dusty. As companionAt in
 * tests/volumeModel.ts.
 */
const companionAt = wgsl(/* wgsl */ `
struct Other { light: vec3f, clear: vec3f, at: f32 }

// The share of a ball of density (1 + r^2)^-2 that lies ahead of the eye, along a line passing its middle b away.
fn ballAlong(b2: f32, ahead: f32) -> f32 {
  let q2 = 1.0 + b2;
  let q = sqrt(q2);
  return (1.5707963 + atan(ahead / q) + q * ahead / (q2 + ahead * ahead)) / (3.1415927 * q2 * q);
}

fn companionAt(noise: texture_3d<f32>, s: sampler, eye: vec3f, ray: vec3f, shape: Shape, ball: vec4f, toward: vec4f, side: vec4f) -> Other {
  var one = Other(vec3f(0.0), vec3f(1.0), -1.0);
  if (ball.w <= 0.0) { return one; }
  let along = dot(ball.xyz - eye, ray);
  let off = (eye + ray * along - ball.xyz) / ball.w;
  let ahead = along / ball.w;
  let red = vec3f(0.65, 1.0, 1.5);
  if (length(off) < 6.0) {
    let spot = vec3f(dot(off, toward.xyz), dot(off, side.xyz), dot(off, cross(toward.xyz, side.xyz)));
    let broad = textureSampleLevel(noise, s, spot * 0.11 + 0.31, 0.0);
    let fine = textureSampleLevel(noise, s, spot * 0.37 + (broad.yzw - 0.5) * 0.2, 0.0);
    // Its edge is uneven, and it fans out away from its neighbour.
    let outer = smoothstep(0.25, 1.5, length(off));
    let fan = 1.0 + outer * (0.3 * spot.x / max(length(off), 0.1) + 0.55 * (broad.z - 0.5) + 0.16 * (fine.z - 0.5));
    let b = length(off) * max(fan, 0.75);
    if (b < 3.6) {
      let soft = ballAlong(b * b, ahead);
      let core = ballAlong(b * b * 25.0, ahead * 5.0);
      one.light = toward.w * (1.0 - smoothstep(1.9, 3.6, b)) * (vec3f(1.0, 0.79, 0.54) * soft * (0.7 + 0.6 * fine.y) + vec3f(1.0, 0.92, 0.74) * 2.2 * core);
      one.at = max(along, 0.0);
      // Torn brown dust and thin filaments, on the side of its larger neighbour and across the core.
      let torn = 1.0 - smoothstep(0.0, 0.12, abs(fine.x - 0.5 + 0.6 * (broad.x - 0.5)));
      let thread = 1.0 - smoothstep(0.0, 0.09, abs(fine.y - 0.5 + 0.5 * (broad.w - 0.5)));
      let near = smoothstep(-1.1, 0.2, spot.x) * (1.0 - smoothstep(1.3, 2.4, b));
      let calm = smoothstep(40.0, 120.0, ahead);
      let tau = side.w * near * mix(0.9 * torn + 0.9 * thread + 1.5 * smoothstep(0.45, 0.62, broad.y) * smoothstep(0.3, 0.7, fine.y + 0.2), 0.6, calm)
        * (0.7 + 0.3 * smoothstep(0.08, 0.5, b)) * smoothstep(0.0, 1.0, ahead);
      one.clear = exp(-0.5 * tau * red);
      one.light *= exp(-0.7 * tau * red);
    }
  }
  // One of its neighbour's arms runs on to it, long, thin and faint, with a lane of dust and a few red clouds,
  // and passes in front of it.
  let crossing = -eye.y / select(ray.y, 1e-6, abs(ray.y) < 1e-6);
  if (crossing > 0.0) {
    let q = eye.xz + ray.xz * crossing;
    let r = length(q);
    let far = length(ball.xz);
    if (r > 0.7 && r < far + 0.2) {
      let turned = atan2(q.y, q.x) - shape.turn - log(r * 10.0) * shape.winding;
      // Which of the two: the one that points at the companion.
      let aimed = cos(atan2(ball.z, ball.x) - shape.turn - log(far * 10.0) * shape.winding);
      let broad = textureSampleLevel(noise, s, vec3f(q.x, 0.3, q.y) * 1.3, 0.0);
      let fine = textureSampleLevel(noise, s, vec3f(q.x, 0.6, q.y) * 7.0, 0.0);
      let span = smoothstep(0.1, 0.5, cos(turned) * sign(aimed)) * smoothstep(0.75, 0.95, r) * (1.0 - smoothstep(far - 0.22, far - 0.02, r)) * smoothstep(0.08, 0.3, abs(ray.y));
      let phase = 2.0 * turned + (broad.x - 0.5) * 0.9 + (fine.x - 0.5) * 0.5;
      let body = pow(0.5 + 0.5 * cos(phase - 0.3), 18.0) * span * (0.4 + 1.2 * smoothstep(0.35, 0.65, fine.z));
      let dots = smoothstep(0.66, 0.76, fine.y) * pow(0.5 + 0.5 * cos(phase - 0.5), 20.0) * span;
      let lane = pow(0.5 + 0.5 * cos(phase - 1.05), 40.0) * (0.4 + 1.2 * smoothstep(0.4, 0.62, broad.z)) * span;
      let dim = exp(-1.6 * side.w * lane * red);
      // In front of the companion, the lane darkens its glow too.
      let before = smoothstep(-2.0, 2.0, (along - crossing) / ball.w);
      one.light = one.light * mix(vec3f(1.0), dim, before) + toward.w * (vec3f(0.55, 0.66, 0.85) * 0.11 * body + vec3f(1.0, 0.12, 0.2) * 0.5 * dots) * dim;
      one.clear *= dim;
      if (one.at < 0.0 && span > 0.0) { one.at = crossing; }
    }
  }
  return one;
}`, [galaxyMatter]);

/** Follows one ray through a galaxy. Returns light, and how much of what lies behind shows through. */
export const traceGalaxy = wgslFn(/* wgsl */ `
fn traceGalaxy(
  noise: texture_3d<f32>, s: sampler, eye: vec3f, ray: vec3f, plan: vec4f, build: vec4f, look: vec4f, ring: vec4f, glow: vec4f,
  more: vec4f, ramps: vec4f, tear: vec4f, bendX: vec4f, bendZ: vec4f, haze: f32, beaded: f32, brightness: f32, jitter: f32, maxSteps: f32, hidden: vec4f, givesWay: f32, spiral: f32,
  ball: vec4f, toward: vec4f, side: vec4f, leading: f32, cloud: vec4f,
  core: vec4f, coreDisc: vec4f, coreAside: vec4f,
  hoopA: vec4f, tintA: vec4f, placeA: vec4f, hoopB: vec4f, tintB: vec4f, placeB: vec4f, spokes: vec4f, spokeWay: vec4f, warmth: vec4f,
) -> vec4f {
  volumeDepth = -1.0;
  // Well inside a planet's disc, nothing of this is seen.
  if (dot(ray, hidden.xyz) > hidden.w) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let shape = Shape(
    plan.x, plan.y, plan.z, plan.w,
    build.x, build.y, build.z, build.w,
    look.x, look.y, look.z, look.w,
    ring.x, ring.y, ring.z, ring.w,
    glow.x, glow.y, glow.z, glow.w,
    more.x, more.y, more.zw,
    ramps,
    tear.x, tear.y, tear.z, tear.w,
    bendX.xyz, bendX.w, bendZ.xyz, bendZ.w,
    haze, beaded, leading, spiral,
    cloud,
    hoopA, tintA, placeA, hoopB, tintB, placeB, spokes, spokeWay, warmth,
  );
  // The slab and cylinder that hold everything worth drawing.
  // As slabTop in world/galaxyShape.ts.
  let top = max(max(shape.thickness * ${float(SLAB.thickness)}, shape.bulge * ${float(SLAB.bulge)}), select(0.0, min(shape.haloSize * ${float(SLAB.halo)}, ${float(SLAB.most)}), shape.haloLight > 0.0));
  let inverse = 1.0 / select(ray.y, 1e-6, abs(ray.y) < 1e-6);
  let a = (-top - eye.y) * inverse; let b = (top - eye.y) * inverse;
  let flat = max(dot(ray.xz, ray.xz), 1e-9);
  let middle = -dot(eye.xz, ray.xz) / flat;
  let miss = eye.xz + ray.xz * middle;
  // A wheel off its galaxy's middle reaches a little further.
  let half2 = (select(1.1025, 1.44, shape.hoopA.w > 0.0) - dot(miss, miss)) / flat;
  // Of its own light: nothing of the galaxy dims it, nor its brightness.
  var nucleus = vec3f(0.0);
  if (core.w > 0.0) { nucleus = nucleusLight(core.xyz, ray, core.w, coreDisc, coreAside) * nucleusGrain(core.xyz, ray); }
  let other = companionAt(noise, s, eye, ray, shape, ball, toward, side);
  let start = max(max(min(a, b), middle - sqrt(max(half2, 0.0))), 0.0);
  let end = min(max(a, b), middle + sqrt(max(half2, 0.0)));
  // Past the slab, only the companion shows.
  if (half2 <= 0.0 || end <= start) {
    volumeDepth = other.at;
    return vec4f(other.light * brightness + nucleus, other.clear.g);
  }
  var waiting = other.at >= 0.0;

  let stretch = ringStretch(eye, ray, shape, dot(miss, miss), flat, middle, vec2f(start, end), maxSteps);
  var light = vec3f(0.0);
  var clear = vec3f(1.0);
  var depth = vec2f(0.0);
  var t = start;
  var steps = 0.0;
  // Steps are short near the middle plane, and grow with distance, so that a view from inside also reaches far.
  let grow = 5.0 / maxSteps;
  // Where the ray passes nearest the middle. The sharp point there is too small for steps, so it is added as they pass.
  let closest = -dot(eye, ray);
  let passing = eye + ray * closest;
  while (t < end && steps < maxSteps * 1.6 && clear.g > 0.02) {
    let y = eye.y + ray.y * t;
    let fromMiddle = length(eye + ray * t);
    var thin = (0.45 * shape.thickness + 0.4 * abs(y)) / max(abs(ray.y), 0.12);
    // The ring is thin and torn: short steps where the ray is in it, or nears its bent plane.
    var ringed = false;
    let here = eye.xz + ray.xz * t;
    let off = length(here) - shape.ringRadius;
    if (shape.ringDust > 0.0 && off > -2.5 * shape.ringWidth && off < max(2.5, shape.ringFade.w + 1.0) * shape.ringWidth) {
      var aloft = y;
      if (bent(shape)) {
        let tip = ringTip(length(here), shape);
        aloft = y - dot(tip, here);
        thin = min(thin, (0.45 * shape.thickness + 0.4 * abs(aloft)) / max(abs(ray.y - dot(tip, ray.xz)), 0.12));
      }
      ringed = abs(aloft) < 4.0 * shape.thickness;
    }
    let width = min(max(min(thin, 0.05 + 0.3 * fromMiddle), max(3e-3, grow * (t - start) * 0.9)), 0.2) * 34.0 / maxSteps;
    // A fine ring is narrow: shorter steps yet close to it.
    let close = shape.fine > 0.0 && abs(off) < 2.5 * shape.ringWidth && abs(y) < 2.5 * shape.thickness;
    let short = select(0.022, 0.009, close);
    let dt = min(select(width, select(min(width, short), short * stretch, stretch > 1.0), ringed), end - t);
    let at = t + dt * jitter;
    let p = eye + ray * at;
    let m = matterAt(noise, s, p, at, top, shape, givesWay, dot(p.xz, ray.xz) / max(length(p.xz), 1e-4), length(ray.xz));
    if (shape.core > 0.0 && closest >= t && closest < t + dt) {
      let wide = max(0.006, closest * 0.0015); // never much finer than a pixel
      let shine = shape.core * exp(-dot(passing, passing) / (wide * wide)) * (0.000036 / (wide * wide));
      light += clear * vec3f(1.0, 0.94, 0.86) * shine * (closest * closest / (closest * closest + givesWay + 1e-20));
    }
    let fade = exp(-m.dust * dt); // dust dims blue light most, so what shows through turns brown
    // Light made inside the step is dimmed by the dust in front of it there.
    let seen = select((1.0 - fade) / max(m.dust, vec3f(1e-6)), vec3f(dt), m.dust.g * dt < 1e-3);
    if (waiting && other.at < t + dt) {
      waiting = false;
      let shine = clear * other.light;
      light += shine;
      depth += vec2f(other.at, 1.0) * (shine.r + shine.g + shine.b);
      clear *= other.clear;
    }
    let gain = clear * m.light * seen;
    light += gain;
    let weight = gain.r + gain.g + gain.b + 0.02 * clear.g * (1.0 - fade.g);
    depth += vec2f(at, 1.0) * weight;
    clear *= fade;
    t += dt;
    steps += 1.0;
  }
  if (waiting) {
    let shine = clear * other.light;
    light += shine;
    depth += vec2f(other.at, 1.0) * (shine.r + shine.g + shine.b);
    clear *= other.clear;
  }
  // Never very near: one grain of dust close by would make its neighbours take their past from a wrong place.
  if (depth.y > 1e-7) { volumeDepth = max(depth.x / depth.y, 0.05); }
  return vec4f(light * brightness + nucleus, clear.g);
}`, [galaxyMatter, ringStretch, companionAt, volumeDepth, nucleusLight]);
