import { fillCells, STRIDE, type Cell, type MakeCells } from '../src/world/cells';
import { cook, type Recipe } from '../src/world/cells.worker';

/** As a worker would make them, but each cell only once in a test file: every new Space asks for the same ones. */
export function cachedCells(): (recipe: Recipe) => MakeCells {
  const made = new Map<string, Float32Array>();
  return (recipe) => {
    const source = cook(recipe), each = source.capacity * STRIDE;
    return (cells: readonly Cell[]) => {
      const all = new Float32Array(cells.length * each);
      cells.forEach((cell, n) => {
        const name = `${recipe.kind} ${recipe.key} ${cell.level} ${cell.x} ${cell.y} ${cell.z}`;
        let one = made.get(name);
        if (!one) made.set(name, one = fillCells(source, [cell]));
        all.set(one, n * each);
      });
      return Promise.resolve(all);
    };
  };
}
