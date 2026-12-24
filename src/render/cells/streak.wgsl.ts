import { wgsl } from 'three/tsl';
import { WIDEST_REACH } from '../../world/brightness';

/** Pixels beyond the edge of the screen at which a light may still show: the widest star reaches that far. */
export const OUTSIDE = Math.ceil(WIDEST_REACH);

/** What the camera sees with, and what a sprite is made of. Shared by everything drawn from cells. */
export const sprite = wgsl(/* wgsl */ `
struct Lookout { right: vec3f, up: vec3f, forward: vec3f, scale: vec2f, size: vec2f }

// spot: middle of the sprite on screen (-1..1), then half its length and width in pixels. A length of 0 hides it.
// light: colour and brightness, then the way its length points. extra: anything else for the shade function.
var<private> spriteLight: vec4f;
var<private> spriteExtra: vec4f;

struct Streak { middle: vec2f, long: f32, angle: f32, seen: bool }

/**
 * Where a light was drawn during one frame. way: from the camera. moved: how far the camera travelled in the frame,
 * in the same unit. Turning leaves no streaks, so looking around stays sharp. longest: in pixels.
 */
fn streakOf(way: vec3f, moved: vec3f, eye: Lookout, longest: f32) -> Streak {
  var out: Streak;
  let z = dot(way, eye.forward);
  let near = 0.02 * length(way);
  if (z < near) { return out; }
  let now = vec2f(dot(way, eye.right), dot(way, eye.up)) / (z * eye.scale);
  // The place it had before. If that was behind the camera, stop where it came into view.
  let step = vec3f(dot(moved, eye.right), dot(moved, eye.up), dot(moved, eye.forward));
  let share = min(1.0, select(1.0, (near - z) / min(step.z, -1e-20), z + step.z < near));
  let then = vec2f(dot(way, eye.right) + step.x * share, dot(way, eye.up) + step.y * share) / ((z + step.z * share) * eye.scale);
  var path = (then - now) * eye.size * 0.5;
  let long = length(path);
  if (long > longest) { path *= longest / long; }
  out.long = 0.5 * min(long, longest);
  out.angle = select(0.0, atan2(path.y, path.x), long > 1e-3);
  out.middle = now + path / eye.size;
  out.seen = all(abs(out.middle) < vec2f(1.0) + 2.0 * (out.long + ${OUTSIDE}.0) / eye.size);
  return out;
}`);
