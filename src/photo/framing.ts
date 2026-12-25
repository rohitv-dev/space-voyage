/** What the player may change of a held picture. Nothing here touches the page or the card. */
import { turnView } from '../flight/flight';
import { LOOK } from '../flight/input';
import { halfTangent, type Pose } from '../render/view';

/** The narrowest and widest view from bottom to top, in degrees. */
const NARROW = 15, WIDE = 90;
/** Exposure can be moved this many stops either way, in thirds. */
const STOPS = 3, THIRD = 1 / 3;

/** Turned by pixels dragged. Zoomed in, the same drag turns less. Positive: to the right, and up. */
export function turned(pose: Pose, right: number, up: number): Pose {
  const angle = (LOOK * halfTangent(pose.fov)) / halfTangent(50);
  return { ...pose, ...turnView(pose, [right * angle, up * angle, 0]) };
}

/** by: how much larger the view becomes, above 1 to take in more. A view that starts beyond a limit may stay there. */
export function zoomed(pose: Pose, by: number, first: number): Pose {
  const fov = (Math.atan(halfTangent(pose.fov) * by) * 360) / Math.PI;
  return { ...pose, fov: Math.min(Math.max(WIDE, first), Math.max(Math.min(NARROW, first), fov)) };
}

/** The exposure compensation a third of a stop up or down, within its limits. In stops. */
export const stepped = (stops: number, way: 1 | -1) => Math.max(-STOPS, Math.min(STOPS, Math.round(stops / THIRD + way) * THIRD));

export const stopsText = (stops: number) => `${stops > 0.01 ? '+' : ''}${(Math.abs(stops) < 0.01 ? 0 : stops).toFixed(1)} EV`;

/** A file name from the place and the time it is where the player is. */
export function fileName(place: string, at: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  const time = `${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`;
  const name = place.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  return `space-voyage-${name ? `${name}-` : ''}${day}-${time}.png`;
}
