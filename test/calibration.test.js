/** Calibration sheets (calibration.js) and the threshold fitter (tools/calibrate.mjs). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { samples, asSeen, cost, tally, correct } from '../src/calibration.js';
import { DEFAULTS, HOLD_MS } from '../src/shapes.js';
import { fit, rewrite, docOf } from '../tools/calibrate.mjs';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/calibration.json', import.meta.url), 'utf8'));
const line = (id, x0, y0, x1, y1, n = 20) => ({
  id,
  c: 0,
  w: 2.6,
  p: Array.from({ length: n + 1 }, (_, i) => [Math.round((x0 + ((x1 - x0) * i) / n) * 10), Math.round((y0 + ((y1 - y0) * i) / n) * 10), 50]).flat(),
});

test('a held stroke is judged as the pad saw it when the hold fired; one never held whole', () => {
  // 100 points, 10 ms apart (creeping on within the hold's few px); still from t 190, lifted at 1000: the hold fired
  // at 190 + HOLD_MS, and the points after it were never recognized
  const s = { ...line('b0.a', 0, 0, 99, 0, 99), t: Array.from({ length: 100 }, (_, i) => i * 10), up: 1000, hold: 1000 - 190 };
  const fired = 190 + HOLD_MS;
  assert.ok(fired < 990);
  assert.equal(asSeen(s).length / 3, Math.floor(fired / 10) + 1);
  assert.equal(asSeen({ ...s, hold: HOLD_MS - 1 }).length / 3, 100, 'not held long enough: all of it');
  assert.equal(asSeen({ ...s, t: undefined }).length / 3, 100, 'no timing: all of it');
  assert.deepEqual(asSeen(s).slice(0, 3), [0, 0, 0.5], 'in units');
});

test('samples: each stroke in its box with the strokes before it as its page; an arrowhead prompt judges only the head', () => {
  const doc = {
    pages: [
      { id: 'ink~line', h: 150, strokes: [line('b1.c', 0, 0, 10, 10), line('b0.a', 0, 0, 10, 10), line('b0.b', 20, 0, 30, 10), line('nobox', 0, 0, 5, 5)] },
      { id: 'arrowhead~v', h: 300, strokes: [line('b0.shaft', 0, 0, 200, 0), line('b0.head', 180, -15, 200, 0)] },
      { id: 'p1', h: 720, strokes: [line('b0.x', 0, 0, 50, 0)] },
    ],
  };
  const got = samples(doc).map((s) => [s.page, s.box, s.id, s.expected, s.near.length]);
  assert.deepEqual(got, [
    ['ink~line', 0, 'b0.a', null, 0],
    ['ink~line', 0, 'b0.b', null, 1],
    ['ink~line', 1, 'b1.c', null, 0],
    ['arrowhead~v', 0, 'b0.head', 'arrowhead', 1],
  ]);
  assert.equal(docOf({ version: 3, doc }), doc, 'a server answer');
  assert.equal(docOf(doc), doc, 'a stored document');
});

test('a rhombus prompt takes a diamond (a square on its corner); a slip of the pen in a shape\'s box is no sample', () => {
  assert.ok(correct('square', 'rhombus'));
  assert.ok(!correct('rect', 'rhombus'));
  assert.ok(!correct('rhombus', 'square'), 'a square prompt wants a square');
  assert.ok(!correct(null, 'rhombus'));
  const doc = { pages: [{ id: 'rhombus~1', h: 300, strokes: [line('b0.slip', 10, 10, 13, 12), line('b0.side', 0, 0, 100, 0)] }] };
  assert.deepEqual(samples(doc).map((s) => [s.id, s.near.length]), [['b0.side', 1]]);
});

test('the fitter brings deliberately mis-set thresholds back: squares snap again, an "o" in writing stays ink', () => {
  const list = samples(fixture);
  assert.equal(cost(list), 0, 'the fixture is right with the defaults');
  const wrong = { TOL_SQUARE: 0.02, LETTER_K: 0.5 };
  const before = tally(list, wrong);
  assert.ok(before.get('square~1').ok < 5);
  assert.ok(before.get('ink~o').ok < before.get('ink~o').n, 'the "o" snaps');
  const res = fit(list, { start: wrong, keys: ['TOL_SQUARE', 'LETTER_K'] });
  assert.ok(res.before > 0);
  assert.equal(res.after, 0);
  assert.deepEqual(res.changed.sort(), ['LETTER_K', 'TOL_SQUARE']);
  const after = tally(list, res.thresholds);
  for (const [, r] of after) assert.equal(r.ok, r.n);
  // nothing to gain from the defaults: nothing moves
  assert.deepEqual(fit(list, { keys: ['TOL_SQUARE', 'TOL_RECT', 'LETTER_K', 'MIN_SHAPE'] }).changed, []);
});

test('--write puts fitted values into the DEFAULTS of shapes.js and nothing else', () => {
  const src = readFileSync(new URL('../src/shapes.js', import.meta.url), 'utf8');
  assert.equal(rewrite(src, { TOL_SQUARE: DEFAULTS.TOL_SQUARE, SMALL: DEFAULTS.SMALL }), src);
  const next = rewrite(src, { TOL_SQUARE: 0.091, SMALL: 70 });
  const changed = next.split('\n').filter((l, i) => l !== src.split('\n')[i]);
  assert.deepEqual(changed.map((l) => l.trim().split(' //')[0]), ['SMALL: 70,', 'TOL_SQUARE: 0.091,']);
  assert.throws(() => rewrite(src, { NOPE: 1 }), /NOPE/);
});
