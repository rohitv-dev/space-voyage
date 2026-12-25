import { wgsl, wgslFn } from 'three/tsl';
import { DAPHNIS_HALF, KEELER, LEVELS, RINGS, SATURN_KM, TABLE, TEXEL, WAVE } from '../../world/saturnRings';
import { ringParts } from '../bodies/gas.wgsl';
import { SUNLIGHT } from '../bodies/visible';

const km = (value: number) => value.toFixed(3);
const HALF = `vec3f(${DAPHNIS_HALF.map(km).join(', ')})`;
/** The highest anything on the rings reaches, and the furthest from the gap's middle that its waves are seen. */
const PEAK = 1.33;
const HIGHEST = WAVE.height * PEAK + 0.1, BAND = KEELER.half + 16;

/**
 * Everything is measured in km from the camera, along axes of its own: x out from Saturn under the camera, y to the
 * north pole, z on round the orbit. 32 bits cannot hold metres at 136,505 km, so a distance from the gap's middle is
 * never found as radius minus radius: the CPU gives the camera's own (d0), and the rest follows from the small steps.
 * eye: height over the rings, distance from Saturn's axis, that less the gap's, and how far ahead of the moon.
 */
// waveAt below is copied as wave and edgeWave in world/saturnRings.ts, which alone are tested: change both together.
const parts = wgsl(/* wgsl */ `
const GAP = ${km(KEELER.middle)};
const HALF_GAP = ${km(KEELER.half)};

// The wave Daphnis raises, this far down its run: x the edge's shift into the gap, y the height of the crest.
fn waveAt(down: f32) -> vec2f {
  if (down <= 0.0 || down >= ${km(WAVE.ends * WAVE.length)}) { return vec2f(0.0); }
  let size = smoothstep(0.0, ${km(WAVE.rises)}, down) * exp(-down / ${km(WAVE.fades * WAVE.length)})
    * (1.0 - smoothstep(${km((WAVE.ends - 1) * WAVE.length)}, ${km(WAVE.ends * WAVE.length)}, down));
  let phase = 6.2831853 * down / ${km(WAVE.length)} - ${km(WAVE.first)};
  let crest = pow(0.5 + 0.5 * cos(phase - ${km(WAVE.lean)} * sin(phase)), ${km(WAVE.sharp)});
  return vec2f(${km(WAVE.shift)} * size * (crest - 0.3), ${km(WAVE.height)} * size * crest);
}

// The crests are heaped into peaks of very different height, so their shadows end in long tips. side: -1 inner, 1 outer.
fn ragged(along: f32, side: f32) -> f32 {
  let x = along / 8.0;
  let n = i32(floor(x));
  var sum = 0.25;
  for (var i = -1; i <= 1; i++) {
    let h = hash3(vec3i(n + i, i32(side) + 7, 0));
    let u = (x - (f32(n + i) + 0.2 + 0.6 * h.x)) / (0.19 + 0.15 * h.z);
    sum += (0.2 + 1.1 * h.y * h.y) * exp(-u * u);
  }
  return min(sum, ${km(PEAK)});
}

// A point of the plane, from the camera's foot: x how far from the gap's middle, y how far ahead of the moon.
fn placeOf(p: vec2f, eye: vec4f) -> vec2f {
  let x = eye.y + p.x;
  let r = length(vec2f(x, p.y));
  let d = (eye.z * (2.0 * GAP + eye.z) + 2.0 * eye.y * p.x + dot(p, p)) / (r + GAP);
  var angle = eye.w + atan2(p.y, x);
  angle -= 6.2831853 * round(angle / 6.2831853);
  return vec2f(d, angle * GAP);
}

// How high the sheet stands there: nothing at an edge of the gap, then quickly up to the crest, and down again.
fn sheetHeight(at: vec2f) -> f32 {
  let inner = waveAt(at.y);
  let outer = waveAt(-at.y);
  let a = max(-HALF_GAP + inner.x - at.x, 0.0) / 3.0;
  let b = max(at.x - HALF_GAP + outer.x, 0.0) / 3.0;
  return inner.y * a * exp(1.0 - a) * ragged(at.y, -1.0) + outer.y * b * exp(1.0 - b) * ragged(at.y, 1.0);
}

// The table's row for one width, between its two nearest entries.
fn ringRow(table: texture_2d<f32>, x: f32, level: i32) -> vec4f {
  let at = x / f32(1 << u32(level)) - 0.5;
  let i = i32(floor(at));
  let last = (${TABLE} >> u32(level)) - 1;
  var a = vec4f(0.0); var b = vec4f(0.0);
  if (i >= 0 && i <= last) { a = textureLoad(table, vec2i(i, level), 0); }
  if (i + 1 >= 0 && i + 1 <= last) { b = textureLoad(table, vec2i(i + 1, level), 0); }
  return mix(a, b, at - f32(i));
}

// The average over a width of the rings, in km: colour times what is hidden, and what is hidden. past: km beyond the gap's middle.
fn ringAverage(table: texture_2d<f32>, past: f32, width: f32) -> vec4f {
  let x = (past + ${km(KEELER.middle - RINGS.from)}) / ${TEXEL.toFixed(6)};
  let level = clamp(log2(width / ${TEXEL.toFixed(6)}), 0.0, ${LEVELS - 1}.0);
  let low = i32(level);
  return mix(ringRow(table, x, low), ringRow(table, x, min(low + 1, ${LEVELS - 1})), level - f32(low));
}

// Lines finer than the table holds, around 0. Each size fades to its average as it nears the width of a pixel.
fn fineLines(d: f32, width: f32) -> f32 {
  var sum = 0.0;
  var size = 23.0;
  // Down to some 50 m, for the camera close over the sheet.
  for (var i = 0; i < 9; i++) {
    let shows = 1.0 - smoothstep(0.3, 0.9, width / size);
    if (shows <= 0.0) { break; }
    let x = d / size;
    let n = i32(floor(x));
    let f = x - floor(x);
    let value = mix(hash3(vec3i(n, i, 5)).x, hash3(vec3i(n + 1, i, 5)).x, f * f * (3.0 - 2.0 * f));
    sum += (value - 0.5) * shows * select(0.5, 0.34, i > 1);
    size *= 0.45;
  }
  return sum;
}

// How near to the Sun's middle a ray towards it passes the moon: the share of its light left there.
fn moonShade(p: vec3f, moon: vec3f, sun: vec3f) -> f32 {
  let way = moon - p;
  let along = dot(way, sun);
  if (along <= 0.0) { return 1.0; }
  let across = (way - sun * along) * vec3f(1.0, ${km(DAPHNIS_HALF[0] / DAPHNIS_HALF[1])}, 1.0);
  let soft = 0.2 + 0.004 * along;
  return smoothstep(${km(DAPHNIS_HALF[0])} - soft, ${km(DAPHNIS_HALF[0])} + soft, length(across));
}

// Sunlight left at a point of the sheet by the crests: each edge's crest is a thin ridge the light must pass over.
fn crestShade(at: vec2f, height: f32, sunOut: f32, sunAlong: f32, rise: f32, width: f32) -> f32 {
  if (abs(sunOut) < 0.05) { return 1.0; }
  var light = 1.0;
  for (var side = -1.0; side < 2.0; side += 2.0) {
    var far = 0.0;
    var crest = vec2f(0.0);
    for (var i = 0; i < 3; i++) {
      crest = waveAt(-side * (at.y + far * sunAlong));
      far = (side * (HALF_GAP - crest.x + 3.0) - at.x) / sunOut;
      if (far <= 0.0 || far > 220.0) { break; }
    }
    if (far <= 0.0 || far > 220.0) { continue; }
    crest = waveAt(-side * (at.y + far * sunAlong));
    crest.y *= ragged(at.y + far * sunAlong, side);
    let soft = 0.08 + 0.002 * far + width * rise;
    let over = crest.y - height - far * rise;
    // No shadow from a crest where there is none.
    light = min(light, 1.0 - smoothstep(-soft, soft, over) * smoothstep(0.02, 0.2, crest.y) * smoothstep(0.0, 4.0, far));
  }
  return light;
}

// Where a ray first meets the raised sheet, or below 0 if it meets none. The waves stand towards the sunlit side,
// side 1 for north and -1 for south, and heights are counted that way.
fn meetWaves(ray: vec3f, eye: vec4f, moon: vec3f, side: f32) -> f32 {
  let h = eye.x * side;
  let climb = ray.y * side;
  if (length(moon) > 2500.0) { return -1.0; }
  var begin = 0.0;
  var finish = 1500.0;
  if (abs(climb) > 1e-6) {
    let a = -h / climb;
    let b = (${km(HIGHEST)} - h) / climb;
    begin = max(min(a, b), 0.0);
    finish = min(max(a, b), begin + 1500.0);
  } else if (h < 0.0 || h > ${km(HIGHEST)}) { return -1.0; }
  if (finish <= begin) { return -1.0; }
  let first = placeOf(ray.xz * begin, eye).x;
  let mid = placeOf(ray.xz * mix(begin, finish, 0.5), eye).x;
  let last = placeOf(ray.xz * finish, eye).x;
  if (min(first, min(mid, last)) > ${km(BAND)} || max(first, max(mid, last)) < -${km(BAND)}) { return -1.0; }
  let start = h + climb * begin - sheetHeight(placeOf(ray.xz * begin, eye));
  var before = begin;
  // No more steps than the way along the rings needs: from high above it is short.
  let steps = i32(clamp((finish - begin) * length(ray.xz) * 1.5, 8.0, 96.0));
  for (var i = 1; i <= steps; i++) {
    let k = f32(i) / f32(steps);
    let t = mix(begin, finish, k * k * 0.6 + k * 0.4);
    let over = h + climb * t - sheetHeight(placeOf(ray.xz * t, eye));
    if (over * start <= 0.0) {
      var low = before; var high = t;
      for (var j = 0; j < 8; j++) {
        let middle = 0.5 * (low + high);
        if ((h + climb * middle - sheetHeight(placeOf(ray.xz * middle, eye))) * start > 0.0) { low = middle; } else { high = middle; }
      }
      // Where nothing stands, the flat sheet's own crossing is the exact one.
      let z = sheetHeight(placeOf(ray.xz * high, eye));
      return select(-1.0, high, z > 0.004);
    }
    before = t;
  }
  return -1.0;
}

// Saturn's light on things near it: its lit half faces the Sun.
fn saturnShine(out: vec3f, sun: vec3f, r: f32) -> vec3f {
  let size = ${SATURN_KM}.0 / r;
  return vec3f(0.62, 0.52, 0.36) * ${km(SUNLIGHT)} * 0.22 * size * size * (0.5 + 0.5 * dot(out, sun));
}

// Smooth noise in 0..1, worked out rather than read: the steps of a stored one would show as terraces on the moon.
fn lump(p: vec3f) -> f32 {
  let cell = vec3i(floor(p));
  let f = fract(p);
  let t = f * f * (3.0 - 2.0 * f);
  var sum = 0.0;
  for (var i = 0; i < 8; i++) {
    let corner = vec3i(i & 1, (i >> 1u) & 1, i >> 2u);
    let w = select(1.0 - t, t, corner == vec3i(1));
    sum += hash3(cell + corner).x * w.x * w.y * w.z;
  }
  return sum;
}

// The radius of the moon in one direction of its own: a smooth potato, lumpy, with a ridge round its middle.
fn moonRadius(n: vec3f) -> f32 {
  let ball = 1.0 / length(n / ${HALF});
  let broad = lump(n * 1.7 + 3.1) - 0.5;
  let middling = lump(n * 4.3 + 7.7) - 0.5;
  // The ridge wanders a little and is uneven.
  let line = n.y + 0.08 * broad;
  // An egg, a little fuller at one end, with a few soft dents.
  var dents = 0.0;
  for (var i = 0; i < 4; i++) {
    let h = hash3(vec3i(i, 3, 11)).xyz;
    let off = n - normalize(h - 0.5);
    dents += (0.16 + 0.18 * h.x) * exp(-dot(off, off) / (0.05 + 0.1 * h.z));
  }
  return ball * (0.99 + 0.035 * n.z + 0.09 * broad + 0.012 * middling) + 0.08 * exp(-line * line / 0.07) - dents;
}`, [ringParts]);

