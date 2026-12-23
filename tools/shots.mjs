// Captures views at an exact moment, so pictures can be compared between versions.
// Usage: node tools/shots.mjs folder [name="query" ...]   Without views, it captures the review shots.
import { folder, still, together, withGame } from './browser.mjs';

const REVIEW = ['speck', 'first-shape', 'tilted', 'edge-on', 'lensed-stars', 'skimming', 'inside-disc'];
const [name = 'latest', ...views] = process.argv.slice(2);
const out = folder(name);
const list = views.length ? views.map((view) => view.match(/^([^=]+)=(.*)$/).slice(1)) : REVIEW.map((shot) => [shot, `shot=${shot}`]);
await withGame((open) => together(list.map(([file, query]) => () => still(open, query, `${out}/${file}.png`))));
