import { fillCells, type Cell, type CellSource } from './cells';
import { galaxyCells } from './galaxyCells';
import { trailCells } from './runaway';
import { starCells } from './starCells';

/** key: differs whenever the settings do, so that a worker can tell without comparing them. */
export type Recipe = { readonly key: string } & (
  | { readonly kind: 'stars'; readonly settings: Parameters<typeof starCells> }
  | { readonly kind: 'galaxies'; readonly settings: Parameters<typeof galaxyCells> }
  | { readonly kind: 'trail'; readonly settings: Parameters<typeof trailCells> });

export function cook(recipe: Recipe): CellSource {
  switch (recipe.kind) {
    case 'stars': return starCells(...recipe.settings);
    case 'galaxies': return galaxyCells(...recipe.settings);
    case 'trail': return trailCells(...recipe.settings);
  }
}

let source: CellSource, cooked: string | undefined;
// The tests also use cook(), outside a worker. The recipe comes with every request, so that galaxies never mix.
if (typeof self !== 'undefined') self.onmessage = ({ data }: MessageEvent<{ recipe: Recipe; cells: Cell[]; ticket: number }>) => {
  if (data.recipe.key !== cooked) { source = cook(data.recipe); cooked = data.recipe.key; }
  const made = fillCells(source, data.cells);
  postMessage({ ticket: data.ticket, made }, { transfer: [made.buffer] });
};
