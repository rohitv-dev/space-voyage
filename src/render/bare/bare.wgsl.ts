import { wgsl, wgslFn } from 'three/tsl';
import { FADE_OUT, GLOW, POINT, TINT } from '../../world/brightness';
import { lensing } from '../blackhole/lensing.wgsl';
import { common, starLooks } from '../bodies/bodies.wgsl';
import { BALL_DARKENING } from '../bodies/visible';
import { nucleusLight } from '../galaxy/nucleus.wgsl';
import { lensMap, LENS_SIZE, skyAngle } from '../sky/sky.wgsl';
import { COLUMNS, FACE_SCALE, FACES, NEAR_FACE, ROWS } from './atlas';

const float = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value));
const vector = (value: readonly number[]) => `vec3f(${value.map(float).join(', ')})`;
const range = (value: readonly number[]) => value.map(float).join(', ');

/** The atlas in a direction. */
const atlasLight = wgsl(/* wgsl */ `
fn atlasLight(atlas: texture_2d<f32>, s: sampler, d: vec3f) -> vec3f {
  var rights = array<vec3f, 6>(${FACES.map((face) => vector(face.right)).join(', ')});
  var ups = array<vec3f, 6>(${FACES.map((face) => vector(face.up)).join(', ')});
  let a = abs(d);
  var face = select(5, 4, d.z > 0.0);
  var ahead = a.z;
  if (a.x >= a.y && a.x >= a.z) { face = select(1, 0, d.x > 0.0); ahead = a.x; }
  else if (a.y >= a.z) { face = select(3, 2, d.y > 0.0); ahead = a.y; }
  let spot = vec2f(dot(d, rights[face]), -dot(d, ups[face])) / (ahead * ${float(FACE_SCALE)}) * 0.5 + 0.5;
  let cell = vec2f(f32(face % ${COLUMNS}), f32(face / ${COLUMNS}));
  return textureSampleLevel(atlas, s, (cell + spot) / vec2f(${COLUMNS}.0, ${ROWS}.0), 0.0).rgb;
}`);

/** One pixel of the six views of the nucleus from the camera (atlas.ts, NEAR_FACE). core: as nucleusUniforms. x, y, z: the axes it is along. */
export const nucleusSky = wgslFn(/* wgsl */ `
fn nucleusSky(pixel: vec2f, core: vec4f, coreDisc: vec4f, coreAside: vec4f, x: vec3f, y: vec3f, z: vec3f) -> vec4f {
  var forwards = array<vec3f, 6>(${FACES.map((face) => vector(face.forward)).join(', ')});
  var rights = array<vec3f, 6>(${FACES.map((face) => vector(face.right)).join(', ')});
  var ups = array<vec3f, 6>(${FACES.map((face) => vector(face.up)).join(', ')});
  let at = (pixel + 0.5) / ${float(NEAR_FACE)};
  let cell = vec2i(at);
  let face = cell.y * ${COLUMNS} + cell.x;
  let spot = (fract(at) * 2.0 - 1.0) * ${float(FACE_SCALE)};
  let d = normalize(forwards[face] + rights[face] * spot.x - ups[face] * spot.y);
  return vec4f(nucleusLight(core.xyz, vec3f(dot(d, x), dot(d, y), dot(d, z)), core.w, coreDisc, coreAside), 1.0);
}`, [nucleusLight]);

/** The mean light of the whole sky, from points spread evenly over it. */
export const skyMean = wgslFn(/* wgsl */ `
fn skyMean(atlas: texture_2d<f32>, s: sampler) -> vec4f {
  var sum = vec3f(0.0);
  for (var i = 0; i < 4096; i++) {
    let y = 1.0 - (f32(i) + 0.5) / 2048.0;
    let turn = f32(i) * 2.39996323;
    let flat = sqrt(max(1.0 - y * y, 0.0));
    sum += atlasLight(atlas, s, vec3f(flat * cos(turn), y, flat * sin(turn)));
  }
  return vec4f(sum / 4096.0, 1.0);
}`, [atlasLight]);

/**
 * The smooth light near the ring is that of countless stars. They are given as points fixed on the sky, so the bending
 * itself draws each into a thin arc, longer the nearer it lies to the line through the hole, and twice over.
 */
