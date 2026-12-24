import { add, length, scale, sub, type Vec3 } from './vec3';

/** A coordinate frame. All frames share the same axes; only origin and unit differ. */
export interface Frame {
  readonly name: string;
  readonly unit: number; // metres per unit
  readonly parent: Frame | null;
  readonly origin: Vec3; // position in the parent, in parent units
  readonly radius: number; // sphere of influence, in own units
  readonly children: Frame[];
}

/** A position: a frame plus a 64-bit offset inside it. */
export interface Position {
  readonly frame: Frame;
  readonly offset: Vec3;
}

/** Leaving needs more distance than entering, so the camera cannot flicker between frames. */
const EXIT_FACTOR = 1.25;
/** How much nearer for its size a frame beside the present one must be to take over, for the same reason. */
const CLEARLY = 1.3;

export function createFrame(name: string, unit: number, radius: number, at?: Position): Frame {
  const frame: Frame = {
    name, unit, radius,
    parent: at?.frame ?? null,
    origin: at?.offset ?? [0, 0, 0],
    children: [],
  };
  at?.frame.children.push(frame);
  return frame;
}

export function toParent({ frame, offset }: Position): Position {
  if (!frame.parent) throw new Error(`${frame.name} has no parent frame`);
  return { frame: frame.parent, offset: add(frame.origin, scale(offset, frame.unit / frame.parent.unit)) };
}

export function toChild({ frame, offset }: Position, child: Frame): Position {
  if (child.parent !== frame) throw new Error(`${child.name} is not inside ${frame.name}`);
  return { frame: child, offset: scale(sub(offset, child.origin), frame.unit / child.unit) };
}

function depth(frame: Frame): number {
  return frame.parent ? 1 + depth(frame.parent) : 0;
}

/** Metres from `from` to `to`. Subtracts in the smallest shared frame, so nearby things stay exact. */
export function displacement(from: Position, to: Position): Vec3 {
  while (from.frame !== to.frame) {
    if (depth(from.frame) >= depth(to.frame)) from = toParent(from);
    else to = toParent(to);
  }
  return scale(sub(to.offset, from.offset), from.frame.unit);
}

export function move(position: Position, metres: Vec3): Position {
  return { frame: position.frame, offset: add(position.offset, scale(metres, 1 / position.frame.unit)) };
}

/** Moves a position into the frame that suits it best. */
export function rebase(position: Position): Position {
  while (position.frame.parent && length(position.offset) > position.frame.radius * EXIT_FACTOR) {
    position = toParent(position);
  }
  for (;;) {
    const child = childAround(position);
    if (child) { position = toChild(position, child); continue; }
    // Frames side by side may overlap, as those of neighbouring galaxies do. Staying in the old one would leave
    // positions near the other to be worked out through their parent, which is far less exact.
    const { frame, offset } = position;
    if (!frame.parent || frame.parent.children.length < 2) return position;
    const outer = toParent(position);
    const beside = childAround(outer, (length(offset) / (frame.radius * CLEARLY)) ** 2, frame);
    if (!beside) return position;
    position = toChild(outer, beside);
  }
}

/**
 * The frame inside this one to use: of those that reach the position, the nearest to it for its size. One with a frame
 * of its own reaching there comes first, or a star in a small galaxy inside a large one's reach would not be entered.
 * A frame is taken only if it ranks under `under`: the square of its distance in reaches, less 1 if it comes first.
 * Runs for every child in every frame drawn, so it makes no garbage.
 */
function childAround({ frame, offset: [x, y, z] }: Position, under = 1, not?: Frame): Frame | undefined {
  let best: Frame | undefined;
  for (const child of frame.children) {
    if (child === not) continue;
    const scaled = frame.unit / child.unit;
    const cx = (x - child.origin[0]) * scaled, cy = (y - child.origin[1]) * scaled, cz = (z - child.origin[2]) * scaled;
    let rank = (cx * cx + cy * cy + cz * cz) / (child.radius * child.radius);
    if (!(rank < 1)) continue;
    for (const inner of child.children) {
      const reach = inner.radius * (inner.unit / child.unit);
      const dx = cx - inner.origin[0], dy = cy - inner.origin[1], dz = cz - inner.origin[2];
      if (dx * dx + dy * dy + dz * dz < reach * reach) { rank -= 1; break; }
    }
    if (rank < under) { best = child; under = rank; }
  }
  return best;
}

/** Forgets a frame made while travelling. Nothing may be inside it any more. */
export function removeFrame(frame: Frame): void {
  const siblings = frame.parent?.children ?? [];
  const at = siblings.indexOf(frame);
  if (at >= 0) siblings.splice(at, 1);
}
