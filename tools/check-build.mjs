// Fails the build if any reference image could have reached the shipped game.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';

const files = (dir) => readdirSync(dir, { recursive: true }).map((f) => join(dir, f)).filter((f) => statSync(f).isFile());
const hash = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const references = new Map(files('references').map((f) => [hash(f), basename(f)]));
const leaked = files('dist').filter((f) => references.has(hash(f)) || [...references.values()].includes(basename(f)));
if (leaked.length) {
  console.error(`Reference files found in the build: ${leaked.join(', ')}`);
  process.exit(1);
}
console.log('Build contains no reference files.');
