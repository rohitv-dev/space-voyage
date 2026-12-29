// Turns the HYG star table into public/catalogue/stars.bin and star-names.json.
// Run: node tools/catalogue/stars.mjs <hyg.csv.gz>
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { decodeSpectrum, encodeSpectrum } from '../../src/world/catalogue/spectral.ts';
import { halfMagnitudes, table, writeColumns, writeList } from './common.mjs';
import { spectrumOf } from './spectrum.mjs';

const LY_PER_PARSEC = 3.26156;
/** Light-years within which two stars are shown as one. */
const TOGETHER = 0.05;
/** Stars of unknown distance are kept only if brighter than this. */
const SEEN = 6.5;
/** Light-years. Estimates beyond this are not believed: dust and odd spectra push them far out. */
const FARTHEST = 5000;
/** Parsecs known better than the table has them, by Hipparcos number. */
const BETTER = {
  // Beta Phoenicis: parallax 17.63 mas, from the note in SIMBAD quoted by the HYG 4.4 read-me.
  5165: 56.7,
};

// Typical absolute visual magnitudes, rounded, after Schmidt-Kaler 1982 (Landolt-Boernstein VI/2b) and
// Allen's Astrophysical Quantities (Cox 2000, ch. 15). Between the columns they are interpolated.
const TYPES = ['O5', 'B0', 'B5', 'A0', 'A5', 'F0', 'F5', 'G0', 'G5', 'K0', 'K5', 'M0', 'M5'];
const ABSOLUTE = {
  V: [-5.7, -4.0, -1.2, 0.6, 1.9, 2.7, 3.5, 4.4, 5.1, 5.9, 7.3, 8.8, 12.3],
  IV: [-6.0, -4.6, -1.7, 0.3, 1.3, 2.1, 2.4, 3.0, 3.1, 3.1, 3.1, 3.1, 3.1],
  III: [-6.3, -5.1, -2.2, 0.0, 0.7, 1.5, 1.6, 1.0, 0.9, 0.7, -0.2, -0.4, -0.3],
  II: [-6.4, -5.4, -4.0, -3.1, -2.6, -2.3, -2.2, -2.1, -2.1, -2.1, -2.2, -2.3, -2.5],
  Ib: [-6.3, -5.8, -5.0, -5.0, -4.8, -4.8, -4.6, -4.6, -4.6, -4.3, -4.4, -4.5, -4.8],
  Iab: [-6.6, -6.4, -6.0, -5.8, -6.0, -6.4, -6.2, -6.0, -5.8, -5.6, -5.6, -5.6, -5.6],
  Ia: [-6.8, -6.9, -7.0, -7.1, -7.7, -8.2, -8.0, -8.0, -8.0, -8.0, -7.5, -7.0, -7.0],
};
// Typical B-V of main-sequence stars, from the same tables.
const COLOURS = [-0.33, -0.30, -0.17, -0.02, 0.15, 0.30, 0.44, 0.58, 0.68, 0.81, 1.15, 1.40, 1.64];

/** The class letter and number of a spectral type as a place among TYPES, or undefined. */
function typeOf(spectrum) {
  const found = /^[sdg]*([OBAFGKM])(\d(\.\d)?)?/.exec(spectrum);
  if (!found) return undefined;
  const place = 'OBAFGKM'.indexOf(found[1]) * 2 - 1 + Number(found[2] ?? 5) / 5;
  return Math.min(TYPES.length - 1, Math.max(0, place));
}
const between = (values, place) => {
  const low = Math.floor(place), high = Math.min(low + 1, values.length - 1);
  return values[low] + (values[high] - values[low]) * (place - low);
};
/** With no class given, a giant: stars too far for a parallax are seldom dwarfs. No type at all: K0. */
function absoluteOf(spectrum) {
  if (spectrum.startsWith('W')) return -5; // Wolf-Rayet
  const luminosity = /Ia0|Iab|Ia|Ib|III|II|IV|I|V/.exec(spectrum.split('+')[0].replace(/^[sdg]*[A-Z][\d./]*/, ''))?.[0];
  const row = ABSOLUTE[luminosity === 'Ia0' ? 'Ia' : luminosity === 'I' ? 'Iab' : luminosity ?? 'III'];
  return between(row, typeOf(spectrum) ?? TYPES.indexOf('K0'));
}

