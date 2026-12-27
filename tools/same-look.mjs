// Shows that a change left the look alone: takes fixed views and compares them with those taken before it, pixel by pixel.
// Usage: node tools/same-look.mjs folder [1 2 3] [--before name]
// Takes the views of the parts named (all three if none) into captures/folder, then lists each one that differs from
// captures/before (or captures/name), and fails if any does. To make the pictures to compare with, run it before the
// change with the folder "before". Each part takes under a minute. Comparing needs ImageMagick.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fail, folder, still, together, withGame } from './browser.mjs';

const shots = (names) => names.split(' ').map((shot) => [shot, `shot=${shot}`]);
const PARTS = {
  1: shots('speck tilted edge-on lensed-stars skimming inside-disc neutron-star pulsar magnetar crab crab-inside crab-star earth moon-low mars saturn sun-speck'),
  2: shots('milky-way-inside orion-wide andromeda-from-earth magellanic virgo milky-way milky-way-side void runaway-afar runaway-along runaway-tip runaway-hole quasar-afar quasar-jet quasar-along quasar-galaxy quasar-disc'),
  3: [
    ...shots('trappist trappist-b trappist-e jupiter red-spot saturn-rings rings-low daphnis daphnis-gap cygnus-x1 cygnus-x1-takes-over cygnus-x1-afar gaia-bh1'),
    ['andro-hole', 'beside=Andromeda&hole'], ['m87-hole', 'beside=Messier%2087&hole'], ['sombrero', 'beside=Sombrero%20Galaxy'],
    ['whirlpool', 'beside=Whirlpool%20Galaxy'], ['andromeda', 'beside=Andromeda'], ['centaurus', 'beside=Centaurus%20A'],
    ['triangulum', 'beside=Triangulum%20Galaxy'],
  ],
};

const args = process.argv.slice(2), at = args.indexOf('--before');
const before = at < 0 ? 'before' : args.splice(at, 2)[1];
const [name, ...parts] = args;
if (!name || parts.some((part) => !PARTS[part])) {
  fail('Usage: node tools/same-look.mjs folder [1 2 3] [--before name]');
  process.exit();
}
const views = (parts.length ? parts : Object.keys(PARTS)).flatMap((part) => PARTS[part]);
const out = folder(name);
await withGame((open) => together(views.map(([file, query]) => () => still(open, query, `${out}/${file}.png`))));

if (name !== before && !process.exitCode) {
  let compared = 0, differ = 0;
  for (const [file] of views) {
    const old = `captures/${before}/${file}.png`;
    if (!existsSync(old)) { fail(`${file}: not in captures/${before}`); continue; }
    // A difference in a few of the 256 levels is left out. The count of the pixels that differ is written to stderr.
    const { stderr, error } = spawnSync('magick', ['compare', '-metric', 'AE', '-fuzz', '1%', old, `${out}/${file}.png`, 'null:']);
    if (error) throw error;
    const pixels = String(stderr).split(' ')[0];
    compared++;
    if (pixels !== '0') { differ++; fail(`${file} differs: ${pixels} pixels`); }
  }
  console.log(`${compared} compared with captures/${before}, ${differ} differ`);
}
