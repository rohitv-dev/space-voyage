/** The arithmetic of galaxy.wgsl.ts, copied, with the real noise, to measure what a volume looks like. */
import { createNoise } from '../src/render/blackhole/noise';
import { cross, dot, length, normalize, type Vec3 } from '../src/space/vec3';
import { BULGE_END, smooth, type GalaxyShape } from '../src/world/galaxyShape';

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
  const a = one(whole), b = one(whole + 1);
  return a.map((v, i) => (mix(v, b[i], t) - 0.5) / Math.sqrt(t * t + (1 - t) * (1 - t)) + 0.5);
}

const swirl = (x: number, y: number, angle: number) => [x * Math.cos(angle) + y * Math.sin(angle), y * Math.cos(angle) - x * Math.sin(angle)];
/** SLANT * v. The WGSL matrix is given column by column. */
const slant = ([x, y, z]: Vec3): Vec3 => [0.36 * x - 0.8 * y + 0.48 * z, 0.48 * x + 0.6 * y + 0.64 * z, -0.8 * x + 0.6 * z];

function matter(p: Vec3, apart: number, top: number, g: GalaxyShape): { light: Vec3; dust: number } {
  const r = Math.hypot(p[0], p[2]), rim = 1 - smooth(0.7, 1.05, r), height = Math.abs(p[1]) / g.thickness;
  const wound = Math.log(Math.max(r, 0.02) / 0.1) / Math.tan(g.pitch);
  const flat = swirl(p[0], p[2], g.turn + wound), lean = swirl(p[0], p[2], g.turn + 0.45 * wound);
  const offset: Vec3 = [g.seed * 0.731, g.seed * 0.417, g.seed * 0.289];
  const broad = sample(flat[0] * 0.9 + offset[0], p[1] * 1.8 + offset[1], flat[1] * 0.9 + offset[2]);
  const mid = sample(
    lean[0] * 3.3 + offset[2] + (broad[1] - 0.5) * 0.25, p[1] * 6.6 + offset[0] + (broad[2] - 0.5) * 0.25, lean[1] * 3.3 + offset[1] + (broad[3] - 0.5) * 0.25,
  );
  const phase = g.arms * (Math.atan2(flat[1], flat[0]) + (broad[0] - 0.5) * 2.2 + (mid[3] - 0.5) * 0.7);
  const arm = (0.5 + 0.5 * Math.cos(phase)) ** 1.6 * smooth(0.18, 0.55, broad[2] + 0.25 * mid[1]);
  const laneAt = (0.5 + 0.5 * Math.cos(phase + 1)) ** 2.5;
  const q = slant([p[0] + (mid[0] - 0.5) * 0.03, p[1] * 1.3 + (mid[1] - 0.5) * 0.03, p[2] + (mid[2] - 0.5) * 0.03]);
  const detail = 0.45 / Math.max(apart, 1e-4);
  const fine = fitting([q[0] * 4 + offset[0], q[1] * 4 + offset[1], q[2] * 4 + offset[2]], detail);
  const turned = slant(q);
  const finer = fitting([turned[0] * 15 + offset[1], turned[1] * 15 + offset[2], turned[2] * 15 + offset[0]], detail);

  const disc = Math.exp(-r / g.disc - height) * rim;
  const bulge = Math.exp(-Math.hypot(r, p[1] * 1.5) / g.bulge) * (1 - smooth(BULGE_END.from, BULGE_END.to, Math.hypot(r / BULGE_END.radius, p[1] / top)));
  const warm: Vec3 = [1, 0.56, 0.32], cream: Vec3 = [1, 0.78, 0.56], blue: Vec3 = [0.36, 0.56, 1];
  const young = smooth(0.08, 0.4, r + 0.1 * arm);
  const old = mix3(warm, [0.8, 0.74, 0.78], smooth(0.15, 0.6, r)).map((c) => c * disc * (0.5 + 0.4 * mid[0]));
  const spread = Math.exp(-r / (g.disc * 2.6) - height * 1.5) * rim;
  const patchy = smooth(0.25, 0.85, 0.55 * mid[1] + 0.45 * fine[0]);
  const fresh = blue.map((c) => c * spread * (arm + 0.1) * patchy * young * 1.15);
  const knots = smooth(0.5, 0.95, 0.62 * finer[1] + 0.38 * fine[3] + 0.12 * (mid[2] - 0.5)) ** 2 * (arm + 0.05) * young * spread;
  const merged = (apart * apart) / (apart * apart + 0.004);
  const tone = mix3(warm, cream, 0.6), knot: Vec3 = [0.6, 0.74, 1];
  const light = [0, 1, 2].map((i) => merged * ((old[i] + fresh[i] + knot[i] * knots * 15) / (2 * g.thickness) + (tone[i] * bulge * 1.5) / g.bulge)) as unknown as Vec3;
  const ragged = fine[2] - 0.5 + 0.75 * (finer[0] - 0.5);
  const torn = 1 - smooth(0, 0.11, Math.abs(ragged));
  const cloud = smooth(0.48, 0.62, 0.3 * mid[2] + 0.35 * fine[2] + 0.35 * finer[2]);
  const dust = (0.03 + 3.6 * laneAt * cloud + 2.7 * cloud * cloud + 1.3 * torn * (0.2 + cloud))
    * Math.exp(-r / (g.disc * 1.9) - height * 1.7) * smooth(0.01, 0.08, r) * rim / g.thickness;
  return { light, dust };
}

