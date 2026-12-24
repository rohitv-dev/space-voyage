/**
 * The rocky worlds of other stars: molten, bare, desert and ice, lit by their own star's colour. One function, steered
 * by a few numbers (Surface in world/types.ts). The solar system keeps its own shaders.
 */
import { wgsl, wgslFn } from 'three/tsl';
import { craters } from './bodies.wgsl';

const parts = wgsl(/* wgsl */ `
/**
 * The plates of a cracked crust: x is the distance to the nearest crack, in cells, and y a number of the plate's own.
 * The points stay well inside their cells, so that the eight about a pixel are enough: all 27 would cost too much.
 */
fn plates(q: vec3f) -> vec2f {
  let base = vec3i(floor(q - 0.5));
  var first = 9.0;
  var second = 9.0;
  var nearest = vec3f(0.0);
  var next = vec3f(0.0);
  var own = 0.0;
  for (var i = 0; i < 8; i++) {
    let cell = base + vec3i(i & 1, (i >> 1) & 1, (i >> 2) & 1);
    let gap = max(abs(q - vec3f(cell) - 0.5) - 0.25, vec3f(0.0));
    if (dot(gap, gap) >= second) { continue; }
    let h = hash3(cell);
    let away = vec3f(cell) + 0.25 + 0.5 * h - q;
    let far = dot(away, away);
    if (far < first) {
      second = first; next = nearest;
      first = far; nearest = away; own = fract(h.x * 7.3 + h.y * 3.1);
    } else if (far < second) {
      second = far; next = away;
    }
  }
  return vec2f((second - first) / (2.0 * max(length(next - nearest), 1e-4)), own);
}

// Share of a pixel that a line covers, d from its middle. A line thinner than the pixel is as faint as it is thin.
fn lineCover(d: f32, width: f32, grain: f32) -> f32 {
  let soft = max(grain, 1e-6);
  return clamp((width - d) / soft + 0.5, 0.0, 1.0) - clamp((-width - d) / soft + 0.5, 0.0, 1.0);
}

struct Lineae { dark: f32, ridge: f32, slope: vec3f }

/**
 * The long cracks of an ice shell, arcs of circles round the world: how dark, the pale ridge along the middle of the
 * wider ones, and the slopes of the two banks thrown up along each, which catch the light close by.
 */
fn lineae(p: vec3f, seed: vec3f, grain: f32) -> Lineae {
  var dark = 0.0;
  var ridge = 0.0;
  var slope = vec3f(0.0);
  for (var i = 0; i < 38; i++) {
    let k = f32(i);
    let a = fract(seed + k * vec3f(0.8191, 0.6710, 0.5497));
    let b = fract(seed.yzx + k * vec3f(0.3819, 0.2451, 0.7245));
    let axis = normalize(a - 0.5);
    let off = dot(p, axis) - (b.z - 0.5) * 0.9;
    let d = abs(off);
    // Most pixels are near none. No line is wider than this.
    if (d > 0.02 + grain) { continue; }
    // Each runs only part of the way round.
    let run = smoothstep(-0.35, 0.3, dot(p, normalize(b - 0.5)));
    if (run <= 0.0) { continue; }
    // Few are broad, and most are hair thin.
    let width = (0.0009 + 0.0085 * a.x * a.x * a.x) * run;
    let cover = lineCover(d, width, grain);
    dark = max(dark, cover * (0.6 + 0.4 * b.y));
    ridge = max(ridge, lineCover(d, width * 0.28, grain) * step(0.45, a.x));
    let x = off / max(width, 1e-5);
    if (abs(x) < 2.0) {
      let across = axis - p * dot(axis, p);
      slope -= across * sin(x * 4.71) * 0.5 * (1.0 - smoothstep(1.3, 2.0, abs(x))) * smoothstep(1.0, 3.0, width / max(grain, 1e-6));
    }
  }
  return Lineae(dark, ridge, slope);
}

// Placed by the world's seed, as the ray craters are.
fn greatCraters(p: vec3f, seed: vec3f, grain: f32, slant: f32, sun: vec3f, lumps: vec3f) -> Relief {
  var sum = Relief(vec3f(0.0), 1.0, 0.0);
  let high = dot(p, sun);
  let level = sun - p * high;
  let flatness = max(length(level), 1e-4);
  for (var i = 0; i < 14; i++) {
    let k = f32(i);
    let spot = fract(seed.zxy * 5.71 + k * vec3f(0.8191, 0.6710, 0.5497));
    let n = normalize(spot - 0.5 + vec3f(0.0, 0.0, 1e-3));
    let size = 0.05 + 0.13 * fract(k * 0.618 + seed.x) * fract(k * 0.618 + seed.x);
    if (dot(p, n) < 1.0 - 2.0 * size * size) { continue; }
    let away = p - n;
    let v = (away - p * dot(away, p)) / size;
    let one = crater(v, level / flatness, max(high, 0.0) / flatness, size, size / grain, 1.5 * slant / size,
      0.25 + 0.5 * fract(k * 0.414 + seed.y), 0.0, fract(spot * 31.7), lumps, 0.0);
    // Deeper than their size would have it, so that they read.
    sum = addRelief(sum, Relief(one.slope * 2.2, one.sunlit, 0.0));
  }
  return sum;
}

// Light of molten rock, from dull red to yellow.
fn lava(heat: f32) -> vec3f {
  let red = mix(vec3f(0.16, 0.006, 0.0), vec3f(1.1, 0.16, 0.008), smoothstep(0.0, 0.55, heat));
  return mix(red, vec3f(2.4, 0.95, 0.16), smoothstep(0.55, 1.0, heat));
}
`, [craters]);

