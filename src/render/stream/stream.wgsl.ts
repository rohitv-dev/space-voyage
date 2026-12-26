import { wgslFn } from 'three/tsl';
import { float } from '../wgslNumber';

/** Points of the stream's path, from the star to the disc. */
export const STREAM_POINTS = 48;

/**
 * The gas that falls from a star onto a disc: a soft, clumpy stream along a path of points, its clumps running down it.
 * Its light is that of the nearest piece alone, so that the joints do not show. points: place from the camera and width, in
 * km, the star's end first; in a second row, the share of each one's light. ball, star: place from the camera and radius, of what hides it.
 */
export const stream = wgslFn(/* wgsl */ `
fn gasStream(points: texture_2d<f32>, noise: texture_3d<f32>, s: sampler, ray: vec3f, pixelAngle: f32, ball: vec4f, star: vec4f, time: f32, shows: f32) -> vec4f {
  // How far along the ray anything is in sight.
  var reach = 1e30;
  var solids = array<vec4f, 2>(ball, star);
  for (var i = 0; i < 2; i++) {
    let along = dot(solids[i].xyz, ray);
    let miss = solids[i].xyz - ray * along;
    let inside = solids[i].w * solids[i].w - dot(miss, miss);
    if (inside > 0.0 && along > 0.0) { reach = min(reach, along - sqrt(inside)); }
  }
  var most = 0.0;
  var reached = 0.0;
  var across2 = vec3f(0.0);
  var a = textureLoad(points, vec2i(0, 0), 0);
  var lit = textureLoad(points, vec2i(0, 1), 0).x;
  for (var i = 1; i < ${STREAM_POINTS}; i++) {
    let b = textureLoad(points, vec2i(i, 0), 0);
    let near = lit;
    lit = textureLoad(points, vec2i(i, 1), 0).x;
    // Where the piece comes nearest to the ray: as seen, if both its ends are ahead, or a piece that comes towards the
    // camera would be cut into teeth.
    let start = a.xyz - ray * dot(a.xyz, ray);
    let way = b.xyz - a.xyz;
    let across = way - ray * dot(way, ray);
    var q = clamp(-dot(start, across) / max(dot(across, across), 1e-20), 0.0, 1.0);
    let near0 = dot(a.xyz, ray);
    let near1 = dot(b.xyz, ray);
    if (near0 > 0.0 && near1 > 0.0) {
      let head = a.xyz / near0 - ray;
      let on = b.xyz / near1 - ray - head;
      let u = clamp(-dot(head, on) / max(dot(on, on), 1e-20), 0.0, 1.0);
      q = u * near0 / max(u * near0 + (1.0 - u) * near1, 1e-20);
    }
    let at = a.xyz + way * q;
    let t = dot(at, ray);
    let width = mix(a.w, b.w, q);
    a = b;
    if (t <= 0.0 || t > reach) { continue; }
    let wide = width / t;
    let thick = max(wide, 1.2 * pixelAngle);
    let off = length(at - ray * t) / t / thick;
    // Thinner than a pixel, it dims.
    let glow = exp(-off * off * 0.8) * sqrt(wide / thick) * mix(near, lit, q);
    if (glow > most) {
      most = glow;
      reached = (f32(i - 1) + q) / ${float(STREAM_POINTS - 1)};
      across2 = (at - ray * t) / (t * thick);
    }
  }
  if (most < 1e-4) { return vec4f(0.0); }
  // Clumps that run down it, and ragged edges. The drift comes round with time, so that nothing jumps.
  let drift = time * 3.0 / 62.831853;
  let broad = textureSampleLevel(noise, s, vec3f(reached * 1.3 - drift, 0.2, 0.7) + across2 * 0.025, 0.0);
  let fine = textureSampleLevel(noise, s, vec3f(reached * 3.0 - 2.0 * drift, 0.6, 0.1) + across2 * 0.05, 0.0);
  let clumps = (0.45 + 1.1 * smoothstep(0.3, 0.7, broad.x)) * (0.7 + 0.6 * smoothstep(0.3, 0.7, fine.y));
  // It is lost in the disc's rim.
  let ends = (1.0 - smoothstep(0.93, 1.0, reached)) * (0.22 + 0.78 * smoothstep(0.05, 0.5, reached));
  // The star's gold where it leaves it, then white, and blue as it heats near the disc.
  let warm = mix(vec3f(1.2, 0.5, 0.14), vec3f(1.1, 0.9, 0.85), smoothstep(0.1, 0.5, reached));
  let colour = mix(warm, vec3f(0.5, 0.75, 1.6), smoothstep(0.45, 0.9, reached));
  return vec4f(colour * (0.9 * most * clumps * ends * shows), 0.0);
}`);