const skyGrain = wgsl(/* wgsl */ `
fn skyHash(cell: vec3i) -> vec4f {
  var v = bitcast<vec3u>(cell) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec4f(vec4u(v, v.x * 2654435761u + v.y) >> vec4u(8u)) / 16777216.0;
}

// Points in cubes of side cell, cut by the sphere of the sky. d, radial, turning: the ray's direction and the two
// ways across it on the sky. size: a star's radius. wide: what a pixel spans each way. The mean is 1.
fn starGrain(d: vec3f, radial: vec3f, turning: vec3f, cell: f32, size: f32, wide: vec2f) -> vec3f {
  let most = 0.5 * cell;
  let wanted = sqrt(size * size + wide * wide);
  let spread = min(wanted, vec2f(most));
  let p = d / cell;
  let first = vec3i(floor(p - 0.5));
  var sum = vec3f(0.0);
  for (var i = 0; i < 8; i++) {
    let at = first + vec3i(i & 1, (i >> 1) & 1, i >> 2);
    let h = skyHash(at);
    let off = (vec3f(at) + h.xyz - p) * cell;
    let q = vec3f(dot(off, radial) / spread.x, dot(off, turning) / spread.y, dot(off, d) / size);
    let near = max(1.0 - dot(q, q), 0.0);
    // Many faint ones and a few bright, one in five of them blue. The tints average to white.
    let tint = select(vec3f(1.05, 0.99, 0.94), vec3f(0.8, 1.04, 1.24), fract(h.w * 37.0) > 0.8);
    sum += tint * (3.0 * h.w * h.w * near * near);
  }
  let mean = 0.957 * size * spread.x * spread.y / (cell * cell * cell);
  // Too fine for the pixels: the mean alone, or it would shimmer.
  return mix(sum / mean, vec3f(1.0), smoothstep(most, 1.6 * most, max(wanted.x, wanted.y)));
}

// Slow unevenness, about 1 on average.
fn skyPatches(d: vec3f) -> f32 {
  let x = d / 0.022;
  let cell = vec3i(floor(x));
  let f = x - floor(x);
  let w = f * f * (3.0 - 2.0 * f);
  var sum = 0.0;
  for (var i = 0; i < 8; i++) {
    let c = vec3i(i & 1, (i >> 1) & 1, i >> 2);
    let k = select(1.0 - w, w, c == vec3i(1));
    sum += skyHash(cell + c).w * k.x * k.y * k.z;
  }
  return 0.55 + 0.95 * sum;
}`);

/**
 * The star beside a small hole, seen along d, the way that a pixel's light came from: its light, to lay over the sky
 * there, and how much of the sky it hides. foot: where that light's straight path passes the hole, so that the star is
 * seen where it is though not far off. star: place from the hole and radius, in horizon radii. width: how much of the
 * sky the pixel spans. Its surface and glow are those of BodiesLayer, which draws it from further off.
 */
const companionLight = wgsl(/* wgsl */ `
fn companionLight(
  noise: texture_3d<f32>, s: sampler, d: vec3f, foot: vec3f, star: vec4f, colour: vec3f, seed: vec4f,
  x: vec3f, y: vec3f, z: vec3f, width: f32, face: f32,
) -> vec4f {
  let to = star.xyz - foot;
  let far = length(to);
  let distance = far / star.w;
  let m = meetBall(d, d, to / far, vec4f(distance, asin(min(1.0 / distance, 1.0)), 1.0, 0.0), width);
  let air = starAir(m.angle, distance, colour) * starGas(colour, face);
  if (m.cover <= 0.0) { return vec4f(air, 0.0); }
  let p = vec3f(dot(m.normal, x), dot(m.normal, y), dot(m.normal, z));
  let light = starFace(noise, s, p, m.facing, m.grain, colour, seed.xyz, seed.w, face);
  return vec4f(mix(air, light, m.cover), m.cover);
}`, [common, starLooks]);

/**
 * The sky around a bare hole, bent, with the lensed stars over it. eye: from the hole, in horizon radii. Returns light
 * and how much of the glow may show: none inside the shadow. Under full presence it instead blends over what is there.
 * ball: a neutron star's radius in horizon radii, 0 for a hole. glow: its surface's light. resolved: how much of it is
 * drawn here rather than as a point.
 */
