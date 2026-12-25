/** Where the words about a marked object go. */
export interface Rect { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
export interface Size { readonly width: number; readonly height: number }

const GAP = 8; // pixels to the ring, the window's edge and anything else

/**
 * The top left corner for words beside a ring: right of it, else left, inside the window, and moved as little as
 * possible to be clear of the rectangles.
 */
export function placeWords(
  ring: { readonly x: number; readonly y: number; readonly radius: number }, words: Size, window: Size, avoid: readonly Rect[],
): { x: number; y: number } {
  const clamp = (value: number, most: number) => Math.max(GAP, Math.min(value, most - GAP));
  const right = ring.x + ring.radius + GAP;
  const x = clamp(right + words.width <= window.width - GAP ? right : ring.x - ring.radius - GAP - words.width, window.width - words.width);
  const y = clamp(ring.y - words.height / 2, window.height - words.height);
  const clear = (left: number, top: number) => avoid.every((rect) =>
    left >= rect.right || left + words.width <= rect.left || top >= rect.bottom || top + words.height <= rect.top);
  // Beside one of the rectangles' edges, if not where it is.
  const xs = [x, ...avoid.flatMap((rect) => [rect.left - words.width - GAP, rect.right + GAP])];
  const ys = [y, ...avoid.flatMap((rect) => [rect.top - words.height - GAP, rect.bottom + GAP])];
  let best = { x, y }, least = Infinity;
  for (const left of xs.map((value) => clamp(value, window.width - words.width))) {
    for (const top of ys.map((value) => clamp(value, window.height - words.height))) {
      const away = (left - x) ** 2 + (top - y) ** 2;
      if (away < least && clear(left, top)) { least = away; best = { x: left, y: top }; }
    }
  }
  return best;
}
