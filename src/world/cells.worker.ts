import { fillCells, type Cell, type CellSource } from './cells';
import { galaxyCells } from './galaxyCells';
import { starCells } from './starCells';

export type Recipe =
  | { readonly kind: 'stars'; readonly settings: Parameters<typeof starCells> }
  | { readonly kind: 'galaxies'; readonly settings: Parameters<typeof galaxyCells> };

export const cook = (recipe: Recipe): CellSource =>
  (recipe.kind === 'stars' ? starCells(...recipe.settings) : galaxyCells(...recipe.settings));

let source: CellSource;
// The tests also use cook(), outside a worker.
if (typeof self !== 'undefined') self.onmessage = ({ data }: MessageEvent<{ recipe?: Recipe; cells?: Cell[]; ticket: number }>) => {
  if (data.recipe) source = cook(data.recipe);
  if (!data.cells) return;
  const made = fillCells(source, data.cells);
  postMessage({ ticket: data.ticket, made }, { transfer: [made.buffer] });
};