const GREEK = {
  Alp: 'Alpha', Bet: 'Beta', Gam: 'Gamma', Del: 'Delta', Eps: 'Epsilon', Zet: 'Zeta', Eta: 'Eta', The: 'Theta',
  Iot: 'Iota', Kap: 'Kappa', Lam: 'Lambda', Mu: 'Mu', Nu: 'Nu', Xi: 'Xi', Omi: 'Omicron', Pi: 'Pi', Rho: 'Rho',
  Sig: 'Sigma', Tau: 'Tau', Ups: 'Upsilon', Phi: 'Phi', Chi: 'Chi', Psi: 'Psi', Ome: 'Omega',
};
/** Constellations: abbreviation and the form used after a letter or number. */
const OF = Object.fromEntries(`And Andromedae,Ant Antliae,Aps Apodis,Aqr Aquarii,Aql Aquilae,Ara Arae,Ari Arietis,Aur Aurigae,
Boo Bootis,Cae Caeli,Cam Camelopardalis,Cnc Cancri,CVn Canum Venaticorum,CMa Canis Majoris,CMi Canis Minoris,Cap Capricorni,
Car Carinae,Cas Cassiopeiae,Cen Centauri,Cep Cephei,Cet Ceti,Cha Chamaeleontis,Cir Circini,Col Columbae,Com Comae Berenices,
CrA Coronae Australis,CrB Coronae Borealis,Crv Corvi,Crt Crateris,Cru Crucis,Cyg Cygni,Del Delphini,Dor Doradus,Dra Draconis,
Equ Equulei,Eri Eridani,For Fornacis,Gem Geminorum,Gru Gruis,Her Herculis,Hor Horologii,Hya Hydrae,Hyi Hydri,Ind Indi,
Lac Lacertae,Leo Leonis,LMi Leonis Minoris,Lep Leporis,Lib Librae,Lup Lupi,Lyn Lyncis,Lyr Lyrae,Men Mensae,Mic Microscopii,
Mon Monocerotis,Mus Muscae,Nor Normae,Oct Octantis,Oph Ophiuchi,Ori Orionis,Pav Pavonis,Peg Pegasi,Per Persei,Phe Phoenicis,
Pic Pictoris,Psc Piscium,PsA Piscis Austrini,Pup Puppis,Pyx Pyxidis,Ret Reticuli,Sge Sagittae,Sgr Sagittarii,Sco Scorpii,
Scl Sculptoris,Sct Scuti,Ser Serpentis,Sex Sextantis,Tau Tauri,Tel Telescopii,Tri Trianguli,TrA Trianguli Australis,
Tuc Tucanae,UMa Ursae Majoris,UMi Ursae Minoris,Vel Velorum,Vir Virginis,Vol Volantis,Vul Vulpeculae`
  .split(/,\s*/).map((one) => [one.slice(0, one.indexOf(' ')), one.slice(one.indexOf(' ') + 1)]));
/** Well-known second names, by proper name. */
const ALIASES = { 'Rigil Kentaurus': ['Alpha Centauri'], Polaris: ['Pole Star', 'North Star'], Sirius: ['Dog Star'] };

function namesOf(row) {
  const names = [];
  if (row.proper) names.push(row.proper, ...(ALIASES[row.proper] ?? []));
  const constellation = OF[row.con];
  if (constellation && row.bayer) {
    const [letter, number] = row.bayer.split('-'), after = number ? `-${number}` : '';
    names.push(`${GREEK[letter] ?? letter}${after} ${constellation}`, `${row.bayer} ${row.con}`);
  }
  if (constellation && row.flam) names.push(`${row.flam} ${constellation}`);
  const gliese = /^(?:Gl|GJ)\s*(.+)$/.exec(row.gl.trim())?.[1];
  // The first of a pair also goes by the number alone.
  if (gliese) names.push(...new Set([`Gliese ${gliese.replace(/(\d)\s*A$/, '$1')}`, `Gliese ${gliese}`]));
  return names;
}

const [path] = process.argv.slice(2);
if (!path) throw new Error('Usage: node tools/catalogue/stars.mjs <hyg.csv.gz>');
const rows = table(gunzipSync(readFileSync(path)).toString('utf8'), ',');

