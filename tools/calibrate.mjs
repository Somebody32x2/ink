#!/usr/bin/env node
/**
 * Fits the shape recognizer's thresholds (src/shapes.js DEFAULTS) to calibration sheets (src/calibration.js): strokes
 * drawn to order, each with the kind it should become, or writing that should stay ink.
 *
 *   node tools/calibrate.mjs <sheet>… [--weight 3] [--only KEY,KEY] [--skip KEY,KEY] [--passes 4] [--write]
 *     sheet     a file (an ink document as stored, or a server's { version, doc } answer), an http(s) URL of one, or -
 *               for stdin
 *     --weight  what a stroke of writing that snaps costs, against 1 for a missed shape (default 3)
 *     --only / --skip   the DEFAULTS names searched (default: all)
 *     --write   puts the fitted values into src/shapes.js
 *
 * Prints what the current thresholds make of every prompt (a confusion row each), then searches: coordinate descent,
 * each threshold in turn tried over a grid from a quarter to four times its value, kept where it lowers the cost; a value
 * changes only on a strict gain, to the middle of the best run of grid values (so it doesn't sit on the edge of the
 * strokes it was fitted to). Ends with the accuracy per prompt before and after and the changed DEFAULTS.
 *
 * As a module: fit(samples, { start, keys, weight, passes }) → { thresholds, changed, before, after }
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULTS } from '../src/shapes.js';
import { samples as samplesOf, tally, cost, INK } from '../src/calibration.js';

const SHAPES = fileURLToPath(new URL('../src/shapes.js', import.meta.url));
const STEPS = 33; // grid values from a quarter to four times
const DEGREES = new Set(['STRAIGHT', 'SPIKE', 'SHAFT_TURN', 'BARB_BACK', 'BARB_ONE', 'BARB_LEAST', 'V_MIN_OPEN', 'V_MAX_OPEN', 'V_OPEN', 'ATTACH_ANGLE']);
const SHARES = new Set(['OVAL_SKEW', 'SMALL_ROUND', 'V_EVEN', 'V_ALONE', 'POLY_BETTER', 'ELL_THIN', 'HEAD_MIN', 'HEAD_MAX', 'ARROW_OPEN', 'MIN_TURNS']);
const INTEGERS = new Set(['LETTER_COUNT']);

const nice = (v) => Number(v.toPrecision(3));

/** The values tried for `key` around `v`: a quarter to four times, kept in the threshold's range. */
export function grid(key, v) {
  const out = new Set();
  for (let i = 0; i < STEPS; i++) {
    let x = v * 4 ** (-1 + (2 * i) / (STEPS - 1));
    if (DEGREES.has(key)) x = Math.min(179, Math.max(1, x));
    if (SHARES.has(key)) x = Math.min(1, x);
    if (key === 'MAX_TURNS') x = Math.max(1, x);
    x = INTEGERS.has(key) ? Math.max(1, Math.round(x)) : nice(x);
    out.add(x);
  }
  out.add(v);
  return [...out].sort((a, b) => a - b);
}

export function fit(list, { start = DEFAULTS, keys = Object.keys(DEFAULTS), weight = 3, passes = 4, log = null } = {}) {
  const t = { ...DEFAULTS, ...start };
  const before = cost(list, t, { weight });
  let now = before;
  for (let pass = 0; pass < passes; pass++) {
    let moved = false;
    for (const key of keys) {
      const was = t[key];
      const tried = grid(key, was).map((v) => ({ v, c: cost(list, { ...t, [key]: v }, { weight }) }));
      const best = Math.min(...tried.map((x) => x.c));
      if (best >= now) continue;
      // the run of best values nearest the old one; its middle
      const runs = [];
      tried.forEach((x, i) => {
        if (x.c !== best) return;
        if (runs.length && runs[runs.length - 1].end === i - 1) runs[runs.length - 1].end = i;
        else runs.push({ start: i, end: i });
      });
      const gap = (r) => Math.min(...[r.start, r.end].map((i) => Math.abs(Math.log(tried[i].v / was))));
      const run = runs.reduce((a, b) => (gap(b) < gap(a) ? b : a));
      t[key] = tried[(run.start + run.end) >> 1].v;
      log?.(`  ${key}: ${was} → ${t[key]}  (cost ${now} → ${best})`);
      now = best;
      moved = true;
    }
    if (!moved) break;
  }
  const changed = Object.keys(DEFAULTS).filter((k) => t[k] !== (start[k] ?? DEFAULTS[k]));
  return { thresholds: t, changed, before, after: now };
}

/** The sheet's document from a stored file or a server's { version, doc } answer. */
export const docOf = (json) => (json && Array.isArray(json.pages) ? json : json?.doc ?? null);