/**
 * All of Saturn's rings along one ray, and Daphnis. Gives light and how much of what lies behind it hides.
 * axes: the moon's own, outwards and onwards, in the camera's. sun: the way to it.
 */
export const traceRings = wgslFn(/* wgsl */ `
fn traceRings(
  table: texture_2d<f32>, noise: texture_3d<f32>, s: sampler, ray: vec3f, forward: vec3f,
  eye: vec4f, moon: vec3f, moonOut: vec3f, sun: vec3f, pixelAngle: f32,
) -> vec4f {
  let pixel = pixelAngle * pow(clamp(dot(ray, forward), 0.05, 1.0), 1.5);
  let h = eye.x;

  // Saturn's ball hides what lies behind it.
  let centre = vec3f(-eye.y, -h, 0.0);
  let ahead = dot(ray, centre);
  var ball = 0.0;
  var ballFar = 1e30;
  if (ahead > 0.0) {
    let miss = length(cross(ray, centre));
    ball = clamp((${SATURN_KM}.0 - miss) / (pixel * ahead) + 0.5, 0.0, 1.0);
    ballFar = ahead - sqrt(max((${SATURN_KM}.0 - miss) * (${SATURN_KM}.0 + miss), 0.0));
  }

  var sheet = vec4f(0.0);
  var sheetFar = 1e30;
  let level = max(length(ray.xz), 1e-6);
  let way = ray.xz / level;
  let slope = ray.y / level;
  let along = -eye.y * way.x;
  let miss = abs(eye.y * way.y);
  let rise = pixel * (1.0 + slope * slope);
  let size = pixel * max(length(vec2f(h, along)), 0.1);
  var cover = insideCircle(${km(RINGS.to)}, along, miss, h, slope, rise, size) - insideCircle(${km(RINGS.from)}, along, miss, h, slope, rise, size);
  // The side the Sun lights.
  let side = select(-1.0, 1.0, sun.y >= 0.0);
  var t = meetWaves(ray, eye, moon, side);
  if (t >= 0.0) { cover = 1.0; }
  if (cover > 0.0) {
    if (t < 0.0) {
      // Where the ray crosses the plane. Rays that only graze the rings use the nearest part.
      let half = sqrt(max(${km(RINGS.to)} * ${km(RINGS.to)} - miss * miss, 0.0));
      let furthest = max(along + half, 1e-6);
      let crossing = -h / select(slope, 1e-9, abs(slope) < 1e-9);
      t = clamp(select(furthest, crossing, crossing > 0.0), clamp(along - half, 1e-6, furthest), furthest) / level;
    }
    sheetFar = t;
    let p = ray.xz * t;
    let at = placeOf(p, eye);
    let out = vec2f(eye.y + p.x, p.y);
    let r = length(out);
    let radial = out / r;
    let onward = vec2f(-radial.y, radial.x);

    // Size of a pixel, measured outwards along the rings.
    let mu = max(abs(ray.y), 1e-4);
    let lean = min(abs(dot(radial, way)), 1.0);
    let spread = pixel * t * sqrt(lean * lean * (level * level / (mu * mu) + 1.0) + 1.0 - lean * lean);
    let width = min(spread + 0.1 * pixel * t * pixel * t / (mu * mu * r), 20000.0);

    // Ring lines near an edge bend with it, and the waves' own edges.
    let inner = waveAt(at.y);
    let outer = waveAt(-at.y);
    let low = -HALF_GAP + inner.x;
    let high = HALF_GAP - outer.x;
    var d = at.x;
    d -= inner.x * exp(-max(low - at.x, 0.0) / 7.0) * step(at.x, 0.0);
    d += outer.x * exp(-max(at.x - high, 0.0) / 7.0) * step(0.0, at.x);

    var matter = ringAverage(table, d, max(width, ${TEXEL.toFixed(6)}));
    let fine = fineLines(d, width);
    var colour = matter.rgb / max(matter.a, 1e-5);
    var hides = clamp(matter.a * (1.0 + 0.3 * fine), 0.0, 0.995);
    colour *= 1.0 + 0.55 * fine;
    // Clumps of ice, seen only from close by.
    let grainShows = 1.0 - smoothstep(0.1, 0.6, pixel * t);
    if (grainShows > 0.0) {
      let grain = textureSampleLevel(noise, s, vec3f(d / 19.0, at.y / 57.0, 0.37), 0.0).y
        + textureSampleLevel(noise, s, vec3f(d / 7.0, at.y / 13.0, 0.61), 0.0).z - 1.0;
      colour *= 1.0 + 0.16 * grain * grainShows;
    }
    let clumpShows = 1.0 - smoothstep(0.01, 0.08, width);
    if (clumpShows > 0.0) {
      let clump = textureSampleLevel(noise, s, vec3f(d / 1.3, at.y / 4.1, 0.19), 0.0).y
        + textureSampleLevel(noise, s, vec3f(d / 0.45, at.y / 1.2, 0.71), 0.0).z - 1.0;
      colour *= 1.0 + 0.4 * clump * clumpShows;
    }

    // The sheet's lean, for the light on the waves.
    let lit = select(0.0, 1.0, h * sun.y > 0.0);
    let height = sheetHeight(at);
    var normal = vec3f(0.0, side, 0.0);
    if (abs(at.x) < ${km(BAND)} && length(moon) < 20000.0) {
      let e = max(0.25, 0.5 * width);
      let grade = vec2f(sheetHeight(at + vec2f(e, 0.0)) - sheetHeight(at - vec2f(e, 0.0)),
        sheetHeight(at + vec2f(0.0, e)) - sheetHeight(at - vec2f(0.0, e))) / (2.0 * e);
      normal = normalize(vec3f(-grade.x * radial.x - grade.y * onward.x, side, -grade.x * radial.y - grade.y * onward.y));
    }
    let facing = clamp(1.0 + 2.2 * (dot(normal, sun) - abs(sun.y)), 0.3, 1.75);

    // Saturn's shadow, then the crests' and the moon's.
    let place = vec3f(out.x, side * height, out.y);
    let sunward = dot(place, sun);
    let edge = 550.0 + min(width, 3000.0);
    var shade = select(smoothstep(${SATURN_KM}.0 - edge, ${SATURN_KM}.0 + edge, length(place - sun * sunward)), 1.0, sunward > 0.0);
    var crests = 1.0;
    let level2 = max(length(sun.xz), 1e-4);
    let flatSun = sun.xz / level2;
    if (lit > 0.0 && abs(at.x) < 220.0 && length(moon) < 20000.0) {
      crests = crestShade(at, height, dot(flatSun, radial), dot(flatSun, onward), abs(sun.y) / level2, width);
      crests *= moonShade(vec3f(p.x, side * height - h, p.y), moon, sun);
    }

    let view = max(abs(dot(normal, ray)), 0.14);
    let alpha = 1.0 - pow(1.0 - hides, 1.0 / view);
    // From the dark side, only light that leaks through shows.
    let through = select(0.45 * exp(-2.2 * hides * hides), 1.0, lit > 0.0);
    let dim = mix(0.62, 1.0, smoothstep(0.0, 0.15, abs(sun.y)));
    var light = colour * ${km(SUNLIGHT)} * 0.82 * through * shade * dim * facing * (0.22 + 0.78 * crests);
    light += colour * saturnShine(vec3f(radial.x, 0.0, radial.y), sun, r) * 0.35;

    // A faint torn wisp of ice just off the inner edge, ahead of the moon.
    var thread = 0.0;
    if (at.y > 8.0 && at.y < 34.0) {
      let lane = -HALF_GAP + 6.0 - 3.0 * smoothstep(8.0, 34.0, at.y) + 0.7 * sin(at.y * 0.33);
      let torn = smoothstep(0.42, 0.62, textureSampleLevel(noise, s, vec3f(at.y / 90.0, 0.27, 0.83), 0.0).x);
      let soft2 = max(width, 0.3);
      thread = 0.09 * torn * clamp((0.3 + 0.5 * soft2 - abs(at.x - lane)) / soft2, 0.0, 1.0) * min(1.0, 0.8 / soft2)
        * smoothstep(8.0, 15.0, at.y) * (1.0 - smoothstep(24.0, 34.0, at.y));
    }

    // The Keeler gap, exactly: the share of the pixel that lies inside it.
    let soft = max(width, 0.004);
    let gap = clamp((min(at.x + 0.5 * soft, high) - max(at.x - 0.5 * soft, low)) / soft, 0.0, 1.0);
    let ice = vec4f(vec3f(0.62, 0.56, 0.48) * ${km(SUNLIGHT)} * shade, 1.0) * thread * gap;
    sheet = (vec4f(light, 1.0) * alpha * (1.0 - gap) + ice) * clamp(cover, 0.0, 1.0);
  }
  if (ballFar < sheetFar) { sheet *= 1.0 - ball; }

  // Daphnis: a march through the ball that holds it.
  let distance = length(moon);
  let nearest = dot(ray, moon);
  let apart = length(cross(ray, moon));
  let blur = pixel * distance;
  let bound = 5.2 + blur;
  if (nearest > -bound && apart < bound && blur < 14.0 && nearest - bound < ballFar) {
    let up = vec3f(0.0, 1.0, 0.0);
    let onwards = vec3f(-moonOut.z, 0.0, moonOut.x);
    // In the moon's own axes: out, up and onwards.
    let origin = vec3f(-dot(moon, moonOut), -moon.y, -dot(moon, onwards));
    let dir = vec3f(dot(ray, moonOut), ray.y, dot(ray, onwards));
    let half = sqrt(max(bound * bound - apart * apart, 0.0));
    var u = max(nearest - half, 0.0);
    var best = 1e9;
    var bestAt = u;
    for (var i = 0; i < 48; i++) {
      let q = origin + dir * u;
      let len = max(length(q), 1e-4);
      let gap = (len - moonRadius(q / len)) * 0.7;
      let near = gap / max(pixel * u, 1e-6);
      if (near < best) { best = near; bestAt = u; }
      if (gap < 0.3 * pixel * u) { break; }
      u += max(gap, 0.3 * pixel * u);
      if (u > nearest + half) { break; }
    }
    // A ray that came within reach of the surface has met it whole; one that only passed near it, in part.
    let solid = clamp(1.3 - best, 0.0, 1.0);
    if (solid > 0.0) {
      let q = origin + dir * bestAt;
      let e = max(0.12, pixel * bestAt);
      var grade = vec3f(0.0);
      for (var i = 0; i < 4; i++) {
        let k = vec3f(select(-1.0, 1.0, i == 0 || i == 3), select(-1.0, 1.0, i == 1 || i == 3), select(-1.0, 1.0, i == 2 || i == 3));
        let near = q + k * e;
        let len = length(near);
        grade += k * (len - moonRadius(near / len));
      }
      let n = normalize(grade);
      let light3 = vec3f(dot(sun, moonOut), sun.y, dot(sun, onwards));
      let grooves = 0.6 * (lump(q * 1.3) + 0.5 * lump(q * 3.7) - 0.75);
      let albedo = vec3f(0.46, 0.44, 0.4) * (1.0 + 0.35 * grooves);
      var light = albedo * ${km(SUNLIGHT)} * max(dot(n, light3), 0.0) * 1.05;
      light += albedo * saturnShine(vec3f(1.0, 0.0, 0.0), light3, GAP) * max(-n.x, 0.0) * 1.3;
      // Light thrown back by the rings around it.
      light += albedo * vec3f(0.55, 0.47, 0.38) * ${km(SUNLIGHT)} * (0.025 + 0.05 * max(-n.y * sign(sun.y), 0.0));
      let shown = solid * min(1.0, 64.0 / max(blur * blur, 1.0));
      let body = vec4f(light, 1.0) * shown;
      if (bestAt < sheetFar) { sheet = body + sheet * (1.0 - body.a); } else { sheet = sheet + body * (1.0 - sheet.a); }
    }
  }
  return sheet;
}`, [parts]);