const left = { 'the Sun': 0, 'no distance, too faint': 0, 'bad row': 0, 'merged into a brighter star': 0 };
const found = [];
let estimated = 0, colourGuessed = 0;
for (const row of rows) {
  const id = Number(row.id), distance = Number(row.dist), mag = Number(row.mag);
  if (row.proper === 'Sol') { left['the Sun']++; continue; }
  const star = { id, hip: Number(row.hip), hd: Number(row.hd), names: namesOf(row), uncertain: 0 };
  const better = BETTER[star.hip];
  if (better || distance >= 100000) {
    if (!better && !(mag < SEEN)) { left['no distance, too faint']++; continue; }
    const a = (Number(row.ra) * 15 * Math.PI) / 180, d = (Number(row.dec) * Math.PI) / 180;
    const parsecs = better ?? Math.min(FARTHEST / LY_PER_PARSEC, 10 ** ((mag - absoluteOf(row.spect) + 5) / 5));
    star.magnitude = mag - 5 * Math.log10(parsecs) + 5;
    star.at = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)].map((v) => v * parsecs * LY_PER_PARSEC);
    star.uncertain = better ? 0 : 1;
  } else {
    star.magnitude = Number(row.absmag);
    star.at = [row.x, row.y, row.z].map((v) => Number(v) * LY_PER_PARSEC);
  }
  if (!(distance > 0) || ![id, mag, star.magnitude, ...star.at].every(Number.isFinite)) { left['bad row']++; continue; }
  const place = typeOf(row.spect);
  star.colour = row.ci !== '' ? Number(row.ci) : place === undefined ? 0.6 : between(COLOURS, place);
  if (row.ci === '') colourGuessed++;
  const spectrum = spectrumOf(row.spect);
  star.spectrum = encodeSpectrum(spectrum);
  // Every O and B class must be in the table of codes.
  if (spectrum?.letter === 'O' || spectrum?.letter === 'B') {
    const back = decodeSpectrum(star.spectrum);
    const luminosity = spectrum.luminosity === 'Ia0' ? 'Ia' : spectrum.luminosity;
    if (back?.letter !== spectrum.letter || back.subtype !== spectrum.subtype || back.luminosity !== luminosity) {
      throw new Error(`No code for the spectral type ${row.spect} of star ${id}`);
    }
  }
  found.push(star);
}

// Brightest first, each star joins the nearest one already kept that is close enough, or is kept itself.
const cells = new Map();
const cell = (at, x = 0, y = 0, z = 0) => `${Math.floor(at[0] / TOGETHER) + x},${Math.floor(at[1] / TOGETHER) + y},${Math.floor(at[2] / TOGETHER) + z}`;
const kept = [];
for (const star of [...found].sort((a, b) => a.magnitude - b.magnitude || a.id - b.id)) {
  let near, closest = TOGETHER;
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
    for (const other of cells.get(cell(star.at, x, y, z)) ?? []) {
      const apart = Math.hypot(...star.at.map((v, i) => v - other.at[i]));
      if (apart < closest) { closest = apart; near = other; }
    }
  }
  if (near) {
    // Its numbers have no column left, so they become names.
    const numbers = [star.hip && `HIP ${star.hip}`, star.hd && `HD ${star.hd}`].filter(Boolean);
    near.names = [...new Set([...near.names, ...star.names, ...numbers])];
    left['merged into a brighter star']++;
    continue;
  }
  const key = cell(star.at);
  if (!cells.has(key)) cells.set(key, []);
  cells.get(key).push(star);
  kept.push(star);
}
kept.sort((a, b) => a.id - b.id);

const count = kept.length;
const thousandths = (v) => Math.max(-32768, Math.min(32767, Math.round(v * 1000)));
writeColumns('stars.bin', 'SVST', count, [
  ...[0, 1, 2].map((axis) => ['f32', (i) => kept[i].at[axis]]),
  ['i16', (i) => thousandths(kept[i].magnitude)],
  ['i16', (i) => thousandths(kept[i].colour)],
  ['u32', (i) => kept[i].id],
  ['u32', (i) => kept[i].hip],
  ['u32', (i) => kept[i].hd],
  ['u8', (i) => kept[i].uncertain],
  ['u8', (i) => kept[i].spectrum],
]);
const named = kept.filter((star) => star.names.length);
writeList('star-names.json', named.map((star) => [star.id, ...star.names]));

estimated = kept.filter((star) => star.uncertain).length;
console.log(`read ${rows.length}, kept ${count}, named ${named.length}, distance estimated ${estimated}, colour filled in ${colourGuessed}`);
console.log(`spectral class known ${kept.filter((star) => star.spectrum).length}`);
console.log('left out:', left);
const apparent = (star) => star.magnitude + 5 * Math.log10(Math.hypot(...star.at) / LY_PER_PARSEC) - 5;
halfMagnitudes('apparent visual magnitude', kept.map(apparent));
halfMagnitudes('absolute visual magnitude', kept.map((star) => star.magnitude));
const sorted = [...kept].sort((a, b) => a.magnitude - b.magnitude);
for (const star of [...sorted.slice(0, 3), ...sorted.slice(-3)]) {
  console.log(`extreme: id ${star.id} ${star.names[0] ?? ''} M ${star.magnitude.toFixed(2)} at ${Math.hypot(...star.at).toFixed(1)} ly${star.uncertain ? ' (estimated)' : ''}`);
}
