import { Vector4 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { Position } from '../../space/frames';
import { LIGHT_YEAR } from '../../space/units';
import { dot, length, type Vec3 } from '../../space/vec3';
import { sunPosition } from '../../world/handcrafted';
import { DISC_GALAXY, discPlane, NUCLEUS, nucleusStrength } from '../../world/nucleus';
import type { Site } from '../bare/site';
import { from } from '../view';

/**
 * What nucleusLight takes, as uniforms. core: the camera from the hole in light-years, and the haze's strength. disc:
 * its axis, and the blue disc's
 * strength. aside: as DiscPlane, and the ring's strength. set fills them for the hole at a site, along the axes given; none, or one far off, shows nothing.
 */
export function nucleusUniforms() {
  const core = uniform(new Vector4()), disc = uniform(new Vector4()), aside = uniform(new Vector4());
  const set = (site: Site | undefined, at: Position, axes: readonly [Vec3, Vec3, Vec3]) => {
    core.value.set(0, 0, 0, 0);
    disc.value.set(0, 0, 0, 0);
    // Only a hole at a galaxy's centre has it: not a neutron star, a small hole, nor a cluster's.
    if (!site || site.trail || site.ball || site.companion || site.lone || site.cluster) return;
    const way = from(site.hole, at), unit = site.hole.radius / LIGHT_YEAR;
    const strength = nucleusStrength(length(way) * unit);
    if (!strength.haze) return;
    const along = (v: Vec3): Vec3 => [dot(v, axes[0]), dot(v, axes[1]), dot(v, axes[2])];
    const [x, y, z] = along(way);
    core.value.set(x * unit, y * unit, z * unit, strength.haze * NUCLEUS.haze.light);
    if (site.key !== DISC_GALAXY) return;
    const plane = discPlane(site.home, sunPosition);
    disc.value.set(...along(plane.normal), strength.inner);
    aside.value.set(...along(plane.aside), strength.ring);
  };
  return { core, disc, aside, set };
}
