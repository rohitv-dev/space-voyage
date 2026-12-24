// Turns the two OpenNGC tables into public/catalogue/galaxies.bin and galaxy-names.json.
// Run: node tools/catalogue/galaxies.mjs <NGC.csv> <addendum.csv>
import { readFileSync } from 'node:fs';
import { mixSeed, seededRandom } from '../../src/world/random.ts';
import { halfMagnitudes, table, writeColumns, writeList } from './common.mjs';
import { DISTANCES, INCLINATIONS, NEAR_SIDES } from './distances.mjs';

const LIGHT = 299792.458; // km/s
const HUBBLE = 70; // km/s per Mpc
/** Deceleration, for the comoving distance beyond z = 0.03. */
const Q0 = -0.55;
/** Slower than this, a redshift says nothing about distance. */
const SLOW = 500;
/** Galaxies in front of or behind these centres, this close on the sky and no faster, belong to the cluster. */
const CLUSTERS = [
  // Mei et al. 2007, ApJ 655, 144.
  { name: 'Virgo', centre: 'NGC4486', degrees: 6, velocity: 2600, mpc: 16.5, depth: 0.7,
    // IC3418 is a member for which the source gives a wrong velocity.
    members: ['IC3418'] },
  // Blakeslee et al. 2009, ApJ 694, 556.
  { name: 'Fornax', centre: 'NGC1399', degrees: 3, velocity: 2500, mpc: 20.0, depth: 0.5 },
];
const STAGES = { E: -5, 'E-S0': -3, S0: -2, 'S0-a': 0, a: 1, ab: 2, b: 3, bc: 4, c: 5, cd: 6, d: 7, m: 9, I: 10, 'E?': -5, 'S?': 3 };
/** Well-known names that the source lacks. */
const EXTRA = {
  NGC0224: ['Andromeda'], NGC0253: ['Sculptor Galaxy'], NGC0292: ['SMC'], 'ESO056-115': ['LMC'], NGC0628: ['Phantom Galaxy'],
  NGC4486: ['Virgo A'], NGC5194: ['Whirlpool'], NGC5457: ['Pinwheel Galaxy'],
};

/** The name people use, where the source puts another one first or lacks it. The others stay as aliases. */
const FIRST = {
  NGC0253: 'Sculptor Galaxy', NGC4194: 'Medusa Merger', NGC4486: 'M87', 'ESO351-030': 'Sculptor Dwarf Galaxy',
  // "Eyes" names the pair, and "Browning" nothing that people know.
  NGC4435: 'NGC 4435', NGC4438: 'NGC 4438', 'IC2431 NED02': 'IC 2431 B',
};

