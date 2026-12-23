import type { Vec3 } from '../src/space/vec3';

export interface Profile { readonly half: number; readonly centre: number; readonly colour: Vec3; readonly flux: number }

/** Half-light radius, brightness of the middle and mean colour of a picture, in radii of the galaxy. */
export function measure(picture: (x: number, y: number) => Vec3, cells = 56, reach = 1.3): Profile {
  const step = (2 * reach) / cells, all: [number, number][] = [], sum = [0, 0, 0];
  let flux = 0;
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    const x = -reach + (i + 0.5) * step, y = -reach + (j + 0.5) * step, c = picture(x, y), l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    c.forEach((v, k) => { sum[k] += v; });
    flux += l * step * step;
    all.push([Math.hypot(x, y), l]);
  }
  all.sort((a, b) => a[0] - b[0]);
  let so = 0, half = 0;
  for (const [r, l] of all) { so += l * step * step; if (so >= flux / 2) { half = r; break; } }
  const middle = all.filter(([r]) => r < 0.12);
  const top = Math.max(...sum);
  return { half, centre: middle.reduce((s, [, l]) => s + l, 0) / middle.length, colour: sum.map((v) => v / top) as unknown as Vec3, flux };
}
