/**
 * Calibration sheets: strokes drawn to order (five squares, five lines of writing, …) with their timing, kept as an
 * ink document, and what the recognizer (shapes.js) makes of each. A page records them (Learn's calibrate/), and
 * tools/calibrate.mjs fits the recognizer's thresholds (shapes.js DEFAULTS) to them. No DOM.
 *
 * A sheet is an ink document in the file form (model.js), one page per prompt:
 *   page id   `<expected>~<variant>`: expected is the shape kind its strokes should become (shapes.js: 'circle',
 *             'square', 'arrow', 'arrowhead', 'quad', …) or 'ink' (they should stay as drawn: writing)
 *   stroke id `b<box>.<rest>`: the box of the prompt it was drawn in, from 0
 *   stroke    also (readers that don't know them ignore them):
 *     t       ms since the pen touched, one per point
 *     up      ms since the pen touched when it lifted
 *     hold    ms the pen stayed still (within HOLD_PX screen px) before it lifted
 *
 *   expectedOf(pageId) → kind | null       null: the strokes should stay ink
 *   boxOf(strokeId) → box | -1
 *   asSeen(stroke) → p                     the points the recognizer would have had (memory form, units): a stroke
 *                                          held HOLD_MS or longer only up to the moment the hold fired; else all
 *   samples(doc) → [sample]                every stroke to judge, in order: { page, box, id, expected, p, near }
 *       near: the strokes drawn before it in the same box (the page around it, as the pad passes it: the writing for
 *       the letter height, the line an arrowhead goes on). In an 'arrowhead' prompt only each box's last stroke is a
 *       sample (the strokes before it are its line); in every other prompt each stroke is one, but for a slip of the pen
 *       in a shape's prompt (a stroke under SLIP units both ways: no figure was drawn).
 *   judge(sample, thresholds) → kind | null          what recognize() makes of it
 *   correct(kind, expected) → boolean      the kind expected, or a special case of it the prompt's figure comes out
 *                                          as when drawn so (ALSO: a rhombus drawn standing on a corner with equal
 *                                          diagonals is a square); for writing, ink or a straight line (a held "l" or
 *                                          "1" is a line on purpose: the writing guard is for figures, arrows, "V"s)
 *   tally(samples, thresholds) → Map(page → { expected, n, ok, got: Map(kind | 'ink' → count) })
 *   cost(samples, thresholds, { weight }) → number   the misjudged samples, a stroke of writing that snaps counting
 *                                          `weight` (default 3) and a missed shape 1
 */
import { readStroke } from './model.js';
import { recognize, HOLD_MS } from './shapes.js';

export const INK = 'ink';
export const SLIP = 10;
/** Kinds also right for a prompt: special cases of its figure. */
export const ALSO = Object.freeze({ rhombus: Object.freeze(['square']) });

export function expectedOf(pageId) {
  const kind = String(pageId).split('~')[0];
  return kind === INK ? null : kind;
}

export function boxOf(strokeId) {
  const m = /^b(\d+)\./.exec(String(strokeId));
  return m ? Number(m[1]) : -1;
}

export function asSeen(stroke) {
  const s = readStroke(stroke);
  const { t, up, hold } = stroke;
  if (!Array.isArray(t) || t.length !== s.p.length / 3 || !(hold >= HOLD_MS) || !(up >= 0)) return s.p;
  const fired = up - hold + HOLD_MS;
  let n = 0;
  while (n < t.length && t[n] <= fired) n++;
  return s.p.slice(0, Math.max(2, n) * 3);
}

export function samples(doc) {
  const out = [];
  for (const pg of doc?.pages ?? []) {
    if (typeof pg?.id !== 'string' || !pg.id.includes('~')) continue;
    const expected = expectedOf(pg.id);
    const boxes = new Map();
    for (const s of pg.strokes ?? []) {
      if (!s || !Array.isArray(s.p) || s.p.length < 6 || s.p.length % 3) continue;
      const box = boxOf(s.id);
      if (box < 0) continue;
      if (!boxes.has(box)) boxes.set(box, []);
      boxes.get(box).push(s);
    }
    for (const [box, strokes] of [...boxes].sort((a, b) => a[0] - b[0])) {
      const near = [];
      strokes.forEach((s, i) => {
        const p = asSeen(s);
        const slip = expected !== null && extent(p) < SLIP;
        if (!slip && (expected !== 'arrowhead' || i === strokes.length - 1)) out.push({ page: pg.id, box, id: s.id, expected, p, near: near.slice() });
        near.push({ p: readStroke(s).p });
      });
    }
  }
  return out;
}

/** The larger side of the points' box. */
function extent(p) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i + 1 < p.length; i += 3) {
    x0 = Math.min(x0, p[i]);
    x1 = Math.max(x1, p[i]);
    y0 = Math.min(y0, p[i + 1]);
    y1 = Math.max(y1, p[i + 1]);
  }
  return Math.max(x1 - x0, y1 - y0);
}

export const judge = (sample, thresholds = null) => recognize(sample.p, { near: sample.near, thresholds })?.kind ?? null;

export const correct = (kind, expected) =>
  kind === expected || (expected === null ? kind === 'line' : kind !== null && (ALSO[expected]?.includes(kind) ?? false));

export function tally(list, thresholds = null) {
  const out = new Map();
  for (const s of list) {
    if (!out.has(s.page)) out.set(s.page, { expected: s.expected, n: 0, ok: 0, got: new Map() });
    const row = out.get(s.page);
    const kind = judge(s, thresholds);
    row.n++;
    if (correct(kind, s.expected)) row.ok++;
    const key = kind ?? INK;
    row.got.set(key, (row.got.get(key) ?? 0) + 1);
  }
  return out;
}

export function cost(list, thresholds = null, { weight = 3 } = {}) {
  let c = 0;
  for (const s of list) if (!correct(judge(s, thresholds), s.expected)) c += s.expected === null ? weight : 1;
  return c;
}