export const lensPicture = wgslFn(/* wgsl */ `
fn lensPicture(
  lut: texture_2d<f32>, lutSampler: sampler, atlas: texture_2d<f32>, atlasSampler: sampler, mean: vec4f, stars: vec4f,
  eye: vec3f, direction: vec3f, pixelAngle: f32, presence: f32, nucleus: texture_2d<f32>, nucleusSampler: sampler, core: vec4f,
  x: vec3f, y: vec3f, z: vec3f, ball: f32, glow: vec3f, resolved: f32,
  noise: texture_3d<f32>, noiseSampler: sampler, companion: vec4f, companionColour: vec3f, companionSeed: vec4f,
  companionX: vec3f, companionY: vec3f, companionZ: vec3f, companionFace: f32, rimLight: vec3f, spin: vec4f, spot: vec4f,
) -> vec4f {
  let rc = length(eye);
  let outward = eye / rc;
  let side = cross(outward, direction);
  let sine = length(side);
  var across = normalize(cross(outward, select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(outward.x) > 0.9)));
  if (sine > 1e-6) { across = cross(side, outward) / sine; }
  // Seen from the hole's direction.
  let seen = atan2(sine, -dot(outward, direction));
  let half = 0.6 * pixelAngle;
  let low = skyAngle(lut, lutSampler, max(seen - half, 0.0), rc);
  let high = skyAngle(lut, lutSampler, min(seen + half, 3.14159265), rc);
  var light = vec3f(0.0);
  var cover = 0.0;
  var hidden = 0.0; // of that, by the companion
  // How far from the hole the light's path passes: that of the ray as it left the camera.
  let impact = sin(seen) * rc / sqrt(1.0 - 1.0 / rc);
  if (low > -1e8 && abs(high - low) < 0.003) {
    let source = 0.5 * (low + high);
    let d = sin(source) * across - cos(source) * outward;
    light = atlasLight(atlas, atlasSampler, d);
    if (core.w > 0.0) { light += atlasLight(nucleus, nucleusSampler, d) * nucleusGrain(core.xyz, vec3f(dot(d, x), dot(d, y), dot(d, z))); }
    cover = 1.0;
    // How far the lens draws things out along the ring.
    let stretched = abs(sin(seen)) / max(abs(sin(source)), 1e-4);
    let grain = smoothstep(1.3, 4.0, stretched);
    if (grain > 0.0) {
      let radial = cos(source) * across + sin(source) * outward;
      let turning = cross(outward, across);
      let wide = 1.2 * pixelAngle * vec2f(abs(high - low) / (2.0 * half), 1.0 / stretched);
      let grains = 0.68 + 0.3 * starGrain(d, radial, turning, 0.006, 0.0018, wide)
        + 0.18 * starGrain(d, radial, turning, 0.016, 0.0042, wide);
      light *= mix(vec3f(1.0), grains * skyPatches(d), grain);
    }
    if (companion.w > 0.0) {
      let radial = cos(source) * across + sin(source) * outward;
      let turning = cross(outward, across);
      // A pixel spans more of the sky the more the lens shrinks it there, each way by itself.
      let way = normalize(companion.xyz);
      let part = vec2f(dot(way - d, radial), dot(way - d, turning));
      let spans = vec2f(abs(high - low) / (2.0 * half), min(1.0 / stretched, 100.0));
      let width = pixelAngle * clamp(length(part * spans) / max(length(part), 1e-6), 0.05, 100.0);
      let foot = impact * (sin(source) * outward + cos(source) * across);
      let c = companionLight(noise, noiseSampler, d, foot, companion, companionColour, companionSeed, companionX, companionY, companionZ, width, companionFace);
      light = light * (1.0 - c.a) + c.rgb;
      hidden = c.a;
    }
  } else if (high > -1e8) {
    // Near the critical ray one pixel holds much sky: average exact rays across it, and past that take the sky's mean.
    var before = low;
    for (var i = 0; i < 32; i++) {
      let source = skyAngle(lut, lutSampler, clamp(seen + half * ((f32(i) + 0.5) / 16.0 - 1.0), 0.0, 3.14159265), rc);
      if (source > -1e8) {
        // From a swallowed neighbour the gap is endless, which is right: it is at the very edge.
        let blur = smoothstep(0.005, 0.04, abs(source - before));
        let d = sin(source) * across - cos(source) * outward;
        var one = mix(atlasLight(atlas, atlasSampler, d), mean.rgb, blur);
        if (companion.w > 0.0) {
          let foot = impact * (sin(source) * outward + cos(source) * across);
          let width = clamp(abs(source - before), pixelAngle * 0.05, 0.05);
          let c = companionLight(noise, noiseSampler, d, foot, companion, companionColour, companionSeed, companionX, companionY, companionZ, width, companionFace);
          one = one * (1.0 - c.a) + c.rgb;
          hidden += c.a / 32.0;
        }
        light += one / 32.0;
        if (core.w > 0.0) { light += atlasLight(nucleus, nucleusSampler, d) / 32.0; }
        cover += 1.0 / 32.0;
      }
      before = source;
    }
  }
  light += stars.rgb * (cover - hidden);
  // While fading in, the shadow is far smaller than a pixel.
  var picture = vec4f(light * presence, select(presence, cover, presence >= 1.0));
  if (ball > 0.0) {
    // The ray that grazes the surface has this impact, and is seen this far from the middle (physics/ball.ts).
    let edge = ball / sqrt(1.0 - 1.0 / ball);
    let rim = asin(min(edge * sqrt(1.0 - 1.0 / rc) / rc, 1.0));
    // All behind is hidden. The edge is soft over one pixel.
    let share = clamp(0.5 + (rim - seen) / pixelAngle, 0.0, 1.0) * resolved;
    if (share > 0.0) {
      // The sine of the angle at which the light left the surface, from the ray's impact.
      let slant = min(rc * sin(min(seen, rim)) / (sqrt(1.0 - 1.0 / rc) * edge), 1.0);
      let facing = sqrt(1.0 - slant * slant);
      var surface = mix(rimLight, glow, pow(facing, ${float(BALL_DARKENING)}));
      // The point of the surface that the light left, bent round (surfaceAngleByImpact in physics/ball.ts). Straight
      // on, where the path's own numbers run out, the angle grows as the impact.
      let b = min(slant * edge, 0.99999 * edge);
      let path = lightPath(lut, lutSampler, max(b, 0.3));
      let round = angleAt(lut, lutSampler, path, 1.0 / ball) - angleAt(lut, lutSampler, path, 1.0 / rc);
      let angle = mix(b * (1.0 / ball - 1.0 / rc), round, smoothstep(0.3, 0.6, b));
      // In the star's own axes, which turn.
      let p = turnAbout(cos(angle) * outward + sin(angle) * across, spin.xyz, -spin.w);
      // The crust: fine and faint. A pixel spans more of the surface the more it slants.
      let g = pixelAngle * rc / (edge * max(facing, 0.15));
      // detail has 64 cells to each unit of its point.
      let coarse = detail(noise, noiseSampler, p * 0.17 + 0.3, 0.17 * g);
      let fine = detail(noise, noiseSampler, TURN * p * 0.45 + coarse.xyz * 0.03, 0.45 * g);
      let finest = detail(noise, noiseSampler, TURN * TURN * p * 1.1 + 0.7, 1.1 * g);
      surface *= 1.0 + 0.3 * coarse.w + 0.35 * fine.x + 0.25 * finest.y;
      // Two broad warm spots near the magnetic poles, not quite opposite. spot.w: 0 for none.
      if (spot.w > 0.0) {
        let other = normalize(-spot.xyz + 0.35 * cross(spin.xyz, spot.xyz));
        let warm = smoothstep(0.62, 1.0, dot(p, spot.xyz) + 0.25 * coarse.x) + 0.75 * smoothstep(0.72, 1.0, dot(p, other) + 0.25 * coarse.y);
        surface = mix(surface, vec3f(1.5, 0.95, 0.5) * (0.15 + 0.85 * facing), spot.w * min(warm, 1.0));
      }
      // Its glow is held down.
      picture = mix(picture, vec4f(surface * presence, 0.4 * presence), share);
    }
  }
  return picture;
}`, [skyAngle, atlasLight, lensing, skyGrain, nucleusLight, companionLight, common]);