/** traceGalaxy, from an eye in the galaxy's own axes, with the brightness it has at the distances of the hand-over. */
export function trace(g: GalaxyShape, eye: Vec3, ray: Vec3, maxSteps = 70): Vec3 {
  const top = Math.max(g.thickness * 6, g.bulge * 3.6);
  const inverse = 1 / (Math.abs(ray[1]) < 1e-6 ? 1e-6 : ray[1]);
  const a = (-top - eye[1]) * inverse, b = (top - eye[1]) * inverse;
  const flat = Math.max(ray[0] ** 2 + ray[2] ** 2, 1e-9), middle = -(eye[0] * ray[0] + eye[2] * ray[2]) / flat;
  const miss = [eye[0] + ray[0] * middle, eye[2] + ray[2] * middle], half2 = (1.1025 - miss[0] ** 2 - miss[1] ** 2) / flat;
  const light = [0, 0, 0], clear = [1, 1, 1];
  if (half2 <= 0) return [0, 0, 0];
  const start = Math.max(Math.min(a, b), middle - Math.sqrt(half2), 0), end = Math.min(Math.max(a, b), middle + Math.sqrt(half2));
  let t = start, steps = 0;
  const grow = 5 / maxSteps, at = (s: number): Vec3 => [eye[0] + ray[0] * s, eye[1] + ray[1] * s, eye[2] + ray[2] * s];
  while (t < end && steps < maxSteps * 1.6 && clear[1] > 0.02) {
    const y = eye[1] + ray[1] * t, core = length(at(t));
    const thin = (0.45 * g.thickness + 0.4 * Math.abs(y)) / Math.max(Math.abs(ray[1]), 0.12);
    const width = Math.min(Math.max(Math.min(thin, 0.05 + 0.3 * core), 3e-3, grow * (t - start) * 0.9), 0.2) * 34 / maxSteps;
    const dt = Math.min(width, end - t), here = t + dt * 0.5;
    const m = matter(at(here), here, top, g);
    [0.78, 1, 1.28].forEach((k, i) => {
      const fade = Math.exp(-m.dust * dt * k);
      const seen = m.dust * dt < 1e-3 ? dt : (1 - fade) / Math.max(m.dust * k, 1e-6);
      light[i] += clear[i] * m.light[i] * seen;
      clear[i] *= fade;
    });
    t += dt;
    steps += 1;
  }
  return [light[0] * 0.36, light[1] * 0.36, light[2] * 0.36];
}

/**
 * The picture of a volume, seen with its axis leaning by this cosine towards the camera. Sampled at (x, y) in galaxy
 * radii, y along the way the axis leans on screen.
 */
export function volumePicture(g: GalaxyShape, face: number, distance: number, x: number, y: number): Vec3 {
  const sine = Math.sqrt(1 - face * face);
  const eye: Vec3 = [distance * sine, distance * face, 0];
  const forward = normalize([-eye[0], -eye[1], -eye[2]]);
  const up: Vec3 = [-face, sine, 0], right = cross(forward, up);
  const ray = normalize([0, 1, 2].map((i) => forward[i] + (right[i] * x + up[i] * y) / distance) as unknown as Vec3);
  return trace(g, eye, ray);
}
export { dot };
