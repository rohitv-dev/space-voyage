import { Data3DTexture, LinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType } from 'three/webgpu';

const SIZE = 64;

/** Seamlessly repeating noise. Each channel is an independent pattern with fine detail built in. */
export function createNoise(seed = 1): Data3DTexture {
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const data = new Uint8Array(SIZE ** 3 * 4);
  const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  for (let channel = 0; channel < 4; channel++) {
    const sum = new Float32Array(SIZE ** 3);
    for (let cells = 4, weight = 0.5; cells <= 32; cells *= 2, weight *= 0.55) {
      const lattice = Float32Array.from({ length: cells ** 3 }, random);
      const at = (x: number, y: number, z: number) => lattice[((z % cells) * cells + (y % cells)) * cells + (x % cells)];
      const step = cells / SIZE;
      for (let z = 0, i = 0; z < SIZE; z++) for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++, i++) {
        const px = x * step, py = y * step, pz = z * step;
        const x0 = Math.floor(px), y0 = Math.floor(py), z0 = Math.floor(pz);
        const fx = smooth(px - x0), fy = smooth(py - y0), fz = smooth(pz - z0);
        const row = (dy: number, dz: number) => at(x0, y0 + dy, z0 + dz) * (1 - fx) + at(x0 + 1, y0 + dy, z0 + dz) * fx;
        const near = row(0, 0) * (1 - fy) + row(1, 0) * fy;
        const far = row(0, 1) * (1 - fy) + row(1, 1) * fy;
        sum[i] += weight * (near * (1 - fz) + far * fz);
      }
    }
    let low = Infinity, high = -Infinity;
    for (const v of sum) { low = Math.min(low, v); high = Math.max(high, v); }
    for (let i = 0; i < sum.length; i++) data[i * 4 + channel] = (255 * (sum[i] - low)) / (high - low);
  }
  const texture = new Data3DTexture(data, SIZE, SIZE, SIZE);
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