const radians = (degrees) => (degrees * Math.PI) / 180;
const chart = (ra, dec) => [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Galactic longitude 90, latitude 0, towards which the Sun moves in the Local Group at 300 km/s. */
const APEX = chart(radians(318.004), radians(48.330));
/** The same numbers every time for one galaxy and one purpose. */
const randomFor = (name, purpose) => seededRandom(mixSeed(purpose, ...[...name].map((c) => c.charCodeAt(0))));

/** "05:23:34.6" or "-69:45:22" in units of the first part. */
function sexagesimal(text) {
  const parts = /^([+-]?)(\d+):(\d+):([\d.]+)$/.exec(text);
  if (!parts) return NaN;
  return (parts[1] === '-' ? -1 : 1) * (Number(parts[2]) + Number(parts[3]) / 60 + Number(parts[4]) / 3600);
}
const number = (text) => (text === '' ? undefined : Number(text));

/** Stage and bar from the Hubble type, or undefined if it says nothing. */
function typeOf(hubble) {
  if (hubble in STAGES) return { stage: STAGES[hubble], bar: 0 };
  const irregular = /^I(AB|B)?$/.exec(hubble);
  if (irregular) return { stage: STAGES.I, bar: irregular[1] === 'B' ? 2 : irregular[1] ? 1 : 0 };
  const spiral = /^S(AB|B)?(a|ab|b|bc|c|cd|d|m)$/.exec(hubble);
  return spiral ? { stage: STAGES[spiral[2]], bar: spiral[1] === 'B' ? 2 : spiral[1] ? 1 : 0 } : undefined;
}

/** "NGC0224" as "NGC 224", "IC0275 NED01" as "IC 275 A". */
function readable(name) {
  const parts = /^([A-Z]+)0*(\d+)(?:-0*(\d+))?\s*(.*)$/.exec(name);
  if (!parts) return name;
  const [, catalogue, first, second, rest] = parts;
  const piece = /^NED0*(\d+)$/.exec(rest);
  const end = piece ? String.fromCharCode(64 + Number(piece[1])) : rest;
  return `${catalogue} ${first}${second ? `-${second}` : ''}${end ? ` ${end}` : ''}`;
}

function namesOf(row) {
  const common = row['Common names'].split(',').map((one) => one.trim()).filter(Boolean);
  const names = [...(FIRST[row.Name] ? [FIRST[row.Name]] : []), ...common, ...(EXTRA[row.Name] ?? [])];
  if (row.M) names.push(`M${Number(row.M)}`);
  names.push(readable(row.Name));
  for (const ic of row.IC.split(',').filter(Boolean)) names.push(readable(`IC${ic.trim()}`));
  return [...new Set(names)];
}

/** Unit vector of the pole: along the minor axis on the sky, tipped towards us by the inclination. */
function poleOf(row, stage, ra, dec) {
  const major = number(row.MajAx), minor = number(row.MinAx) ?? major;
  const ratio = Math.min(1, minor / major), own = stage <= -3 ? 0.59 : 0.2;
  const known = INCLINATIONS[row.Name];
  const cos = known ? Math.cos(radians(known.degrees)) : Math.sqrt(Math.max(0, Math.min(1, (ratio ** 2 - own ** 2) / (1 - own ** 2))));
  const sin = Math.sqrt(1 - cos ** 2);
  const angle = radians(known?.positionAngle ?? number(row.PosAng) ?? randomFor(row.Name, 1)() * 180);
  const towards = chart(ra, dec);
  const east = [-Math.sin(ra), Math.cos(ra), 0];
  const north = [-Math.sin(dec) * Math.cos(ra), -Math.sin(dec) * Math.sin(ra), Math.cos(dec)];
  // At right angles to the major axis, which lies at this angle from north through east.
  const across = north.map((v, i) => -Math.sin(angle) * v + Math.cos(angle) * east[i]);
  // The near side lies towards -side * across. The outline cannot tell which it is, so only the table can.
  let side = randomFor(row.Name, 2)() < 0.5 ? 1 : -1;
  const near = NEAR_SIDES[row.Name];
  if (near) side = dot(across, north.map((v, i) => Math.cos(radians(near.degrees)) * v + Math.sin(radians(near.degrees)) * east[i])) < 0 ? 1 : -1;
  return towards.map((v, i) => -cos * v + side * sin * across[i]);
}

const paths = process.argv.slice(2);
if (paths.length !== 2) throw new Error('Usage: node tools/catalogue/galaxies.mjs <NGC.csv> <addendum.csv>');
const rows = paths.flatMap((path) => table(readFileSync(path, 'utf8'), ';'));
const centres = CLUSTERS.map((cluster) => {
  const row = rows.find((one) => one.Name === cluster.centre);
  return chart(radians(sexagesimal(row.RA) * 15), radians(sexagesimal(row.Dec)));
});

const left = {
  'not a galaxy': 0, 'name seen before': 0, 'no position or size': 0, 'no magnitude': 0,
  'no velocity or measured distance': 0, 'too slow and no measured distance': 0, 'implausible size or brightness': 0,
};
const kept = [], keys = new Set(), sources = {};
let read = 0, noAngle = 0, noType = 0, fromVisual = 0;
for (const row of rows) {
  read++;
  if (row.Type !== 'G') { left['not a galaxy']++; continue; }
  if (keys.has(row.Name)) { left['name seen before']++; continue; }
  keys.add(row.Name);
  const ra = radians(sexagesimal(row.RA) * 15), dec = radians(sexagesimal(row.Dec)), major = number(row.MajAx);
  if (!Number.isFinite(ra + dec) || !(major > 0)) { left['no position or size']++; continue; }
  const blue = number(row['B-Mag']), visual = number(row['V-Mag']);
  const apparent = blue ?? (visual === undefined ? undefined : visual + 0.8);
  if (!Number.isFinite(apparent)) { left['no magnitude']++; continue; }

  const towards = chart(ra, dec);
  const redshift = number(row.Redshift);
  // Far off, RadVel is a relativistic velocity, not the c * z that the distance wants.
  const velocity = redshift !== undefined && (redshift > 0.03 || row.RadVel === '') ? redshift * LIGHT : number(row.RadVel);
  const cluster = CLUSTERS.find((one, i) => one.members?.includes(row.Name)
    || (velocity !== undefined && velocity < one.velocity && dot(towards, centres[i]) >= Math.cos(radians(one.degrees))));
  let mpc, uncertain = 0, measured = 1, from;
  if (DISTANCES[row.Name]) {
    mpc = DISTANCES[row.Name].mpc;
    from = 'table';
  } else if (cluster) {
    const random = randomFor(row.Name, 3);
    const normal = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
    mpc = cluster.mpc + Math.max(-2, Math.min(2, normal * cluster.depth));
    uncertain = 1;
    from = cluster.name;
  } else {
    if (velocity === undefined) { left['no velocity or measured distance']++; continue; }
    const corrected = velocity + 300 * dot(towards, APEX);
    if (corrected < SLOW) { left['too slow and no measured distance']++; continue; }
    const z = corrected / LIGHT;
    mpc = (corrected / HUBBLE) * (z > 0.03 ? 1 - ((1 + Q0) / 2) * z : 1);
    measured = 0;
    from = 'redshift';
  }

  const ratio = Math.min(1, (number(row.MinAx) ?? major) / major);
  const type = typeOf(row.Hubble) ?? { stage: ratio < 0.5 ? 3 : -2, bar: 0 };
  const galaxy = {
    key: row.Name, names: namesOf(row), ...type, uncertain, measured,
    at: towards.map((v) => v * mpc),
    magnitude: apparent - 5 * Math.log10(mpc) - 25,
    radius: mpc * radians(major / 60 / 2),
    axis: poleOf(row, type.stage, ra, dec),
  };
  if (galaxy.radius > 0.12 || galaxy.magnitude < -25 || galaxy.magnitude > -6) {
    left['implausible size or brightness']++;
    console.log(`left out: ${row.Name} radius ${galaxy.radius.toFixed(3)} Mpc, M ${galaxy.magnitude.toFixed(2)}, ${mpc.toFixed(1)} Mpc (${from}), ${row.MajAx}' B ${row['B-Mag']} V ${row['V-Mag']} v ${row.RadVel}`);
    continue;
  }
  if (row.PosAng === '') noAngle++;
  if (!typeOf(row.Hubble)) noType++;
  if (blue === undefined) fromVisual++;
  sources[from] = (sources[from] ?? 0) + 1;
  kept.push(galaxy);
}

// A galaxy's own number is nobody else's: the source cross-refers to some wrongly, and "NED01" may read like an "A".
const owners = new Map(kept.filter((galaxy) => !galaxy.key.includes(' NED')).map((galaxy) => [readable(galaxy.key), galaxy]));
for (const galaxy of kept) {
  galaxy.names = galaxy.names.flatMap((name) => {
    if ((owners.get(name) ?? galaxy) === galaxy) return [name];
    console.log(`${galaxy.key}: "${name}" is another galaxy's own name`);
    return name === readable(galaxy.key) ? [name.replace(/ ([A-Z])$/, (_, letter) => ` (${letter.charCodeAt(0) - 64})`)] : [];
  });
}

const count = kept.length;
writeColumns('galaxies.bin', 'SVGX', count, [
  ...[0, 1, 2].map((axis) => ['f32', (i) => kept[i].at[axis]]),
  ['i16', (i) => Math.round(kept[i].magnitude * 1000)],
  ['f32', (i) => kept[i].radius],
  ...[0, 1, 2].map((axis) => ['f32', (i) => kept[i].axis[axis]]),
  ['i8', (i) => kept[i].stage],
  ['u8', (i) => kept[i].bar],
  ['u8', (i) => kept[i].uncertain | (kept[i].measured << 1)],
]);
writeList('galaxy-names.json', kept.map((galaxy) => [galaxy.key, ...galaxy.names]));

console.log(`read ${read}, kept ${count}`);
console.log('left out:', left);
console.log('distances from:', sources);
console.log(`filled in: position angle ${noAngle}, type ${noType}, blue magnitude from visual ${fromVisual}`);
console.log('table entries not used:', Object.keys(DISTANCES).filter((name) => !kept.some((galaxy) => galaxy.key === name)));
halfMagnitudes('absolute blue magnitude', kept.map((galaxy) => galaxy.magnitude));
halfMagnitudes('apparent blue magnitude', kept.map((galaxy) => galaxy.magnitude + 5 * Math.log10(Math.hypot(...galaxy.at)) + 25));
const sorted = [...kept].sort((a, b) => a.magnitude - b.magnitude);
for (const galaxy of [...sorted.slice(0, 3), ...sorted.slice(-3)]) {
  console.log(`extreme: ${galaxy.key} M ${galaxy.magnitude.toFixed(2)} radius ${(galaxy.radius * 1000).toFixed(2)} kpc at ${Math.hypot(...galaxy.at).toFixed(3)} Mpc`);
}
