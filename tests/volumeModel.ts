/** The arithmetic of galaxy.wgsl.ts, copied in the same order and under the same names, with the real noise, to measure what a volume looks like. */
import { createNoise } from '../src/render/blackhole/noise';
import { cross, dot, length, normalize, type Vec3 } from '../src/space/vec3';
import type { SmallPicture } from '../src/world/catalogue/portraits';
import { CHANCE, RING_GALAXY } from '../src/world/blueprints';
import { WORLD_SEED } from '../src/world/seed';
import { RING_CODE, RING_STEPS } from '../src/world/imaginedRings';
import { spiralAt } from '../src/world/spiral';
import { smooth } from '../src/space/smooth';
import { BULGE_END, FLARE_FROM, looksOf, ringAt, ringLift, shapeVectors, slabTop, tornYoung, type GalaxyShape } from '../src/world/galaxyShape';

const SIZE = 64;
const data = createNoise(7).image.data as Uint8Array;

/** A linear sample that repeats, as textureSampleLevel. */
function sample(x: number, y: number, z: number): number[] {
  const at = (v: number) => { const p = v * SIZE - 0.5, low = Math.floor(p); return [low & (SIZE - 1), (low + 1) & (SIZE - 1), p - low]; };
  const [x0, x1, fx] = at(x), [y0, y1, fy] = at(y), [z0, z1, fz] = at(z), out = [0, 0, 0, 0];
  for (const [zi, wz] of [[z0, 1 - fz], [z1, fz]]) for (const [yi, wy] of [[y0, 1 - fy], [y1, fy]]) for (const [xi, wx] of [[x0, 1 - fx], [x1, fx]]) {
    const i = ((zi * SIZE + yi) * SIZE + xi) * 4, w = (wx * wy * wz) / 255;
    for (let c = 0; c < 4; c++) out[c] += data[i + c] * w;
  }
  return out;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mix3 = (a: Vec3, b: Vec3, t: number): Vec3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

function fitting(p: Vec3, finest: number): number[] {
  const level = Math.min(9, Math.max(0, Math.log2(finest))), whole = Math.floor(level), t = level - whole;
  const one = (l: number) => sample(p[0] * 2 ** l + 0.37 * l, p[1] * 2 ** l + 0.37 * l, p[2] * 2 ** l + 0.37 * l);
  const a = one(whole), b = t > 0 ? one(whole + 1) : a;
  return a.map((v, i) => (mix(v, b[i], t) - 0.5) / Math.sqrt(t * t + (1 - t) * (1 - t)) + 0.5);
}

const swirl = (x: number, y: number, angle: number) => [x * Math.cos(angle) + y * Math.sin(angle), y * Math.cos(angle) - x * Math.sin(angle)];
/** SLANT * v. The WGSL matrix is given column by column. */
const slant = ([x, y, z]: Vec3): Vec3 => [0.36 * x - 0.8 * y + 0.48 * z, 0.48 * x + 0.6 * y + 0.64 * z, -0.8 * x + 0.6 * z];

type Shape = ReturnType<typeof unpack>;

/** The Shape that traceGalaxy unpacks, under its names. ring: for ringAt and ringLift, which world/galaxyShape.ts has. */
function unpack(g: GalaxyShape) {
  const packed = shapeVectors(g);
  const { plan, build, look, ring: band, glow, more, ramps, tear, bendX, bendZ, haze, beaded, leading, spiral, cloud } = packed;
  const { hoopA, tintA, placeA, hoopB, tintB, placeB, spokes, spokeWay, warmth } = packed;
  const [arms, winding, turn, seed] = plan, [disc, thickness, bulge, narrowLanes] = build, [armed, order, dust, young] = look;
  const [ringRadius, ringWidth, ringDust, ringYoung] = band, [haloSize, haloLight, flatness, pale] = glow, [core, pink, from, to] = more;
  const [torn, fine, wander, tall] = tear;
  return {
    arms, winding, turn, seed, disc, thickness, bulge, narrowLanes, armed, order, dust, young, ringRadius, ringWidth, ringDust, ringYoung,
    haloSize, haloLight, flatness, pale, core, pink, edge: [from, to], ringFade: ramps, torn, fine, wander, tall, rim: bendX[3], lit: bendZ[3],
    haze, beaded, leading, spiral, cloud, ring: looksOf(g).ring, far: g.spiral,
    hoopA, tintA, placeA, hoopB, tintB, placeB, spokes, spokeWay, warmth,
  };
}
const unpacked = new WeakMap<GalaxyShape, Shape>();
function shapeOf(g: GalaxyShape): Shape {
  let shape = unpacked.get(g);
  if (!shape) unpacked.set(g, shape = unpack(g));
  return shape;
}

const WARM: Vec3 = [1, 0.56, 0.32], ROSE: Vec3 = [1, 0.35, 0.45];

function bulgeAt(p: Vec3, r: number, top: number, shape: Shape): number[] {
  const cream: Vec3 = [1, 0.78, 0.56];
  const round = Math.hypot(r, p[1] * shape.flatness);
  const bulge = (Math.exp(-round / shape.bulge) + shape.haloLight * Math.exp(-round / shape.haloSize))
    * (1 - smooth(BULGE_END.from, BULGE_END.to, Math.hypot(r / BULGE_END.radius, p[1] / top)));
  return mix3(mix3(WARM, cream, 0.6), [1, 0.89, 0.8], shape.pale)
    .map((c, i) => (c * bulge * 1.5) / shape.bulge * mix(1, [1.08, 0.95, 0.76][i], shape.beaded) * (shape.warmth[3] > 0 ? shape.warmth[i] : 1));
}

function hoopLightAt(x: number, z: number, band: readonly number[], tint: readonly number[], place: readonly number[], close: number, n: Noise): number[] {
  if (band[3] + tint[3] <= 0) return [0, 0, 0];
  const u = x - place[0], v = z - place[1], r = Math.hypot(u, v);
  const out = r + ((n.mid[0] - 0.5) * 0.9 + (n.fine[3] - 0.5) * 0.5) * Math.min(0.09, band[1], band[2]);
  const within = smooth(band[0] - band[1], band[0], out) * (1 - smooth(band[0], band[0] + band[2], out));
  if (within <= 0) return [0, 0, 0];
  const mottle = 0.45 + 1.1 * smooth(0.35, 0.65, 0.4 * n.mid[1] + 0.35 * n.fine[0] + 0.25 * n.broad[3]);
  const grain = 1 + close * 1.4 * (n.finer[0] - 0.5);
  const speck = smooth(0.56, 0.84, 0.55 * n.finer[1] + 0.3 * n.fine[2] + 0.15 * n.mid[2] + 0.1);
  const clump = smooth(0.6, 0.78, 0.6 * n.mid[2] + 0.4 * n.fine[1]);
  const knots = tint[3] * (mix(0.12, speck * speck, 0.3 + 0.7 * close) + 0.45 * clump * clump);
  const lean = 1 + (u * place[2] + v * place[3]) / Math.max(r, 1e-4);
  return [0.62, 0.8, 1].map((c, i) => (tint[i] * band[3] * mottle * grain + c * knots * 5) * within * lean);
}

function wheelAt(p: Vec3, r: number, apart: number, n: Noise, shape: Shape): number[] {
  const close = 1 - smooth(1.2, 4.5, apart);
  const second = hoopLightAt(p[0], p[2], shape.hoopB, shape.tintB, shape.placeB, close, n);
  const light = hoopLightAt(p[0], p[2], shape.hoopA, shape.tintA, shape.placeA, close, n).map((c, i) => c + second[i]);
  const [count, bright, from, curve] = shape.spokes;
  if (bright > 0) {
    const angle = Math.atan2(p[2], p[0]) + curve * Math.log(Math.max(r, 0.05)) + (n.broad[0] - 0.5) * 0.3 + (n.mid[3] - 0.5) * 0.12;
    const main = (0.5 + 0.5 * Math.cos(count * angle)) ** 6 * (0.7 + 0.6 * smooth(0.35, 0.6, n.broad[2]));
    const branch = (0.5 + 0.5 * Math.cos((2 * count + 1) * angle + n.broad[1] * 9)) ** 10 * smooth(0.42, 0.6, n.mid[1]);
    const span = smooth(from * 0.8, from * 1.3, r) * (1 - smooth(shape.hoopA[0] - shape.hoopA[1], shape.hoopA[0], Math.hypot(p[0] - shape.placeA[0], p[2] - shape.placeA[1])));
    const lean = 1 + (p[0] * shape.spokeWay[0] + p[2] * shape.spokeWay[1]) / Math.max(r, 1e-4);
    const shone = bright * (main + 0.45 * branch + 0.08) * (0.45 + 1.1 * smooth(0.35, 0.65, n.fine[1])) * span * lean;
    [0.55, 0.58, 0.68].forEach((c, i) => { light[i] += c * shone; });
  }
  return light;
}

function noiseAt(p: Vec3, apart: number, wound: number, shape: Shape) {
  const unwound = swirl(p[0], p[2], shape.turn + wound), lean = swirl(p[0], p[2], shape.turn + 0.45 * wound);
  const offset: Vec3 = [shape.seed * 0.731, shape.seed * 0.417, shape.seed * 0.289];
  const broad = sample(unwound[0] * 0.9 + offset[0], p[1] * 1.8 + offset[1], unwound[1] * 0.9 + offset[2]);
  const mid = sample(
    lean[0] * 3.3 + offset[2] + (broad[1] - 0.5) * 0.25, p[1] * 6.6 + offset[0] + (broad[2] - 0.5) * 0.25, lean[1] * 3.3 + offset[1] + (broad[3] - 0.5) * 0.25,
  );
  const q = slant([p[0] + (mid[0] - 0.5) * 0.03, p[1] * 1.3 + (mid[1] - 0.5) * 0.03, p[2] + (mid[2] - 0.5) * 0.03]);
  const detail = 0.45 / Math.max(apart, 1e-4);
  const fine = fitting([q[0] * 4 + offset[0], q[1] * 4 + offset[1], q[2] * 4 + offset[2]], detail);
  const turned = slant(q);
  const finer = fitting([turned[0] * 15 + offset[1], turned[1] * 15 + offset[2], turned[2] * 15 + offset[0]], detail);
  return { broad, mid, fine, finer, unwound, offset };
}
type Noise = ReturnType<typeof noiseAt>;

function armsAt(p: Vec3, r: number, wound: number, n: Noise, shape: Shape) {
  const phase = Math.sign(shape.winding) * shape.arms * (Math.atan2(n.unwound[1], n.unwound[0]) + ((n.broad[0] - 0.5) * 2.2 + (n.mid[3] - 0.5) * 0.7) * shape.order);
  const arm = mix(0.35, (0.5 + 0.5 * Math.cos(phase)) ** 1.6 * smooth(0.18, 0.55, n.broad[2] + 0.25 * n.mid[1]), shape.armed);
  const lane = mix(0.34, (0.5 + 0.5 * Math.cos(phase + 1)) ** 2.5, shape.armed);
  const limbs = { phase, arm, lane, bough: 0, angle: 0 };
  if (shape.far) {
    const far = spiralAt(shape.far, shape.turn, p[0], p[2]);
    limbs.arm = (0.5 + 0.5 * Math.cos(far.phase)) ** 2 * far.clumps;
    limbs.lane = (0.5 + 0.5 * Math.cos(far.phase - 1)) ** 2.5;
  }
  if (shape.beaded > 0) beadArms(limbs, r, wound, n, shape);
  return limbs;
}
type Limbs = ReturnType<typeof armsAt>;

function beadArms(limbs: Limbs, r: number, wound: number, n: Noise, shape: Shape): void {
  const angle = Math.atan2(n.unwound[1], n.unwound[0]);
  const piece = smooth(0.43, 0.59, 0.5 * n.broad[3] + 0.3 * n.mid[0] + 0.2 * n.fine[1]);
  const bough = 7 * (angle + 0.55 * wound) + (n.broad[0] - 0.5) * 9 + (n.mid[2] - 0.5) * 3;
  const spur = (0.5 + 0.5 * Math.cos(bough)) ** 6 * smooth(0.44, 0.58, 0.6 * n.broad[1] + 0.4 * n.mid[1]) * smooth(0.12, 0.25, r);
  let arm = mix(limbs.arm, limbs.arm * (0.04 + 1.55 * piece) + 0.9 * spur, shape.beaded);
  const main = Math.sign(shape.winding) * 0.5 * shape.arms * (Math.atan2(n.unwound[1], n.unwound[0]) + (n.broad[0] - 0.5) * 0.5);
  arm += 2 * shape.leading * Math.max(Math.cos(main), 0) ** 6 * (0.4 + 1.2 * piece) * (1 - smooth(0.3, 0.65, r));
  Object.assign(limbs, { arm, bough, angle });
}

function discLightAt(r: number, height: number, rim: number, apart: number, arm: number, n: Noise, shape: Shape) {
  const disc = Math.exp(-r / shape.disc - height) * rim;
  const blue: Vec3 = [0.36, 0.56, 1];
  const young = smooth(0.08, 0.4, r + 0.1 * arm);
  const aged = mix3(WARM, [0.8, 0.74, 0.78], smooth(0.15, 0.6, r));
  const veiled = mix3(mix3(WARM, [0.84, 0.66, 0.52], smooth(0.2, 0.36, r)), [0.56, 0.68, 0.92], smooth(0.34, 0.62, r));
  let old: number[] = mix3(mix3(aged, [0.93, 0.88, 0.87], shape.pale), veiled, shape.haze).map((c) => c * disc * (0.5 + 0.4 * mix(0.5, n.mid[0], shape.armed)));
  old = old.map((c, i) => c * mix(1, mix([1.25, 1.17, 1.05][i], [1.25, 1.55, 1.95][i], smooth(0.2, 0.55, r)), shape.beaded * smooth(0.1, 0.3, r)));
  old = old.map((c) => c * mix(1, 0.72 + 0.6 * Math.min(arm, 1), shape.beaded * smooth(0.15, 0.3, r)));
  if (shape.far) old = old.map((c) => c * (0.25 + 0.5 * Math.min(arm, 1.2)));
  const faint = 1 - shape.haze * (0.55 - 0.5 * (n.fine[1] - 0.5) - 0.9 * (n.finer[1] - 0.5) * (1 - smooth(0.06, 0.25, apart)));
  const spread = Math.exp(-r / (shape.disc * 2.6) - height * 1.5) * rim;
  const patchy = mix(smooth(0.25, 0.85, 0.55 * n.mid[1] + 0.45 * n.fine[0]), 0.5, shape.haze);
  let fresh: number[] = blue.map((c, i) => c * spread * (arm + 0.1) * patchy * young * 1.15 * shape.young * mix(1, [1.3, 1.28, 1.18][i], shape.beaded));
  if (shape.far) fresh = [0.62, 0.78, 1].map((c) => c * Math.exp(-r / 0.34 - height * 1.5) * rim * arm * (0.6 + 0.8 * patchy) * young * 1.7);
  const speck = smooth(0.5, 0.95, 0.62 * n.finer[1] + 0.38 * n.fine[3] + 0.12 * (n.mid[2] - 0.5));
  const knots = speck * speck * (arm + 0.05) * young * spread * shape.young * (1 - shape.haze);
  return { old, fresh, faint, spread, patchy, speck, knots };
}
type DiscLight = ReturnType<typeof discLightAt>;

function raggedDiscAt(p: Vec3, r: number, height: number, rim: number, arm: number, close: number, speck: number, n: Noise, shape: Shape): number[] {
  const tint = mix3(mix3([1, 0.93, 0.74], [0.72, 0.83, 1], smooth(0.05, 0.3, r)), [0.52, 0.66, 1], smooth(0.35, 0.75, r));
  const cx = shape.cloud[0] + 1e-6, cz = shape.cloud[1] + 1e-6;
  const aside = -(p[0] * cx + p[2] * cz) / Math.hypot(cx, cz) / Math.max(r, 1e-3);
  const uneven = 1 + 0.4 * aside * smooth(0.25, 0.6, r);
  const grain = Math.max(1 + 2.2 * close * (n.finer[1] - 0.5) + (0.5 + close) * (n.fine[2] - 0.5) + 0.6 * (n.mid[0] - 0.5), 0.15);
  const cloudy = 0.7 + 0.6 * smooth(0.3, 0.7, 0.6 * n.mid[1] + 0.4 * n.fine[0]);
  const level = (0.4 + 0.85 * Math.min(arm, 1.8)) * cloudy * uneven * (1 + 0.6 * (1 - smooth(0.15, 0.45, r)));
  const spread = Math.exp(-r / 0.36 - height * 1.5) * rim;
  const knots = mix(0.04, speck * speck, 0.25 + 0.75 * close);
  const clusters = knots * (0.15 + Math.min(arm, 1.8)) * smooth(0.08, 0.2, r) * uneven * 18;
  const core = Math.exp(-(r * r) / 0.0012) * 0.8, soft = Math.exp(-(r * r) / 0.018) * 0.55;
  const glowing = mix3([1, 0.95, 0.8], [0.78, 0.87, 1], smooth(0.03, 0.14, r)).map((c, i) => [1, 0.9, 0.62][i] * core + c * soft);
  return tint.map((c, i) => (c * level * (0.6 + 0.4 * grain) * 0.85 + [0.66, 0.8, 1][i] * clusters) * spread + glowing[i] * Math.exp(-height) * (0.5 + 0.5 * grain));
}

function raggedCloudsAt(r: number, height: number, rim: number, arm: number, close: number, n: Noise, shape: Shape): number[] {
  const spot = smooth(0.68, 0.86, 0.68 * n.finer[1] + 0.32 * n.fine[3] + 0.25 * (n.mid[2] - 0.5));
  const dots = mix(0.025, spot * spot, 0.25 + 0.75 * close), along = Math.min(arm, 1.5);
  const shine = dots * (0.04 + along * along) * shape.pink * smooth(0.08, 0.2, r) * Math.exp(-r / 0.32 - height) * rim * 20;
  return [3, 0.14, 0.34].map((c) => c * shine);
}

function armLanesAt(r: number, height: number, rim: number, wound: number, jag: number, sheet: number, billow: number, limbs: Limbs, n: Noise, shape: Shape): number {
  const clouds = 0.03 + 3.6 * limbs.lane * billow + 2.7 * billow * billow + 1.3 * sheet * (0.2 + billow);
  let lanes = mix(0.048 * Math.exp(-height * height * 6), clouds, shape.armed) * Math.exp(-r / (shape.disc * 1.9) - height * 1.7) * smooth(0.01, 0.08, r) * rim * shape.dust;
  if (shape.beaded > 0) {
    const line = (0.5 + 0.5 * Math.cos(jag - 1.1)) ** (90 - 68 * smooth(0.4, 0.6, n.mid[1])) * (0.3 + 1.5 * smooth(0.4, 0.6, n.broad[2]))
      + 0.75 * (0.5 + 0.5 * Math.cos(jag - 1.75 + (n.mid[0] - 0.5) * 2.4)) ** 110 + 0.55 * (0.5 + 0.5 * Math.cos(jag - 0.65 + (n.fine[3] - 0.5) * 2.2)) ** 150;
    const feather = (0.5 + 0.5 * Math.cos(3 * jag + (n.mid[0] - 0.5) * 11)) ** 12 * (0.2 + 1.3 * billow);
    const spur = (0.5 + 0.5 * Math.cos(limbs.bough + 1.3)) ** 14 * smooth(0.42, 0.56, 0.6 * n.broad[1] + 0.4 * n.mid[1]);
    const web = (n.broad[1] - 0.5) * 10 + (n.mid[0] - 0.5) * 8 + (n.fine[3] - 0.5) * 3;
    const filament = ((0.5 + 0.5 * Math.cos(11 * (limbs.angle + 0.6 * wound) + web)) ** 14 + (0.5 + 0.5 * Math.cos(19 * (limbs.angle + 0.3 * wound) - web + (n.finer[2] - 0.5) * 4)) ** 20)
      * (0.3 + 1.4 * billow) * (1 - smooth(0.32, 0.7, r));
    const thread = shape.armed * shape.dust * (5.6 * line * (0.55 + 0.9 * billow) + 1.1 * sheet * billow + 0.25 * sheet + 1.3 * feather + 2.2 * spur * billow + 4.8 * filament);
    lanes = mix(lanes, thread * Math.exp(-r / (shape.disc * 3) - height * 1.7) * smooth(0.03, 0.09, r) * rim, shape.leading > 0 ? 1 : shape.beaded);
  }
  return lanes;
}

function narrowLanesAt(p: Vec3, r: number, height: number, outward: number, level: number, n: Noise, shape: Shape): number {
  if (shape.narrowLanes <= 0) return 0;
  const wind = r * 5.5 - Math.atan2(p[2], p[0]) / (2 * Math.PI) + (n.broad[0] - 0.5) * 1.3 + (n.mid[0] - 0.5) * 0.45 + (n.fine[2] - 0.5) * 0.3;
  const lane = (0.5 + 0.5 * Math.cos(wind * 2 * Math.PI)) ** (3 + 22 * smooth(0.3, 0.7, n.mid[1]));
  const branch = (0.5 + 0.5 * Math.cos((wind * 2 + n.broad[1]) * 2 * Math.PI)) ** 14 * smooth(0.55, 0.7, n.broad[2]);
  return shape.narrowLanes * Math.max(lane, 0.6 * branch) * smooth(0.25, 0.55, n.broad[3] + 0.3 * (n.mid[3] - 0.5)) * (0.3 + 1.4 * smooth(0.3, 0.7, n.fine[3])) * smooth(0.05, 0.11, r)
    * (1 + Math.exp(-r / 0.2)) * (1 - 0.5 * smooth(0.45, 0.65, r)) * (1 - smooth(0.72, 0.95, r)) * Math.exp(-height * height) * (1 - 0.85 * smooth(-0.6, 0.3, outward) * smooth(0.55, 0.95, level));
}

function ringMatterAt(p: Vec3, r: number, aloft: number, above: number, apart: number, outward: number, rosy: number, sheet: number, light: DiscLight, n: Noise, shape: Shape) {
  const ring = { thick: 0, glint: 0, lit: shape.lit, stars: [0, 0, 0] };
  const out = r + ((n.mid[0] - 0.5) * 0.11 + (n.fine[3] - 0.5) * 0.03) * shape.wander;
  const band = ringAt(shape.ring, out, shape.haze);
  if (band[0] * shape.ringDust + band[1] * shape.ringYoung > 0) {
    const close = 1 + 2 * shape.fine;
    const grain = sample((Math.atan2(p[2], p[0]) * Math.max(2, Math.round(shape.ringRadius * 22)) * close) / (2 * Math.PI) + (n.fine[0] - 0.5) * 1.4 * shape.fine + n.offset[1], out * 10 * close + (n.mid[1] - 0.5) * 0.3 + n.offset[2], aloft * 70 * (1 - 0.7 * shape.torn * smooth(0.1, 0.4, r)) + (n.finer[0] - 0.5) * 0.5 + n.offset[0]);
    const calm = shape.fine > 0 ? smooth(2.5, 7, apart) : smooth(4, 12, apart);
    const wisp = grain[0] + 0.22 * (n.finer[2] - 0.5);
    const strand = mix(0.4, mix(Math.max(smooth(0.52, 0.62, wisp), 1 - smooth(0, 0.035, Math.abs(wisp - 0.42))), 0.4, calm), smooth(0.03, 0.09, r));
    ring.glint = mix(smooth(0.5, 0.66, grain[1] + 0.35 * (n.finer[0] - 0.5)), 0.25, calm);
    const high = aloft > 0 ? 0.5 + 0.7 * smooth(0.4, 0.7, grain[2]) : 0.35 + 1.8 * smooth(0.52, 0.8, grain[3]);
    const tall = mix(high, 0.8, shape.fine * calm) * shape.tall;
    const far = smooth(shape.ringRadius * FLARE_FROM, shape.ringRadius + shape.ringFade[3] * shape.ringWidth, out);
    const reach = above / (tall * (1 + 1.8 * shape.torn * far));
    ring.thick = shape.ringDust * (band[0] * (0.1 + 3 * strand * strand + 2 * sheet * strand) + (0.7 - 0.45 * shape.fine) * band[1] * strand * strand) * Math.exp(-(reach ** 4)) * smooth(0.02, 0.05, r);
    const clump = smooth(0.45, 0.57, (n.fine[1] + n.finer[3] + grain[2]) / 3);
    ring.thick *= mix(1, (0.02 + 1.4 * clump) * (1 - 0.45 * far), shape.torn * smooth(0.05, 0.4, far)) * (1 + 2 * shape.torn * (1 - far));
    ring.lit *= 1 - 0.75 * shape.torn * (1 - far);
    ring.thick *= 1 - 0.85 * shape.fine * smooth(0.5, 0.95, outward);
    const knot = smooth(0.55, 0.85, grain[1]);
    const pale: Vec3 = [0.74, 0.82, 1];
    const clumps = mix(mix(9 * knot * knot, 0.6, shape.fine * calm) + 5 * light.speck * light.speck, 0.6 + 5 * knot * knot, shape.haze);
    const shone = shape.ringYoung * band[1] * 2.5 * tornYoung(shape.ring, out) * Math.exp(-above * 2.2);
    ring.stars = pale.map((c, i) => shone * (c * (0.08 + 0.7 * light.patchy) + mix(c, ROSE[i] * 3, rosy) * clumps));
    if (shape.torn > 0) {
      const crest = aloft / (shape.thickness * tall) - 1.3;
      const bead = smooth(0.66, 0.78, n.finer[1]) * smooth(0.3, 0.5, far) * (1 - smooth(0.75, 0.95, far));
      pale.forEach((c, i) => { ring.stars[i] += shape.torn * shape.ringYoung * bead * Math.exp(-4 * crest * crest) * 35 * mix(c, ROSE[i] * 1.4, shape.pink * smooth(0.42, 0.52, n.mid[3])); });
    }
  }
  return ring;
}

function beadStringsAt(r: number, jag: number, spread: number, n: Noise, shape: Shape): number[] {
  const clumped = smooth(0.48, 0.64, n.fine[0]);
  const dots = smooth(0.76 - 0.08 * clumped, 0.81 - 0.07 * clumped, n.finer[1]) * smooth(0.44, 0.6, n.finer[2]) * (0.3 + 1.1 * clumped);
  const big = smooth(0.7, 0.78, n.fine[3]) * clumped;
  const gap = 1 - (0.5 + 0.5 * Math.cos(jag - 1.1)) ** 30;
  const red = (0.5 + 0.5 * Math.cos(jag - 0.45)) ** 14 * Math.max(dots, 0.8 * big) * gap * shape.pink;
  const grain = (0.5 + 0.5 * Math.cos(jag - 0.1)) ** 6 * smooth(0.66, 0.75, n.finer[3]) * gap;
  return [0, 1, 2].map((i) => shape.beaded * shape.armed * smooth(0.1, 0.2, r) * spread * (30 * red * [3, 0.07, 0.18][i] + 9 * grain * [0.72, 0.85, 1][i]));
}

function gasCloudAt(p: Vec3, height: number, n: Noise, shape: Shape): number[] {
  const [cx, cz, wide, bright] = shape.cloud;
  const u = (p[0] - cx) / wide + (n.finer[0] - 0.5) * 2.2, v = (p[2] - cz) / wide + (n.finer[2] - 0.5) * 2.2;
  const near = u * u + v * v + height * height * 0.2;
  return [0, 1, 2].map((i) => bright * ([1, 0.015, 0.06][i] * Math.exp(-near * near * 1.6) + [0.22, 0.04, 0.06][i] * Math.exp(-near * 7)) * (0.4 + 1.2 * n.fine[0]));
}

/** matterAt, for a galaxy whose glow gives way to stars near the camera. */
function matter(p: Vec3, apart: number, top: number, g: GalaxyShape, outward: number, level: number): { light: Vec3; dust: Vec3 } {
  const shape = shapeOf(g);
  const r = Math.hypot(p[0], p[2]), rim = 1 - smooth(shape.edge[0], shape.edge[1], r), height = Math.abs(p[1]) / shape.thickness;
  const ragged = shape.leading > 0;
  const ball = bulgeAt(p, r, top, shape).map((c) => c * (ragged ? 0.4 : 1));
  const merged = (apart * apart) / (apart * apart + 0.004);
  const aloft = p[1] - ringLift(shape.ring, p[0], p[2]), above = Math.abs(aloft) / shape.thickness;
  const ringNear = shape.ringDust + shape.ringYoung > 0 && above <= 9 && r > shape.ringRadius - 4 * shape.ringWidth - 0.1
    && r < shape.ringRadius + shape.ringFade[3] * shape.ringWidth + 0.1;
  const wheeled = shape.hoopA[3] + shape.hoopB[3] > 0;
  if ((height > 9 || r > 30 * shape.disc) && !ringNear && !(wheeled && height <= 9)) return { light: ball.map((c) => c * merged) as unknown as Vec3, dust: [0, 0, 0] };

  if (rim <= 0 && !ragged && !wheeled && shape.ringDust + shape.ringYoung <= 0 && shape.cloud[3] <= 0 && (shape.narrowLanes <= 0 || r >= 0.95)) {
    return { light: ball.map((c) => c * merged) as unknown as Vec3, dust: [0, 0, 0] };
  }

  const wound = Math.log(Math.max(r, 0.02) / 0.1) * shape.winding;
  const n = noiseAt(p, apart, wound, shape);
  const limbs = armsAt(p, r, wound, n, shape);
  let disc = discLightAt(r, height, rim, apart, limbs.arm, n, shape);
  const close = 1 - smooth(1.2, 4.5, apart);
  if (ragged) disc = { ...disc, old: [0, 0, 0], fresh: raggedDiscAt(p, r, height, rim, limbs.arm, close, disc.speck, n, shape), faint: 1, knots: 0 };
  const creases = n.fine[2] - 0.5 + 0.75 * (n.finer[0] - 0.5);
  const sheet = 1 - smooth(0, 0.11, Math.abs(creases));
  const billow = smooth(0.48, 0.62, 0.3 * n.mid[2] + 0.35 * n.fine[2] + 0.35 * n.finer[2]);
  const jag = limbs.phase + (n.fine[2] - 0.5) * 0.7 + shape.beaded * ((n.mid[2] - 0.5) * 1.3 + (n.finer[0] - 0.5) * 0.7);
  const lanes = armLanesAt(r, height, rim, wound, jag, sheet, billow, limbs, n, shape) * (ragged ? 0.3 + 0.7 * close : 1);
  const narrow = narrowLanesAt(p, r, height, outward, level, n, shape);
  const rosy = shape.pink * smooth(0.47, 0.57, n.mid[3]);
  const ring = ringMatterAt(p, r, aloft, above, apart, outward, rosy, sheet, disc, n, shape);
  const stars = ring.stars;
  if (ragged) raggedCloudsAt(r, height, rim, limbs.arm, close, n, shape).forEach((c, i) => { stars[i] += c; });
  else if (shape.beaded > 0) beadStringsAt(r, jag, disc.spread, n, shape).forEach((c, i) => { stars[i] += c; });
  if (shape.cloud[3] > 0) gasCloudAt(p, height, n, shape).forEach((c, i) => { stars[i] += c; });
  if (wheeled) wheelAt(p, r, apart, n, shape).forEach((c, i) => { stars[i] += c * Math.exp(-height); });

  const knotted = mix3([0.6, 0.74, 1], [ROSE[0] * 1.5, ROSE[1] * 1.5, ROSE[2] * 1.5], rosy * (1 - shape.beaded));
  const scatter = (ring.lit * ring.thick * (0.45 + 2.2 * ring.glint) * mix(1.5, 0.4, smooth(-0.9, 0.9, aloft / shape.thickness))) / shape.thickness;
  const light = mix3([0.135, 0.095, 0.047], [0.125, 0.089, 0.05], shape.fine).map((c, i) =>
    merged * (((disc.old[i] + disc.fresh[i]) * disc.faint + stars[i] + knotted[i] * disc.knots * 15) / (2 * shape.thickness) + ball[i] + c * scatter)) as unknown as Vec3;
  const reddens = mix3([0.62, 1, 1.6], [0.7, 1, 1.45], shape.fine);
  const dust = (ragged ? [0.9, 1, 1.12] : mix3([0.78, 1, 1.28], [0.74, 1, 1.4], shape.beaded)).map((k, i) => (lanes * k + narrow * [0.55, 1, 1.75][i] + ring.thick * reddens[i]) / shape.thickness) as unknown as Vec3;
  return { light, dust };
}

/** companionAt in galaxy.wgsl.ts. */
function companionAt(g: GalaxyShape, eye: Vec3, ray: Vec3): { light: number[]; clear: number[]; at: number } {
  const { ball, toward, side } = shapeVectors(g), { turn, winding } = shapeOf(g), one = { light: [0, 0, 0], clear: [1, 1, 1], at: -1 };
  const [cx, cy, cz, size] = ball;
  if (size <= 0) return one;
  const along = (cx - eye[0]) * ray[0] + (cy - eye[1]) * ray[1] + (cz - eye[2]) * ray[2];
  const off: Vec3 = [(eye[0] + ray[0] * along - cx) / size, (eye[1] + ray[1] * along - cy) / size, (eye[2] + ray[2] * along - cz) / size];
  const ahead = along / size, red = [0.65, 1, 1.5];
  const ballAlong = (b2: number, t: number) => {
    const q2 = 1 + b2, q = Math.sqrt(q2);
    return (Math.PI / 2 + Math.atan(t / q) + (q * t) / (q2 + t * t)) / (Math.PI * q2 * q);
  };
  if (length(off) < 6) {
    const a: Vec3 = [toward[0], toward[1], toward[2]], s: Vec3 = [side[0], side[1], side[2]];
    const spot: Vec3 = [dot(off, a), dot(off, s), dot(off, cross(a, s))];
    const broad = sample(spot[0] * 0.11 + 0.31, spot[1] * 0.11 + 0.31, spot[2] * 0.11 + 0.31);
    const fine = sample(spot[0] * 0.37 + (broad[1] - 0.5) * 0.2, spot[1] * 0.37 + (broad[2] - 0.5) * 0.2, spot[2] * 0.37 + (broad[3] - 0.5) * 0.2);
    const outer = smooth(0.25, 1.5, length(off));
    const fan = 1 + outer * ((0.3 * spot[0]) / Math.max(length(off), 0.1) + 0.55 * (broad[2] - 0.5) + 0.16 * (fine[2] - 0.5));
    const b = length(off) * Math.max(fan, 0.75);
    if (b < 3.6) {
      const soft = ballAlong(b * b, ahead), core = ballAlong(b * b * 25, ahead * 5), edge = 1 - smooth(1.9, 3.6, b);
      one.light = [1, 0.79, 0.54].map((c, i) => toward[3] * edge * (c * soft * (0.7 + 0.6 * fine[1]) + [1, 0.92, 0.74][i] * 2.2 * core));
      one.at = Math.max(along, 0);
      const torn = 1 - smooth(0, 0.12, Math.abs(fine[0] - 0.5 + 0.6 * (broad[0] - 0.5)));
      const thread = 1 - smooth(0, 0.09, Math.abs(fine[1] - 0.5 + 0.5 * (broad[3] - 0.5)));
      const near = smooth(-1.1, 0.2, spot[0]) * (1 - smooth(1.3, 2.4, b));
      const tau = side[3] * near * mix(0.9 * torn + 0.9 * thread + 1.5 * smooth(0.45, 0.62, broad[1]) * smooth(0.3, 0.7, fine[1] + 0.2), 0.6, smooth(40, 120, ahead))
        * (0.7 + 0.3 * smooth(0.08, 0.5, b)) * smooth(0, 1, ahead);
      one.clear = red.map((k) => Math.exp(-0.5 * tau * k));
      one.light = one.light.map((c, i) => c * Math.exp(-0.7 * tau * red[i]));
    }
  }
  const crossing = -eye[1] / (Math.abs(ray[1]) < 1e-6 ? 1e-6 : ray[1]);
  if (crossing > 0) {
    const x = eye[0] + ray[0] * crossing, z = eye[2] + ray[2] * crossing, r = Math.hypot(x, z), far = Math.hypot(cx, cz);
    if (r > 0.7 && r < far + 0.2) {
      const turned = Math.atan2(z, x) - turn - Math.log(r * 10) * winding;
      const aimed = Math.cos(Math.atan2(cz, cx) - turn - Math.log(far * 10) * winding);
      const broad = sample(x * 1.3, 0.39, z * 1.3), fine = sample(x * 7, 4.2, z * 7);
      const span = smooth(0.1, 0.5, Math.cos(turned) * Math.sign(aimed)) * smooth(0.75, 0.95, r) * (1 - smooth(far - 0.22, far - 0.02, r)) * smooth(0.08, 0.3, Math.abs(ray[1]));
      const phase = 2 * turned + (broad[0] - 0.5) * 0.9 + (fine[0] - 0.5) * 0.5;
      const body = (0.5 + 0.5 * Math.cos(phase - 0.3)) ** 18 * span * (0.4 + 1.2 * smooth(0.35, 0.65, fine[2]));
      const dots = smooth(0.66, 0.76, fine[1]) * (0.5 + 0.5 * Math.cos(phase - 0.5)) ** 20 * span;
      const lane = (0.5 + 0.5 * Math.cos(phase - 1.05)) ** 40 * (0.4 + 1.2 * smooth(0.4, 0.62, broad[2])) * span;
      const dim = red.map((k) => Math.exp(-1.6 * side[3] * lane * k)), before = smooth(-2, 2, (along - crossing) / size);
      one.light = one.light.map((c, i) => c * mix(1, dim[i], before) + toward[3] * ([0.55, 0.66, 0.85][i] * 0.11 * body + [1, 0.12, 0.2][i] * 0.5 * dots) * dim[i]);
      one.clear = one.clear.map((c, i) => c * dim[i]);
      if (one.at < 0 && span > 0) one.at = crossing;
    }
  }
  return one;
}

/** As ringStretch in the shader. */
function ringStretch(g: GalaxyShape, eye: Vec3, ray: Vec3, middle: number, miss: number, flat: number, start: number, end: number, budget: number): number {
  const shape = shapeOf(g), { ring, ringRadius, ringWidth, thickness } = shape;
  if (shape.ringDust <= 0) return 1;
  const tipX = ringLift(ring, ringRadius, 0) / ringRadius, tipZ = ringLift(ring, 0, ringRadius) / ringRadius;
  const inner = ringRadius - 2.5 * ringWidth;
  const length = (y: number, rise: number, half: number, outer: number) => {
    const inverse = 1 / (Math.abs(rise) < 1e-6 ? 1e-6 : rise), a = (-half - y) * inverse, b = (half - y) * inverse;
    const low = Math.max(Math.min(a, b), start), high = Math.min(Math.max(a, b), end);
    const chord = (square: number) => {
      const part = Math.sqrt(Math.max(square - miss, 0) / flat);
      return Math.max(Math.min(high, middle + part) - Math.max(low, middle - part), 0);
    };
    return chord(outer * outer) - chord(inner * Math.abs(inner));
  };
  const wide = ringRadius + Math.max(2.5, shape.ringFade[3] + 1) * ringWidth;
  let steps = length(eye[1] - tipX * eye[0] - tipZ * eye[2], ray[1] - tipX * ray[0] - tipZ * ray[2], 4 * thickness, wide) / 0.022;
  if (shape.fine > 0) steps += length(eye[1], ray[1], 2.5 * thickness, ringRadius + 2.5 * ringWidth) * (1 / 0.009 - 1 / 0.022);
  return Math.max(steps / budget, 1);
}

/** traceGalaxy, from an eye in the galaxy's own axes, with the brightness it has at the distances of the hand-over. */
export function trace(g: GalaxyShape, eye: Vec3, ray: Vec3, maxSteps = 70): Vec3 {
  const { size } = looksOf(g), top = slabTop(g);
  eye = [eye[0] / size, eye[1] / size, eye[2] / size];
  const inverse = 1 / (Math.abs(ray[1]) < 1e-6 ? 1e-6 : ray[1]);
  const a = (-top - eye[1]) * inverse, b = (top - eye[1]) * inverse;
  const flat = Math.max(ray[0] ** 2 + ray[2] ** 2, 1e-9), middle = -(eye[0] * ray[0] + eye[2] * ray[2]) / flat;
  const miss = [eye[0] + ray[0] * middle, eye[2] + ray[2] * middle], half2 = ((shapeOf(g).hoopA[3] > 0 ? 1.44 : 1.1025) - miss[0] ** 2 - miss[1] ** 2) / flat;
  const light = [0, 0, 0], clear = [1, 1, 1];
  const other = companionAt(g, eye, ray), bright = 0.36 * (g.glow ?? 1), wide = Math.sqrt(Math.max(half2, 0));
  const start = Math.max(Math.min(a, b), middle - wide, 0), end = Math.min(Math.max(a, b), middle + wide);
  if (half2 <= 0 || end <= start) return other.light.map((c) => c * bright) as unknown as Vec3;
  let waiting = other.at >= 0;
  const meet = () => {
    waiting = false;
    [0, 1, 2].forEach((i) => { light[i] += clear[i] * other.light[i]; clear[i] *= other.clear[i]; });
  };
  let t = start, steps = 0;
  const stretch = ringStretch(g, eye, ray, middle, miss[0] ** 2 + miss[1] ** 2, flat, start, end, maxSteps);
  const shape = shapeOf(g), closest = -(eye[0] * ray[0] + eye[1] * ray[1] + eye[2] * ray[2]);
  const grow = 5 / maxSteps, at = (s: number): Vec3 => [eye[0] + ray[0] * s, eye[1] + ray[1] * s, eye[2] + ray[2] * s];
  while (t < end && steps < maxSteps * 1.6 && clear[1] > 0.02) {
    const y = eye[1] + ray[1] * t, core = length(at(t));
    let thin = (0.45 * shape.thickness + 0.4 * Math.abs(y)) / Math.max(Math.abs(ray[1]), 0.12);
    let ringed = false;
    const x = eye[0] + ray[0] * t, z = eye[2] + ray[2] * t;
    const off = Math.hypot(x, z) - shape.ringRadius, wide = Math.max(2.5, shape.ringFade[3] + 1) * shape.ringWidth;
    if (shape.ringDust > 0 && off > -2.5 * shape.ringWidth && off < wide) {
      const lift = ringLift(shape.ring, x, z), aloft = y - lift;
      // The plane's slope along the ray, near enough to the shader's.
      const slope = (ringLift(shape.ring, x + ray[0] * 1e-4, z + ray[2] * 1e-4) - lift) / 1e-4;
      if (shape.ring.bend) thin = Math.min(thin, (0.45 * shape.thickness + 0.4 * Math.abs(aloft)) / Math.max(Math.abs(ray[1] - slope), 0.12));
      ringed = Math.abs(aloft) < 4 * shape.thickness;
    }
    const width = Math.min(Math.max(Math.min(thin, 0.05 + 0.3 * core), 3e-3, grow * (t - start) * 0.9), 0.2) * 34 / maxSteps;
    const narrow = shape.fine > 0 && Math.abs(off) < 2.5 * shape.ringWidth && Math.abs(y) < 2.5 * shape.thickness;
    const short = narrow ? 0.009 : 0.022;
    const dt = Math.min(ringed ? (stretch > 1 ? short * stretch : Math.min(width, short)) : width, end - t), here = t + dt * 0.5;
    const spot = at(here), m = matter(spot, here, top, g, (spot[0] * ray[0] + spot[2] * ray[2]) / Math.max(Math.hypot(spot[0], spot[2]), 1e-4), Math.hypot(ray[0], ray[2]));
    if (shape.core > 0 && closest >= t && closest < t + dt) {
      const wide = Math.max(0.006, closest * 0.0015), b = at(closest);
      const shine = shape.core * Math.exp(-(b[0] ** 2 + b[1] ** 2 + b[2] ** 2) / wide ** 2) * (0.000036 / wide ** 2);
      [1, 0.94, 0.86].forEach((c, i) => { light[i] += clear[i] * c * shine; });
    }
    if (waiting && other.at < t + dt) meet();
    [0, 1, 2].forEach((i) => {
      const fade = Math.exp(-m.dust[i] * dt);
      const seen = m.dust[1] * dt < 1e-3 ? dt : (1 - fade) / Math.max(m.dust[i], 1e-6);
      light[i] += clear[i] * m.light[i] * seen;
      clear[i] *= fade;
    });
    t += dt;
    steps += 1;
  }
  if (waiting) meet();
  return [light[0] * bright, light[1] * bright, light[2] * bright];
}

/**
 * The picture of a volume, seen with its axis leaning by this cosine towards the camera. Sampled at (x, y) in galaxy
 * radii, y along the way the axis leans on screen.
 */
export function volumePicture(g: GalaxyShape, face: number, distance: number, x: number, y: number, along = trace): Vec3 {
  const sine = Math.sqrt(1 - face * face);
  const eye: Vec3 = [distance * sine, distance * face, 0];
  const forward = normalize([-eye[0], -eye[1], -eye[2]]);
  const up: Vec3 = [-face, sine, 0], right = cross(forward, up);
  const ray = normalize([0, 1, 2].map((i) => forward[i] + (right[i] * x + up[i] * y) / distance) as unknown as Vec3);
  return along(g, eye, ray);
}

/** The light of a companion's glow alone, its middle at 0. */
export function glow(g: GalaxyShape, eye: Vec3, ray: Vec3): Vec3 {
  return companionAt(g, eye, ray).light.map((c) => c * 0.36 * (g.glow ?? 1)) as unknown as Vec3;
}

/** The arithmetic of galaxyPortrait in web.wgsl.ts, copied. radius: in pixels. face: above 0, the axis towards the viewer. */
export function portraitSprite(
  one: SmallPicture, face: number, radius: number, along: number, high: number, shape?: GalaxyShape, start = 0, toward = 1,
): Vec3 {
  const size = shape ? looksOf(shape).size : 1;
  along /= size;
  high /= size;
  radius *= size;
  const ratio = Math.sqrt(one.thin ** 2 + (1 - one.thin ** 2) * face * face), r = Math.hypot(along, high / ratio);
  const soft = 0.6 / radius, round = Math.sqrt(r * r + soft * soft), width = Math.max(one.middle[1], 1 / radius);
  const core = ((one.middle[0] * one.middle[1] ** 2) / width ** 2) * Math.exp(-round / width);
  const broad = one.body[0] * Math.exp(-round / one.body[1]);
  const lean = Math.sqrt(face * face + 0.0016 + soft * soft), out = Math.hypot(along, high / lean);
  const disc = one.disc[0] * Math.exp(-((out / one.disc[1]) ** 4)) * Math.min(1 / Math.sqrt(lean), 2.5);
  const [at, narrow, dark] = one.ring;
  const steep = Math.hypot(along, high / (lean * lean)) / Math.max(out, 1e-4), wide = Math.max(narrow, steep / radius);
  const near = smooth(-0.3, 0.3, -high / (lean * at));
  const dust = dark * Math.min(1.2 * Math.sqrt(narrow / wide), 1) * Math.exp(-(((out - at) / wide) ** 2)) * mix(mix(1, 0.2, 1 - face), 1, near);
  let tint = mix3(one.inner as Vec3, one.outer as Vec3, smooth(0, 0.5, r));
  let arm = 1, lane = 0, glow = 0;
  const beaded = shape ? looksOf(shape).beaded : 0;
  if (shape && beaded > 0) {
    const [u, v] = [along * Math.cos(start) - ((high * toward) / lean) * Math.sin(start), along * Math.sin(start) + ((high * toward) / lean) * Math.cos(start)];
    const far = Math.hypot(u, v), open = 1 / Math.tan(shape.pitch);
    const angle = far > 1e-4 ? Math.atan2(-v, u) : 0, looks = looksOf(shape);
    const phase = Math.sign(open) * shape.arms * (angle - shape.turn - Math.log(Math.max(far, 0.02) * 10) * open);
    const clear = beaded * smooth(0.04, 0.2, far) * smooth(3.5, 10, (6.28 * far * radius * lean) / (shape.arms * Math.abs(open)));
    const wave = (0.5 + 0.5 * Math.cos(phase - 0.2)) ** 3;
    arm = 1 + 0.7 * clear * (wave / 0.3125 - 1);
    arm += 4 * looks.leading * clear * (Math.max(Math.cos(0.5 * phase), 0) ** 6 - 0.156) * (1 - smooth(0.3, 0.65, far));
    lane = 0.45 * Math.min(1, looks.dust) * clear * (0.5 + 0.5 * Math.cos(phase - 1.2)) ** 16;
    tint = mix3(tint, [0.68, 0.8, 1], 0.6 * clear * wave);
    const bead = clear * smooth(12, 32, radius) * (0.5 + 0.5 * Math.cos(phase - 0.2)) ** 6 * (0.5 + 0.5 * Math.cos(Math.log(Math.max(far, 0.02)) * 23)) ** 3;
    arm += 1.4 * bead;
    if (looks.leading > 0) arm = 1 + 0.5 * (arm - 1);
    tint = mix3(tint, [1, 0.45, 0.66], Math.min(1.1 * bead, 1) * (looks.leading > 0 ? 0.2 : 1));
    if (shape.cloud) {
      const { at: [cx, cz], size: small, light: bright } = shape.cloud, wide = Math.max(small, 0.8 / radius);
      glow = ((0.05 * bright * small * small) / (wide * wide)) * Math.exp(-(((u - cx) / wide) ** 2) - ((v + cz) / wide) ** 2);
    }
  }
  const light = ((core + broad * arm) * ratio ** -one.gain + disc * arm) * (1 - smooth(0.7, 1.15, Math.hypot(along, high)));
  const scaled = light / (0.2126 * tint[0] + 0.7152 * tint[1] + 0.0722 * tint[2]);
  return [0.75, 0.9, 1].map((k, i) => tint[i] * (1 - dust * k) * (1 - lane * [0.6, 0.85, 1][i]) * scaled + glow * [1, 0.15, 0.22][i]) as unknown as Vec3;
}

/**
 * The arithmetic of placeCellGalaxy and shadeCellGalaxy that lays a sprite's picture on the sky. axis: of its two numbers
 * height and turn. right, up: the screen's, at right angles to sight. spot: from the screen's radii to (along, high).
 */
export function spriteView(axis: Vec3, turn: number, sight: Vec3, right: Vec3, up: Vec3) {
  const lean = [dot(axis, right), dot(axis, up)], tilt = Math.hypot(lean[0], lean[1]);
  const way = tilt > 1e-3 ? [lean[0] / tilt, lean[1] / tilt] : [0, 1];
  const side = [0, 1, 2].map((i) => right[i] * way[1] - up[i] * way[0]) as unknown as Vec3;
  const a = turn * 2 * Math.PI, zero: Vec3 = [-Math.sin(a), 0, Math.cos(a)];
  return {
    start: Math.atan2(dot(side, cross(axis, zero)), dot(side, zero)), toward: dot(axis, sight) > 0 ? -1 : 1,
    spot: (x: number, y: number) => [x * way[1] - y * way[0], x * way[0] + y * way[1]],
  };
}

/** ringOwn in web.wgsl.ts, copied: in 32-bit whole numbers. Returns the code, or nothing for no ring galaxy. */
export function ringSlot(own: number): number | undefined {
  const mul = (a: number, b: number) => Math.imul(a, b) >>> 0, add = (a: number, b: number) => (a + b) >>> 0;
  const mixed = (h: number, part: number) => {
    let m = mul((h ^ part) >>> 0, 0x85ebca6b);
    m = mul((m ^ (m >>> 13)) >>> 0, 0xc2b2ae35);
    return (m ^ (m >>> 16)) >>> 0;
  };
  const draw = (state: number) => {
    let t = mul((state ^ (state >>> 15)) >>> 0, (state | 1) >>> 0);
    t = (add(t, mul((t ^ (t >>> 7)) >>> 0, (t | 61) >>> 0)) ^ t) >>> 0;
    return (t ^ (t >>> 14)) >>> 0;
  };
  const seed = mixed(mixed(mixed(0x9e3779b9, WORLD_SEED >>> 0), RING_GALAXY.salt), new Uint32Array(new Float32Array([own]).buffer)[0]);
  const step = 0x6d2b79f5;
  let state = add(seed, step);
  const tier = draw(state);
  if (tier >= Math.ceil((CHANCE.striking + CHANCE.unusual) * 2 ** 32)) return undefined;
  state = add(state, step);
  const which = draw(state);
  state = add(state, step);
  const variant = (tier < Math.ceil(CHANCE.striking * 2 ** 32) ? 2 : 0) + (which >>> 31);
  return RING_CODE + variant * RING_STEPS + (draw(state) >>> (32 - Math.log2(RING_STEPS)));
}

/** The arithmetic of galaxyRing in web.wgsl.ts, copied. radius: in pixels. */
export function ringSprite(g: GalaxyShape, face: number, radius: number, along: number, high: number, start = 0, toward = 1): Vec3 {
  const v = shapeVectors(g), pixel = 0.6 / radius, lean = Math.sqrt(face * face + 0.0016 + pixel * pixel);
  const up = (high * toward) / lean, c = Math.cos(start), s = Math.sin(start);
  const x = along * c - up * s, z = -(along * s + up * c), r = Math.hypot(x, z);
  const light = [0, 0, 0];
  for (const [band, tint, place] of [[v.hoopA, v.tintA, v.placeA], [v.hoopB, v.tintB, v.placeB]]) {
    if (band[3] + tint[3] <= 0) continue;
    const u = x - place[0], w = z - place[1], d = Math.hypot(u, w), inner = Math.max(band[1], pixel), outer = Math.max(band[2], pixel);
    const within = (smooth(band[0] - inner, band[0], d) * (1 - smooth(band[0], band[0] + outer, d)) * (band[1] + band[2])) / (inner + outer);
    [0.62, 0.8, 1].forEach((k, i) => { light[i] += (tint[i] * band[3] + k * tint[3] * 0.8) * within * (1 + (u * place[2] + w * place[3]) / Math.max(d, 1e-4)); });
  }
  const [count, bright, from, curve] = v.spokes;
  if (bright > 0) {
    const angle = (r > 1e-4 ? Math.atan2(z, x) : 0) + curve * Math.log(Math.max(r, 0.05));
    const main = mix(0.2256, (0.5 + 0.5 * Math.cos(count * angle)) ** 6, smooth(3.5, 10, (6.28 * r * radius * lean) / count));
    const span = smooth(from * 0.8, from * 1.3, r) * (1 - smooth(v.hoopA[0] - v.hoopA[1], v.hoopA[0], Math.hypot(x - v.placeA[0], z - v.placeA[1])));
    const shone = bright * (main + 0.12) * span * (1 + (x * v.spokeWay[0] + z * v.spokeWay[1]) / Math.max(r, 1e-4));
    [0.55, 0.58, 0.68].forEach((k, i) => { light[i] += k * shone; });
  }
  const aged = mix3(WARM, [0.8, 0.74, 0.78], smooth(0.15, 0.6, r));
  const flat = 0.7 * Math.exp(-r / v.build[0]) * (1 - smooth(v.more[2], v.more[3], r));
  const [size, haloLight, flatness] = v.glow, bulge = v.build[2], q = 1 / flatness;
  const ratio = Math.sqrt(q * q + (1 - q * q) * face * face), out = Math.hypot(along, high / ratio);
  const ball = (scale: number) => {
    const wide = Math.max(scale, 1 / radius), k = out / wide;
    return ((2 * scale ** 3) / wide ** 2) * Math.sqrt(1 + 1.5708 * k) * Math.exp(-k);
  };
  const round = ((ball(bulge) + haloLight * ball(size)) * 1.5 * q) / (bulge * ratio);
  return [1, 0.692, 0.464].map((k, i) => 0.36 * ((light[i] + aged[i] * flat) / lean + k * (v.warmth[3] > 0 ? v.warmth[i] : 1) * round)) as unknown as Vec3;
}
