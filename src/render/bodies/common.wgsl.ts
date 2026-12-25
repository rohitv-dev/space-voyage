import { wgsl } from 'three/tsl';
import { wgslNumber } from './inputs';
import { SUNLIGHT } from './visible';

/** Where a ray meets the ball, and noise that suits the size of a pixel there. */
export const common = wgsl(/* wgsl */ `
struct Meeting {
  normal: vec3f,
  facing: f32,  // 1 where the surface faces the camera, 0 at the edge
  cover: f32,   // share of the pixel that the ball fills
  grain: f32,   // size of a pixel on the surface
  pixel: f32,   // angle of this pixel
  angle: f32,   // between the ray and the centre of the ball
  miss: f32,    // how closely the ray passes the centre, where, and how far along
  closest: vec3f,
  middle: f32,
}

// Works from angles, which stay exact at any distance.
fn meetBall(ray: vec3f, forward: vec3f, toward: vec3f, ball: vec4f, pixelAngle: f32) -> Meeting {
  var m: Meeting;
  // Pixels near the edge of the picture cover a smaller angle.
  m.pixel = pixelAngle * pow(clamp(dot(ray, forward), 0.05, 1.0), 1.5);
  let sine = length(cross(ray, toward));
  let cosine = dot(ray, toward);
  m.angle = atan2(sine, cosine);
  m.miss = ball.x * sine;
  m.middle = ball.x * cosine;
  m.closest = ray * m.middle - toward * ball.x;
  m.facing = sqrt(max(1.0 - m.miss * m.miss, 0.0));
  m.normal = normalize(m.closest - ray * m.facing);
  m.cover = clamp(0.5 - (m.angle - ball.y) / m.pixel, 0.0, 1.0);
  m.grain = m.pixel * max(m.middle - m.facing, 1e-3) / pow(max(m.facing, 0.02), 0.7);
  return m;
}

// Each octave of noise is turned, so that no grid lines up and shows.
const TURN = mat3x3f(vec3f(0.0, 0.8, 0.6), vec3f(-0.8, 0.36, -0.48), vec3f(-0.6, -0.48, 0.64));

// Noise around 0, with smooth blending between its cells so that no creases show when it is magnified.
// size: that of a pixel, in the units of p. Noise too fine for the pixels fades out, and is not read at all.
fn detail(noise: texture_3d<f32>, s: sampler, p: vec3f, size: f32) -> vec4f {
  let shows = 1.0 - smoothstep(0.015, 0.06, size);
  if (shows <= 0.0) { return vec4f(0.0); }
  let x = p * 64.0 - 0.5;
  let cell = floor(x);
  let f = x - cell;
  let eased = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return (textureSampleLevel(noise, s, (cell + eased + 0.5) / 64.0, 0.0) - 0.5) * shows;
}

// Turns a point about an axis.
fn turnAbout(p: vec3f, axis: vec3f, angle: f32) -> vec3f {
  let c = cos(angle);
  return p * c + cross(axis, p) * sin(angle) + axis * dot(axis, p) * (1.0 - c);
}

// A scattered point on the ball: latitude as given, longitude from a number in 0..1.
fn pointAt(height: f32, longitude: f32) -> vec3f {
  let flat = sqrt(max(1.0 - height * height, 0.0));
  return vec3f(flat * cos(longitude * 6.2831853), height, flat * sin(longitude * 6.2831853));
}

fn hash3(cell: vec3i) -> vec3f {
  var v = bitcast<vec3u>(cell) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3f(v) / 4294967296.0;
}

const SUNLIGHT = ${wgslNumber(SUNLIGHT)};
`);
