import { Data3DTexture, LinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType } from 'three/webgpu';
import { seededRandom } from '../../world/random';

const SIZE = 64;

/** Seamlessly repeating noise. Each channel is an independent pattern with fine detail built in. */
export function createNoise(seed = 1): Data3DTexture {
  const random = seededRandom(seed);
  const data = new Uint8Array(SIZE ** 3 * 4);
  const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  for (let channel = 0; channel < 4; channel++) {
    const sum = new Float32Array(SIZE ** 3);
    for (let cells = 4, weight = 0.5; cells <= 32; cells *= 2, weight *= 0.55) {
      const lattice = Float32Array.from({ length: cells ** 3 }, random);
      // The same along every axis, so worked out once: the lattice points on both sides, and how far between them.
      const step = cells / SIZE;
      const low = new Int32Array(SIZE), high = new Int32Array(SIZE), share = new Float64Array(SIZE);
      for (let i = 0; i < SIZE; i++) {
        const at = Math.floor(i * step);
        low[i] = at;
        high[i] = (at + 1) % cells;
        share[i] = smooth(i * step - at);
      }
      for (let z = 0, i = 0; z < SIZE; z++) for (let y = 0; y < SIZE; y++) {
        const near00 = (low[z] * cells + low[y]) * cells, near10 = (low[z] * cells + high[y]) * cells;
        const far00 = (high[z] * cells + low[y]) * cells, far10 = (high[z] * cells + high[y]) * cells;
        const fy = share[y], fz = share[z];
        for (let x = 0; x < SIZE; x++, i++) {
          const x0 = low[x], x1 = high[x], fx = share[x];
          const near = (lattice[near00 + x0] * (1 - fx) + lattice[near00 + x1] * fx) * (1 - fy)
            + (lattice[near10 + x0] * (1 - fx) + lattice[near10 + x1] * fx) * fy;
          const far = (lattice[far00 + x0] * (1 - fx) + lattice[far00 + x1] * fx) * (1 - fy)
            + (lattice[far10 + x0] * (1 - fx) + lattice[far10 + x1] * fx) * fy;
          sum[i] += weight * (near * (1 - fz) + far * fz);
        }
      }
    }
    let low = Infinity, high = -Infinity;
    for (const v of sum) { low = Math.min(low, v); high = Math.max(high, v); }
    for (let i = 0; i < sum.length; i++) data[i * 4 + channel] = (255 * (sum[i] - low)) / (high - low);
  }
  return repeating(data);
}

function repeating(data: Uint8Array<ArrayBuffer>): Data3DTexture {
  const texture = new Data3DTexture(data, SIZE, SIZE, SIZE);
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Reach of the softened copy, in cells to each side. */
const SOFT = 5;

/**
 * The same noise, softened along y only. Bent or distant views squeeze many strands of gas into one pixel, and
 * y is the direction they are squeezed in. Fading to this copy there prevents grain and shimmer.
 */
export function softenNoise(noise: Data3DTexture): Data3DTexture {
  const from = noise.image.data as Uint8Array, to = new Uint8Array(from.length);
  const row = SIZE * 4, wrap = (y: number) => (y + SIZE) % SIZE;
  for (let z = 0; z < SIZE; z++) for (let x = 0; x < row; x++) {
    const at = (y: number) => from[(z * SIZE + wrap(y)) * row + x];
    let sum = 0;
    for (let y = -SOFT; y <= SOFT; y++) sum += at(y);
    for (let y = 0; y < SIZE; y++) {
      to[(z * SIZE + y) * row + x] = sum / (2 * SOFT + 1);
      sum += at(y + SOFT + 1) - at(y - SOFT);
    }
  }
  return repeating(to);
}