async function load(src) {
  if (src === '-') {
    const chunks = [];
    for await (const c of process.stdin) chunks.push(c);
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }
  if (/^https?:\/\//.test(src)) {
    const res = await fetch(src);
    if (!res.ok) throw new Error(`${src}: HTTP ${res.status}`);
    return res.json();
  }
  return JSON.parse(await readFile(src, 'utf8'));
}

/** src/shapes.js with `values` written into DEFAULTS. */
export function rewrite(source, values) {
  let out = source;
  for (const [key, v] of Object.entries(values)) {
    const re = new RegExp(`^(\\s*${key}: )-?[\\d.e+-]+(,)`, 'm');
    if (!re.test(out)) throw new Error(`DEFAULTS.${key} not found in shapes.js`);
    out = out.replace(re, `$1${v}$2`);
  }
  return out;
}

const pct = (ok, n) => (n ? `${Math.round((100 * ok) / n)}%` : '-');
const pad = (s, n) => String(s).padEnd(n);

function confusion(list, thresholds) {
  const rows = tally(list, thresholds);
  const w = Math.max(6, ...[...rows.keys()].map((k) => k.length));
  const lines = [`  ${pad('prompt', w)}  ${pad('want', 15)} ${pad('n', 4)} ${pad('ok', 5)} got`];
  for (const [page, r] of rows) {
    const got = [...r.got].sort((a, b) => b[1] - a[1]).map(([k, c]) => `${k} ${c}`).join(', ');
    lines.push(`  ${pad(page, w)}  ${pad(r.expected ?? INK, 15)} ${pad(r.n, 4)} ${pad(pct(r.ok, r.n), 5)} ${got}`);
  }
  return { rows, text: lines.join('\n') };
}

async function main(argv) {
  const args = [];
  const opt = { weight: 3, passes: 4, only: null, skip: [], write: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--write') opt.write = true;
    else if (a === '--weight') opt.weight = Number(argv[++i]);
    else if (a === '--passes') opt.passes = Number(argv[++i]);
    else if (a === '--only') opt.only = argv[++i].split(',');
    else if (a === '--skip') opt.skip = argv[++i].split(',');
    else if (a === '-h' || a === '--help') return void console.log(USAGE);
    else args.push(a);
  }
  if (!args.length) return void console.log(USAGE);
  const keys = (opt.only ?? Object.keys(DEFAULTS)).filter((k) => !opt.skip.includes(k));
  for (const k of keys) if (!(k in DEFAULTS)) throw new Error(`No threshold ${k} in DEFAULTS.`);
  const list = [];
  for (const src of args) {
    const doc = docOf(await load(src));
    if (!doc) throw new Error(`${src}: not an ink document`);
    list.push(...samplesOf(doc));
  }
  if (!list.length) throw new Error('No samples: the sheets hold no strokes in prompts.');
  console.log(`${args.length} sheet${args.length === 1 ? '' : 's'}, ${list.length} samples (a stroke of writing that snaps costs ${opt.weight}, a missed shape 1)\n`);
  const old = confusion(list, null);
  console.log(`With the current thresholds:\n${old.text}\n\nSearching ${keys.length} thresholds…`);
  const res = fit(list, { keys, weight: opt.weight, passes: opt.passes, log: console.log });
  if (!res.changed.length) {
    console.log(`\nNo change lowers the cost (${res.before}).`);
    return;
  }
  const next = tally(list, res.thresholds);
  const w = Math.max(6, ...[...old.rows.keys()].map((k) => k.length));
  console.log(`\nCost ${res.before} → ${res.after}. Per prompt:\n  ${pad('prompt', w)}  before  after`);
  for (const [page, r] of old.rows) console.log(`  ${pad(page, w)}  ${pad(pct(r.ok, r.n), 7)} ${pct(next.get(page).ok, r.n)}`);
  console.log('\nDEFAULTS:');
  for (const k of res.changed) console.log(`  ${k}: ${DEFAULTS[k]} → ${res.thresholds[k]}`);
  if (!opt.write) {
    console.log('\nRun again with --write to put them into src/shapes.js.');
    return;
  }
  const values = Object.fromEntries(res.changed.map((k) => [k, res.thresholds[k]]));
  await writeFile(SHAPES, rewrite(await readFile(SHAPES, 'utf8'), values));
  console.log(`\nWritten to ${path.relative(process.cwd(), SHAPES)}. Run npm test, then copy shapes.js to the vendored copies.`);
}

const USAGE = 'node tools/calibrate.mjs <sheet.json | URL | ->… [--weight 3] [--only KEY,KEY] [--skip KEY,KEY] [--passes 4] [--write]';

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
