// What both converters share: reading CSV, writing the column files and counting.
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = new URL('../../public/catalogue/', import.meta.url);
const WRITE = { f32: [4, 'setFloat32'], i16: [2, 'setInt16'], u32: [4, 'setUint32'], i8: [1, 'setInt8'], u8: [1, 'setUint8'] };

/** Rows of a CSV file as objects, keyed by the names in its first line. Fields may be quoted. */
export function table(text, separator) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') field += text[++i];
      else quoted = false;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === separator) { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  const [names, ...rest] = rows;
  return rest.map((values) => Object.fromEntries(names.map((name, i) => [name, values[i] ?? ''])));
}

/** A header (four letters, version, count), then one little-endian column after another. */
export function writeColumns(file, magic, count, columns) {
  const data = Buffer.alloc(12 + columns.reduce((sum, [type]) => sum + WRITE[type][0] * count, 0));
  data.write(magic, 'ascii');
  data.writeUInt32LE(1, 4);
  data.writeUInt32LE(count, 8);
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  let at = 12;
  for (const [type, value] of columns) {
    const [size, set] = WRITE[type];
    for (let i = 0; i < count; i++, at += size) view[set](at, value(i), true);
  }
  save(file, data);
}

/** A list with one entry to a line. */
export const writeList = (file, list) => save(file, Buffer.from(`[\n${list.map((one) => JSON.stringify(one)).join(',\n')}\n]\n`));

function save(file, data) {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(new URL(file, OUT), data);
  console.log(`${file}: ${data.length} bytes`);
}

export function halfMagnitudes(title, magnitudes) {
  const bins = new Map();
  for (const m of magnitudes) bins.set(Math.floor(m * 2) / 2, (bins.get(Math.floor(m * 2) / 2) ?? 0) + 1);
  console.log(`${title}: ${[...bins].sort((a, b) => a[0] - b[0]).map(([m, n]) => `${m}:${n}`).join(' ')}`);
}