/**
 * starlight: its colour. look: x heat, y ice, z open water under the star, w dunes. more: x thin air, y craters,
 * z pale plains, w long cracks. ball.w: 1 if the world faces its star, which then stands over x.
 */
export const world = wgslFn(/* wgsl */ `
fn worldLight(
  noise: texture_3d<f32>, s: sampler, ray: vec3f, forward: vec3f, toward: vec3f, sun: vec3f, colour: vec3f, seed: vec3f,
  ball: vec4f, pixelAngle: f32, groundDetail: vec2f, starlight: vec3f, look: vec4f, more: vec4f, rough: f32,
) -> vec4f {
  let m = meetBall(ray, forward, toward, ball, pixelAngle);
  let air = more.x;
  let dusty = step(0.5, look.w);
  let airTone = mix(vec3f(0.62, 0.72, 0.9), vec3f(0.92, 0.7, 0.5), dusty) * starlight;
  // The thin line of air beyond the edge.
  var beyond = vec3f(0.0);
  if (air > 0.0 && m.middle > 0.0) {
    let pixel = m.pixel * m.middle;
    let height = max(m.miss - 1.0, 0.0);
    let thick = 0.0035;
    let wide = max(thick, 0.7 * pixel);
    let fade = 1.0 - smoothstep(0.014, 0.03 + 3.0 * pixel, height);
    let day = smoothstep(-0.12, 0.35, dot(m.closest, sun) / max(m.miss, 1e-4));
    // Brighter with the star ahead.
    let ahead = pow(max(dot(ray, sun), 0.0), 6.0);
    beyond = airTone * air * day * fade * thick / wide * exp(-height / wide) * (0.3 + 0.9 * ahead);
  }
  if (m.cover <= 0.0) { return vec4f(beyond * ball.z, 0.0); }

  let p = m.normal;
  let g = m.grain;
  let locked = ball.w;
  let heat = look.x;
  let bend = detail(noise, s, p * 0.6 + seed, 0.6 * g);
  let q = TURN * p + bend.xyz * 0.14;
  let broad = detail(noise, s, q * 0.8 + seed.yzx, 0.8 * g);
  let middling = detail(noise, s, q * 3.1 + seed.zxy, 3.1 * g);
  let r = TURN * q;
  let f1 = detail(noise, s, r * 11.0 + seed, 11.0 * g);
  let t = TURN * p;
  let f2 = detail(noise, s, t * 41.0 + seed.yxz, 41.0 * g);
  let f3 = detail(noise, s, TURN * t * 150.0 + seed.zyx, 150.0 * g);
  let f4 = detail(noise, s, t * 520.0 + seed, 520.0 * g);
  let slant = g / pow(max(m.facing, 0.02), 0.3);
  // Cracks and shores are bent by this, so that none runs straight.
  let torn = p + bend.xyz * 0.12 + middling.xyz * 0.06 + f1.xyz * 0.022 + f2.xyz * 0.006;

  // Rock and dust: tones that flow into each other, mottled down to the finest.
  let mottle = 1.0 + 0.5 * broad.x + 0.45 * middling.x + 0.4 * f1.y + 0.45 * f2.y + 0.35 * f3.y + 0.33 * f4.y;
  // Blown dust evens out the ground of a desert.
  var surface = colour * clamp(mix(mottle, 1.0, 0.55 * look.w), 0.55, 1.5);
  surface *= vec3f(1.0 + 0.2 * broad.z, 1.0, 1.0 - 0.2 * broad.z);
  let dry = look.w;
  // Smooth plains of old lava, with true shores: dark ones, or pale on some worlds. Not in deserts.
  var plains = 0.0;
  if (dry < 1.0) {
    let level = broad.y + 0.3 * middling.z + 0.1 * f1.z + 0.05 * f2.z + 0.025 * f3.z - 0.03;
    plains = smoothstep(-0.004 - g, 0.004 + g, level) * (1.0 - dry);
    let flat = mix(colour * 0.55, vec3f(0.58, 0.52, 0.44), more.z) * (1.0 + 0.3 * middling.y + 0.2 * f2.y + 0.15 * f3.y);
    surface = mix(surface, flat, plains);
  }

  // Deserts: soft pale basins, and long dunes drawn out by the wind in fields.
  var dunes = 0.0;
  var banks = vec3f(0.0);
  if (dry > 0.0) {
    let basin = smoothstep(-0.05, 0.16, broad.y + 0.3 * middling.z);
    surface = mix(surface, vec3f(0.74, 0.55, 0.36) * (1.0 + 0.3 * f2.y + 0.25 * f3.y), basin * 0.75 * dry);
    dunes = dry * smoothstep(-0.07, 0.04, broad.w + 0.4 * middling.w);
    // Ridge after ridge across the wind, forking and fading as noise bends them, each with a steep side and a gentle one.
    let across = p.y * 60.0 + bend.y * 4.0 + middling.x * 2.5 + f1.x * 0.6 + f2.x * 0.1;
    let wave = 6.2831853 * across;
    let shows = 1.0 - smoothstep(0.08, 0.25, 62.0 * slant);
    let ridge = dunes * shows * clamp(0.75 + 4.0 * f1.z + 3.0 * f2.z, 0.0, 1.2);
    surface *= 1.0 + 0.24 * ridge * (sin(wave) + 0.35 * cos(2.0 * wave)) + 0.45 * dunes * detail(noise, s, (p + bend.xyz * 0.22) * vec3f(1.6, 17.0, 1.6) + seed.zyx, 17.0 * g).x;
    let north = vec3f(0.0, 1.0, 0.0) - p * p.y;
    banks = north * ridge * 0.4 * (cos(wave) + 0.5 * cos(2.0 * wave));
  }

  // Ice: beyond a line round the night side, or about the poles.
  var frozen = 0.0;
  var smoothness = 0.0;
  if (look.y > 0.0) {
    let cold = select(abs(p.y), -p.x, locked > 0.5) + 0.6 * middling.z + 0.4 * f1.z + 0.25 * f2.z + 0.15 * f3.z;
    let edge = select(1.0 - look.y, 1.0 - 2.0 * look.y, locked > 0.5);
    frozen = select(smoothstep(edge - 0.02 - g, edge + 0.02 + g, cold), 1.0, look.y >= 0.999);
    // Nearly one pale tone, a little warmer here and there.
    var ice = mix(vec3f(0.78, 0.78, 0.78), vec3f(0.68, 0.60, 0.53), smoothstep(-0.12, 0.22, broad.w + 0.5 * middling.x) * 0.7);
    ice *= clamp(1.0 + 0.2 * middling.w + 0.2 * f1.y + 0.25 * f2.x + 0.22 * f3.x + 0.2 * f4.x, 0.75, 1.2);
    surface = mix(surface, ice * (colour * 0.25 + 0.82), frozen);
    if (more.w > 0.0 && frozen > 0.0) {
      // Hardly bent: these cracks run far.
      let lines = lineae(p + bend.xyz * 0.06 + middling.xyz * 0.01 + f2.xyz * 0.003, seed, 0.7 * slant);
      surface = mix(surface, vec3f(0.24, 0.13, 0.09), lines.dark * more.w * frozen);
      surface = mix(surface, vec3f(0.84, 0.80, 0.74), lines.ridge * 0.85 * more.w * frozen);
      banks += lines.slope * more.w * frozen;
      // Close by, the shell is broken into ever smaller plates.
      for (var i = 0; i < 2; i++) {
        let freq = select(14.0, 55.0, i == 1);
        let near = 1.0 - smoothstep(0.06, 0.2, slant * freq);
        if (near <= 0.0) { continue; }
        let cell = plates(torn * freq + seed * f32(3 + 5 * i));
        let crack = lineCover(cell.x, 0.025, slant * freq) * clamp(0.6 + 4.0 * f2.y + 3.0 * f1.x, 0.0, 1.0);
        surface *= 1.0 + near * more.w * frozen * (0.14 * (cell.y - 0.5) - 0.3 * crack);
      }
    }
  }

  // Open water under the star, with floes adrift towards its shore.
  var water = 0.0;
  if (look.z > 0.0) {
    let shore = p.x + 0.35 * middling.x + 0.2 * f1.x + 0.12 * f2.x + 0.08 * f3.x - (1.0 - look.z);
    water = smoothstep(-0.004 - g, 0.004 + g, shore);
    // Broken ice about the water.
    let pack = (1.0 - smoothstep(0.0, 0.11, abs(shore + 0.01))) * max(frozen, 0.35);
    var floes = 0.0;
    if (pack > 0.0) {
      let freq = 17.0;
      let cell = plates(torn * freq + seed * 9.0);
      let gaps = mix(lineCover(cell.x, 0.07, slant * freq), 0.2, smoothstep(0.12, 0.4, slant * freq));
      let drift = smoothstep(0.25, 0.75, cell.y + 7.0 * (-shore) + 2.0 * f1.w);
      floes = pack * drift * (1.0 - gaps);
    }
    var sea = vec3f(0.035, 0.075, 0.12) * (1.0 + 0.7 * middling.y + 0.4 * f1.y);
    sea += vec3f(0.02, 0.07, 0.07) * (1.0 - smoothstep(0.0, 0.06, shore));
    surface = mix(surface, sea, water);
    surface = mix(surface, vec3f(0.74, 0.76, 0.75) * (1.0 + 0.4 * f2.x + 0.3 * f3.x), floes);
    water *= 1.0 - floes;
    frozen *= 1.0 - water;
    smoothness = water;
  }

  // Molten rock: seas of lava with rafts of crust, and a crust cracked into plates, hottest under the star.
  var glow = vec3f(0.0);
  if (heat > 0.0) {
    let under = mix(1.0, smoothstep(-0.9, 0.95, p.x), 0.65 * locked);
    let hot = heat * under;
    let level = broad.y + 0.55 * middling.z + 0.25 * f1.z + 0.13 * f2.z + 0.07 * f3.z + 0.2 * max(hot - 0.45, 0.0) - 0.17;
    let soft = 0.004 + 1.5 * g;
    let molten = smoothstep(-soft, soft, level) * smoothstep(0.45, 0.7, heat);
    // Where cracks are open at all: everywhere on the hottest, in a few regions elsewhere.
    let broken = smoothstep(-0.05, 0.03, middling.y + 0.6 * broad.z + 0.35 * f1.y + 0.3 * (hot - 0.62));
    var cracks = 0.0;
    var halo = 0.0;
    for (var i = 0; i < 2; i++) {
      let freq = select(6.5, 23.0, i == 1);
      let cell = plates(torn * freq + seed * f32(7 + 4 * i));
      let width = (0.008 + 0.05 * hot * clamp(0.5 + 5.0 * f1.x + 3.0 * f2.x, 0.0, 1.6)) * select(1.0, 0.7, i == 1);
      let far = smoothstep(0.12, 0.45, slant * freq);
      let strength = select(1.0, 0.7 * hot, i == 1);
      cracks = max(cracks, mix(lineCover(cell.x, width, slant * freq), 2.4 * width, far) * strength);
      halo = max(halo, mix(exp(-cell.x / (width * 4.0 + 0.02)), 4.0 * width, far) * strength);
    }
    let open = broken * smoothstep(0.02, 0.25, hot);
    let flicker = clamp(0.6 + 2.5 * f1.w + 2.0 * f2.w + 1.6 * f3.w, 0.25, 1.15);
    glow = lava(hot * flicker) * cracks * open + lava(0.3 * hot) * halo * open * 0.45;
    // The sea is brightest along its shore, and carries plates of dark crust.
    let rafts = smoothstep(0.0, 0.035, f1.y + 0.8 * f2.x + 0.5 * f3.x + 0.3 * f4.x + 0.5 * middling.x);
    let shore = 1.0 - smoothstep(0.0, 0.035, level);
    let melt = lava(hot * clamp(0.45 + 2.0 * middling.w + 1.5 * f2.w + 1.2 * f3.w + 0.35 * shore, 0.15, 0.95)) * 0.75 * (1.0 - 0.82 * rafts * (1.0 - shore));
    glow = mix(glow, melt, molten);
    surface *= 1.0 - 0.6 * molten;
    smoothness = max(smoothness, molten);
  }

  // Craters, worn and few, and none where there is water or melt.
  let cratered = more.y * (1.0 - smoothness) * (1.0 - 0.85 * plains);
  var dents = Relief(vec3f(0.0), 1.0, 0.0);
  if (cratered > 0.0) {
    dents = allCraters(noise, s, p, seed, g, slant, vec2f(0.45, 1.0), groundDetail.y, sun, f1.xyz, f2.xyz, f3.xyz);
  }
  // On bare rock, a few great worn craters that are seen from afar.
  if (cratered >= 0.45 && dot(p, sun) > -0.1) {
    dents = addRelief(dents, greatCraters(p, seed, g, slant, sun, f1.xyz));
  }
  surface *= 1.0 + min(dents.bright, 0.6) * cratered;

  // Relief: the slope of a height towards the sun, from a second read a little that way.
  let high = dot(p, sun);
  let level = sun - p * high;
  let sunward = level / max(length(level), 1e-4);
  var steep = 0.0;
  let bumps = groundDetail.x * (0.45 + rough) * (1.0 - smoothness) * (1.0 - 0.3 * frozen) * (1.0 - 0.7 * plains) * (1.0 - 0.65 * dunes);
  if (bumps > 0.0 && high > -0.1) {
    let reach = 0.025;
    let nudge = TURN * sunward * reach;
    let turned = TURN * nudge;
    // From hills down to grain.
    var rise = 0.6 * (detail(noise, s, q * 3.1 + seed.zxy + TURN * sunward * reach, 3.1 * g).w - middling.w)
      + 0.7 * (detail(noise, s, r * 11.0 + seed + nudge, 11.0 * g).w - f1.w)
      + 0.8 * (detail(noise, s, t * 41.0 + seed.yxz + nudge, 41.0 * g).w - f2.w)
      + detail(noise, s, TURN * t * 150.0 + seed.zyx + turned, 150.0 * g).w - f3.w
      + detail(noise, s, t * 520.0 + seed + nudge, 520.0 * g).w - f4.w;
    let low = 0.05 + max(high, 0.0);
    steep = bumps * 0.065 / reach * rise * min(low / 0.3, 1.0);
    steep /= 1.0 + abs(steep) / (2.0 * low);
  }
  let tilted = normalize(p - (dents.slope * cratered + sunward * steep + banks));
  let soft = 0.03 + 0.12 * air;
  let day = max((dot(tilted, sun) + soft) / (1.0 + soft), 0.0) * smoothstep(-0.10 - 0.1 * air, 0.10, high)
    * mix(1.0, dents.sunlit, cratered);
  // Where the light grazes the ice, its shade turns cooler.
  let cool = mix(vec3f(1.0), mix(vec3f(0.66, 0.86, 1.22), vec3f(1.0), smoothstep(0.0, 0.65, high)), frozen);
  var light = surface * starlight * cool * (day * SUNLIGHT + 0.0015) * mix(0.72, 1.0, smoothstep(0.0, 0.5, m.facing));

  // The star in the water.
  if (water > 0.0) {
    let between = sun - ray;
    let glint = pow(max(dot(p, between / max(length(between), 1e-4)), 0.0), 60.0);
    light += starlight * glint * 0.05 * water * smoothstep(0.0, 0.2, high);
  }
  // More air lies in front of the surface near the edge.
  if (air > 0.0) {
    let haze = air * (1.0 - exp(-0.09 / (m.facing + 0.07))) * 0.8;
    light = mix(light, airTone * SUNLIGHT * 0.42 * smoothstep(-0.12, 0.45, high), haze);
  }
  // Twilight: the air lights the ground a little on, past where the star has set.
  light += surface * airTone * air * 0.15 * smoothstep(-0.3, 0.25, high);
  light += glow;
  return vec4f(mix(beyond, light, m.cover), m.cover) * ball.z;
}`, [parts]);
