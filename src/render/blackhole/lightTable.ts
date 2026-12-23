import { FloatType, type Data3DTexture, type StorageTexture, type WebGPURenderer } from 'three/webgpu';
import { Fn, globalId, textureStore, uvec2, wgslFn } from 'three/tsl';
import { TABLE_HEIGHT, TABLE_MIN_W, TABLE_WIDTH } from '../../physics/table';
import { TABLE_LOG_RANGE } from '../../physics/schwarzschild';
import { storageTexture } from '../textures';

/** What every pass needs to bend light and draw clouds of gas or dust. */
export interface Lens { readonly table: StorageTexture; readonly noise: Data3DTexture }

/**
 * GPU version of physics/table.ts. Channels: angle at u, final angle, u at angle, closest approach.
 * See physics/schwarzschild.ts for the maths and the row coordinates.
 */
const lightTableTexel = wgslFn(/* wgsl */ `
fn lightTableTexel(id: vec2u) -> vec4f {
  const HALF = ${TABLE_WIDTH / 2}u;
  const STEPS = 64;
  let scatter = id.x < HALF;
  let w = max(${TABLE_MIN_W}, f32(id.x % HALF) / f32(HALF - 1u));
  let exponent = ${TABLE_LOG_RANGE} * w * w;
  let eps = exp(-exponent);
  // 1 - eps, without losing precision when eps is close to 1.
  let rest = select(1.0 - eps, exponent * (1.0 - 0.5 * exponent), exponent < 1e-3);
  let y = f32(id.y) / f32(${TABLE_HEIGHT - 1});

  var apsis = 1.0;
  var k: f32; var a = 0.0; var c = 0.0; var t0: f32; var t1: f32; var tEnd: f32;
  let e2 = select((4.0 / 27.0) / rest, (4.0 / 27.0) * rest, scatter);
  let excess = (4.0 / 27.0) * eps / rest;
  if (scatter) {
    let beta = (2.0 / 3.0) * asin(sqrt(min(eps, 1.0)));
    let sinHalf = sin(beta * 0.5);
    apsis = 2.0 / 3.0 - ((2.0 / 3.0) * sinHalf * sinHalf + sin(beta) / sqrt(3.0));
    if (eps > 0.5) {
      apsis = sqrt(e2);
      for (var i = 0; i < 24; i++) { apsis = sqrt(e2 / (1.0 - apsis)); }
      a = 2.0 - 3.0 * apsis;
    } else {
      a = 3.0 * ((2.0 / 3.0) * sinHalf * sinHalf + sin(beta) / sqrt(3.0));
    }
    c = 3.0 * apsis - 1.0;
    k = sqrt(a / max(c, 0.1));
    t0 = asinh((1.0 - y) / k); t1 = asinh(1.0 / k); tEnd = 0.0;
  } else {
    k = sqrt(excess);
    // asinh(-x) loses precision in 32 bits, so use the odd symmetry.
    t0 = -asinh(2.0 / 3.0 / k);
    t1 = sign(y - 2.0 / 3.0) * asinh(abs(y - 2.0 / 3.0) / k);
    tEnd = asinh(1.0 / 3.0 / k);
  }

  // Simpson's rule, for the angle at u and for the final angle.
  var sums = vec2f(0.0);
  var middleSum = 0.0; // angle at the photon sphere, for captured paths
  let from2 = select(vec2f(t0), vec2f(t0, tEnd), scatter);
  let to2 = select(vec2f(t1, tEnd), vec2f(t1), scatter);
  let h2 = (to2 - from2) / f32(STEPS);
  for (var i = 0; i <= STEPS; i++) {
    let t = from2 + h2 * f32(i);
    let x = k * sinh(t);
    let x2 = x * x;
    var f: vec2f;
    if (scatter) { f = 2.0 * k * cosh(t) / sqrt(a + c * x2 - apsis * x2 * x2); }
    else { f = k * cosh(t) / sqrt(excess + x2 * (x + 1.0)); }
    let weight = select(select(2.0, 4.0, i % 2 == 1), 1.0, i == 0 || i == STEPS);
    sums += f * weight;
    let tm = t0 * (1.0 - f32(i) / f32(STEPS));
    let xm = k * sinh(tm);
    middleSum += weight * k * cosh(tm) / sqrt(excess + xm * xm * (xm + 1.0));
  }
  let angles = sums * h2 / 3.0;
  let middle = middleSum * (0.0 - t0) / f32(STEPS) / 3.0;

  // u at angle y * end. Start where errors cannot grow: closest approach for escaping paths,
  // the photon sphere (u = 2/3) for captured ones.
  var p = select(vec2f(2.0 / 3.0, sqrt(excess)), vec2f(apsis, 0.0), scatter);
  let h = select(y * angles.y - middle, (1.0 - y) * angles.y, scatter) / f32(STEPS);
  for (var i = 0; i < STEPS; i++) {
    let k1 = vec2f(p.y, 1.5 * p.x * p.x - p.x);
    let p2 = p + 0.5 * h * k1; let k2 = vec2f(p2.y, 1.5 * p2.x * p2.x - p2.x);
    let p3 = p + 0.5 * h * k2; let k3 = vec2f(p3.y, 1.5 * p3.x * p3.x - p3.x);
    let p4 = p + h * k3;       let k4 = vec2f(p4.y, 1.5 * p4.x * p4.x - p4.x);
    p += h / 6.0 * (k1 + 2.0 * k2 + 2.0 * k3 + k4);
  }
  return vec4f(angles.x, angles.y, p.x, apsis);
}`);

export function createLightTable(renderer: WebGPURenderer): StorageTexture {
  const table = storageTexture(TABLE_WIDTH, TABLE_HEIGHT, FloatType);
  const fill = Fn(() => {
    textureStore(table, uvec2(globalId.xy), lightTableTexel({ id: globalId.xy }));
  })().compute([TABLE_WIDTH / 8, TABLE_HEIGHT / 8, 1], [8, 8]);
  renderer.compute(fill);
  return table;
}
