import { wgslFn } from 'three/tsl';
import { wgslNumber } from '../bodies/inputs';
import { STARLIGHT } from '../bodies/visible';

/** Distance between two crests, and how far out they are seen, in distances between the two stars. */
const WAVE = 1.1, REACH = 9;

/**
 * Gravitational waves drawn as two spiral arms in the plane of an orbit, an illustration. eye: from the middle of the
 * orbit, in distances between the two stars. star: the way to one of them, normal: the orbit's pole.
 */
export const ripples = wgslFn(/* wgsl */ `
fn pairRipples(ray: vec3f, pixelAngle: f32, eye: vec3f, star: vec3f, normal: vec3f, shows: f32) -> vec4f {
  let steep = dot(ray, normal);
  let t = -dot(eye, normal) / select(steep, 1e-6, abs(steep) < 1e-6);
  if (t <= 0.0) { return vec4f(0.0); }
  let p = eye + ray * t;
  let r = length(p);
  if (r >= ${wgslNumber(REACH)}) { return vec4f(0.0); }
  // Gone before the crests come closer than pixels, and as the plane is seen edge-on.
  let foot = t * pixelAngle / max(abs(steep), 1e-3);
  let clear = (1.0 - smoothstep(${wgslNumber(WAVE / 14)}, ${wgslNumber(WAVE / 5)}, foot)) * smoothstep(0.08, 0.4, abs(steep));
  // Nor close before the camera, where one arm would be a wash across the edge of the picture.
  let near = smoothstep(0.3, 0.9, t / max(length(eye), 1e-3));
  // Twice the angle on from the star, the way it goes round. The crests move outwards as it does.
  let x = dot(p, star);
  let y = dot(p, cross(normal, star));
  let twice = vec2f(x * x - y * y, 2.0 * x * y) / max(x * x + y * y, 1e-12);
  let turn = ${wgslNumber((2 * Math.PI) / WAVE)} * r;
  // Not below 0, which rounding could give and pow cannot take.
  let wave = max(0.5 + 0.5 * (twice.x * cos(turn) - twice.y * sin(turn)), 0.0);
  let fade = smoothstep(0.6, 1.5, r) * exp(-r / 4.5) * (1.0 - smoothstep(${wgslNumber(REACH * 0.6)}, ${wgslNumber(REACH)}, r));
  let light = vec3f(0.24, 0.07, 0.55) * pow(wave, 9.0) * fade * clear * near * shows;
  return vec4f(light * ${wgslNumber(0.028 * STARLIGHT)}, 0.0);
}`);
