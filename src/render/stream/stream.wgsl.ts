import { wgslFn } from 'three/tsl';
import { float } from '../wgslNumber';

/** Points of the stream's path, from the star to the disc. */
export const STREAM_POINTS = 32;

/**
 * The gas that falls from a star onto a disc: a soft thread along a path of points, with knots running down it. Its
 * light is that of the nearest piece alone, so that the joints do not show. points: place from the camera and width, in
 * km, the star's end first; in a second row, the share of each one's light. ball, star: place from the camera and radius, of what hides it.
 */
export const stream = wgslFn(/* wgsl */ `
fn gasStream(points: texture_2d<f32>, ray: vec3f, pixelAngle: f32, ball: vec4f, star: vec4f, time: f32, shows: f32) -> vec4f {
  // How far along the ray anything is in sight.
  var reach = 1e30;
  var solids = array<vec4f, 2>(ball, star);
  for (var i = 0; i < 2; i++) {
    let along = dot(solids[i].xyz, ray);
    let miss = solids[i].xyz - ray * along;
    let inside = solids[i].w * solids[i].w - dot(miss, miss);
    if (inside > 0.0 && along > 0.0) { reach = min(reach, along - sqrt(inside)); }
  }
  var light = vec3f(0.0);
  var most = 0.0;
  var a = textureLoad(points, vec2i(0, 0), 0);
  var lit = textureLoad(points, vec2i(0, 1), 0).x;
  for (var i = 1; i < ${STREAM_POINTS}; i++) {
    let b = textureLoad(points, vec2i(i, 0), 0);
    let near = lit;
    lit = textureLoad(points, vec2i(i, 1), 0).x;
    // Across the ray, where the piece comes nearest to it.
    let start = a.xyz - ray * dot(a.xyz, ray);
    let way = b.xyz - a.xyz;
    let across = way - ray * dot(way, ray);
    let s = clamp(-dot(start, across) / max(dot(across, across), 1e-20), 0.0, 1.0);
    let at = a.xyz + way * s;
    let t = dot(at, ray);
    let width = mix(a.w, b.w, s);
    a = b;
    if (t <= 0.0 || t > reach) { continue; }
    let wide = width / t;
    let thick = max(wide, 1.2 * pixelAngle);
    let off = length(at - ray * t) / t / thick;
    // Thinner than a pixel, it dims.
    let body = exp(-off * off) * sqrt(wide / thick);
    let u = (f32(i - 1) + s) / ${float(STREAM_POINTS - 1)};
    let knots = 0.88 + 0.12 * sin(u * 55.0 - time * 1.8 + 2.0 * sin(u * 17.0 - time * 0.7));
    let glow = body * knots * mix(near, lit, s);
    if (glow > most) {
      most = glow;
      // White where it leaves the star's hot tip, then blue.
      light = glow * mix(vec3f(1.4, 1.5, 1.9), vec3f(0.55, 0.75, 1.5), smoothstep(0.0, 0.35, u));
    }
  }
  return vec4f(light * shows, 0.0);
}`);
