// Compares the fast picture with a slow, converged one at the same moment of a scripted camera move.
// Usage: node tools/truth.mjs "shot=tilted&move=orbit" ...
// Prints the error (PSNR, higher is better) and saves captures/truth/sheet.jpg.
import { execFileSync, spawnSync } from 'node:child_process';
import { folder, sheet, still, together, withGame } from './browser.mjs';

const views = process.argv.slice(2);
const dir = folder('truth');
const kinds = { fast: 'scale=0.5', truth: 'scale=1&steps=96&truth' };
await withGame((open) => together(views.flatMap((view, i) => Object.entries(kinds).map(([kind, extra]) =>
  () => still(open, `${view}&${extra}&frames=60`, `${dir}/${i}-${kind}.png`, { width: 1280, height: 720 })))));

const rows = views.flatMap((view, i) => {
  const [fast, truth, difference] = ['fast', 'truth', 'difference'].map((kind) => `${dir}/${i}-${kind}.png`);
  const result = spawnSync('magick', ['compare', '-metric', 'PSNR', fast, truth, 'null:']);
  console.log(view.padEnd(50), String(result.stderr).split(' ')[0]);
  execFileSync('magick', [fast, truth, '-compose', 'difference', '-composite', '-evaluate', 'multiply', '3', difference]);
  return ['-label', `${view} fast`, fast, '-label', 'truth', truth, '-label', 'difference x3', difference];
});
sheet(rows, 3, `${dir}/sheet.jpg`);