const starLight = wgsl('var<private> homeStarLight: vec4f;');

/**
 * Places one image of one of a home's stars, as placeStar does, but with the light, width, colour and fade of
 * placeCellStar, which it equals where the hole bends nothing. star: light-years from the hole, and luminosity.
 * look: heat, and how far it is seen.
 */
export const placeHomeStar = wgslFn(/* wgsl */ `
fn placeHomeStar(
  lens: texture_2d<f32>, lensSampler: sampler, star: vec4f, look: vec4f, second: f32, eye: vec3f, unit: f32,
  right: vec3f, up: vec3f, forward: vec3f, scale: vec2f, density: f32, gain: f32,
) -> vec4f {
  let nothing = vec4f(0.0);
  let away = star.xyz - eye * unit;
  let d = length(away);
  let edge = 1.0 - smoothstep(${range(FADE_OUT)}, d / look.y);
  if (edge <= 0.0) { return nothing; }
  let straight = away / d;
  let rc = length(eye);
  let hole = -eye / rc;
  let side = straight - hole * dot(hole, straight);
  let sine = max(length(side), 1e-7);
  let angle = atan2(sine, dot(hole, straight));
  let bends = d > 0.5 * rc * unit;
  if (second > 0.5 && !bends) { return nothing; }
  let truth = select(angle, -angle, second > 0.5);
  var seen = angle;
  var radial = 1.0;
  if (bends) {
    let row = lensRow(truth, rc);
    let step = 3.0 / ${LENS_SIZE}.0;
    seen = truth + textureSampleLevel(lens, lensSampler, vec2f(row, 0.5), 0.0).x;
    let before = textureSampleLevel(lens, lensSampler, vec2f(row - step, 0.5), 0.0).x;
    let after = textureSampleLevel(lens, lensSampler, vec2f(row + step, 0.5), 0.0).x;
    let span = 2.0 * step * asinh(3.14159265 / lensScale(rc)) * sqrt(truth * truth + lensScale(rc) * lensScale(rc));
    radial = clamp(1.0 + (after - before) / (2.0 * span), 0.0, 4.0);
  }
  let around = side / sine * select(1.0, -1.0, second > 0.5);
  let ray = cos(seen) * hole + sin(seen) * around;
  let z = dot(ray, forward);
  if (z < 0.05) { return nothing; }
  let spot = vec2f(dot(ray, right), dot(ray, up)) / (z * scale);
  if (any(abs(spot) > vec2f(1.03))) { return nothing; }
  let tangential = min(abs(sin(seen)) / sine, 40.0);
  // The lens gathers more of its light. Capped, so a perfect alignment cannot flash. Behind the camera, see placeStar.
  let behind = 1.0 - second * smoothstep(2.4, 2.9, angle);
  let gathered = min(tangential * radial, 12.0) * behind;
  let light = min(${float(GLOW.scale)} * pow(star.w * gain * gathered / (d * d), ${float(GLOW.power)}), ${float(GLOW.most)}) * edge;
  let sharp = ${float(POINT.width)} + ${float(POINT.grow)} * smoothstep(${range(POINT.from)}, light)
    + ${float(POINT.bloom)} * log2(max(light / ${float(POINT.knee)}, 1.0));
  let spread = light * density * 0.5 / (sharp * sharp);
  if (spread < 0.0015) { return nothing; }
  // Only what the lens stretches is wider than a point, and draws into arcs: much longer close to the ring.
  let drawn = 0.62 * max(tangential - 1.0, 0.0);
  let stretch = drawn + 0.9 * max(tangential - 3.0, 0.0);
  let squeeze = 0.42 * max(radial - 1.0, 0.0);
  // No longer than this, as the arcs are drawn straight, and a longer one would leave the ring's curve.
  let along = min(sqrt(sharp * sharp + stretch * stretch), 26.0);
  // The lens shows more of a star as it draws it out, so a longer arc is not as much fainter as it is longer.
  let usual = min(sqrt(sharp * sharp + drawn * drawn), 16.0);
  let more = pow(along / usual, 0.55);
  let thick = sqrt(sharp * sharp + squeeze * squeeze);
  let heat = look.x;
  var tint = mix(${vector(TINT.orange)}, ${vector(TINT.white)}, smoothstep(${range(TINT.toWhite)}, heat));
  tint = mix(tint, ${vector(TINT.blue)}, smoothstep(${range(TINT.toBlue)}, heat));
  let tangent = cross(ray, around * cos(seen) - hole * sin(seen));
  let slope = vec2f(dot(tangent, right), dot(tangent, up)) - vec2f(dot(ray, right), dot(ray, up)) / z * dot(tangent, forward);
  // Its light spreads along the arc.
  homeStarLight = vec4f(tint * spread * more * sharp * sharp / (along * thick), atan2(slope.y, slope.x));
  return vec4f(spot, along, thick);
}`, [lensMap, starLight]);

export const readHomeStarLight = wgslFn('fn readHomeStarLight() -> vec4f { return homeStarLight; }', [starLight]);
