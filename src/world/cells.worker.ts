import { fillCells, type Cell, type CellSource } from './cells';
import { galaxyCells } from './galaxyCells';
import { starCells } from './starCells';

/** key: differs whenever the settings do, so that a worker can tell without comparing them. */
export type Recipe = { readonly key: string } & (
  | { readonly kind: 'stars'; readonly settings: Parameters<typeof starCells> }
  | { readonly kind: 'galaxies'; readonly settings: Parameters<typeof galaxyCells> });

export const cook = (recipe: Recipe): CellSource =>
  (recipe.kind === 'stars' ? starCells(...recipe.settings) : galaxyCells(...recipe.settings));

let source: CellSource, cooked: string | undefined;
// The tests also use cook(), outside a worker. The recipe comes with every request, so that galaxies never mix.
if (typeof self !== 'undefined') self.onmessage = ({ data }: MessageEvent<{ recipe: Recipe; cells: Cell[]; ticket: number }>) => {
  if (data.recipe.key !== cooked) { source = cook(data.recipe); cooked = data.recipe.key; }
  const made = fillCells(source, data.cells);
  postMessage({ ticket: data.ticket, made }, { transfer: [made.buffer] });
};
