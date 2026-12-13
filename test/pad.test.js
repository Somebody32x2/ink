/** The pad's pure parts: sizes from this device's prefs, and screen points in page units at any zoom and scroll. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SIZES, HL_SIZES } from '../src/model.js';
import { widthOf, toUnits, SIZE_RANGE, roomFor } from '../src/pad.js';
import { WIDTH, MAX_H } from '../src/model.js';

test('sizes come from the slider prefs; older prefs with a 3-step index keep their sizes', () => {
  assert.equal(widthOf({ penW: 3.3 }, false), 3.3);
  assert.equal(widthOf({ hlW: 21 }, true), 21);
  // the old cycle stored an index: 0 / 1 / 2
  for (const i of [0, 1, 2]) {
    assert.equal(widthOf({ size: i }, false), SIZES[i]);
    assert.equal(widthOf({ hlSize: i }, true), HL_SIZES[i]);
  }
  // a new size wins over an old index, and the pen's never leaks into the highlighter's
  assert.equal(widthOf({ size: 2, penW: 1 }, false), 1);
  assert.equal(widthOf({ penW: 5 }, true), HL_SIZES[1]);
  assert.equal(widthOf({}, false), SIZES[1]);
  assert.equal(widthOf(null, true), HL_SIZES[1]);
  // out of range or garbage
  assert.equal(widthOf({ penW: 99 }, false), SIZE_RANGE.pen.max);
  assert.equal(widthOf({ penW: 0.01 }, false), SIZE_RANGE.pen.min);
  assert.equal(widthOf({ penW: 'x', size: 7 }, false), SIZES[1]);
  // every old size fits its slider
  for (const w of SIZES) assert.ok(w >= SIZE_RANGE.pen.min && w <= SIZE_RANGE.pen.max);
  for (const w of HL_SIZES) assert.ok(w >= SIZE_RANGE.hl.min && w <= SIZE_RANGE.hl.max);
});

/**
 * Full screen as laid out: the scroller at (80, 120) with 16 px padding, the pages `inner` × zoom wide (centered
 * when narrower), a 1 px border, the second page 12 px below the first, the scroller scrolled by (sx, sy).
 * Returns where the second page's canvas shows and where a point in units appears on screen.
 */
function layout({ zoom, sx, sy, inner = 1308, h = 720, firstH = 720 }) {
  const sheetsW = inner * zoom;
  const center = Math.max(0, (inner - sheetsW) / 2);
  const width = sheetsW - 2; // border-box page: the canvas is the inside
  const scale = width / 1000;
  const firstOuter = firstH * scale + 2;
  const rect = { left: 80 + 16 + center - sx + 1, top: 120 + 16 + firstOuter + 12 - sy + 1, width, height: h * scale };
  return { rect, at: (u, v) => [rect.left + u * scale, rect.top + v * scale] };
}

test('a point on screen lands under the pen at 50, 100 and 250 % with the paper scrolled', () => {
  for (const zoom of [0.5, 1, 2.5]) {
    for (const [sx, sy] of [[0, 0], [0, 900], [1700, 2300]]) {
      const { rect, at } = layout({ zoom, sx, sy, h: 1200 });
      for (const [u, v] of [[0, 0], [500, 600], [1000, 1200], [12.5, 1187.3]]) {
        const [x, y] = toUnits(...at(u, v), rect, 1200);
        assert.ok(Math.abs(x - u) < 1e-9 && Math.abs(y - v) < 1e-9, `zoom ${zoom}, scroll ${sx},${sy}: ${u},${v} → ${x},${y}`);
      }
    }
  }
});

test('mid-pinch the canvas shows scaled by a transform: its box still maps exactly', () => {
  const { rect, at } = layout({ zoom: 1, sx: 0, sy: 300 });
  // a pinch draws the sheets scaled by k around the scroller's corner, before the zoom is applied
  const k = 1.6;
  const ox = 96;
  const oy = 136;
  const shown = { left: ox + (rect.left - ox) * k, top: oy + (rect.top - oy) * k, width: rect.width * k, height: rect.height * k };
  const [px, py] = at(640, 410);
  const [x, y] = toUnits(ox + (px - ox) * k, oy + (py - oy) * k, shown, 720);
  assert.ok(Math.abs(x - 640) < 1e-9 && Math.abs(y - 410) < 1e-9);
});

test('a page under a picture leaves room to write under it, on the ruling', () => {
  assert.equal(roomFor(500, 480), 1000);
  assert.equal(roomFor(501, 480), 1000);
  assert.equal(roomFor(521, 480), 1040);
  assert.equal(roomFor(0, 0), 0);
  assert.ok(roomFor(MAX_H, 480) <= MAX_H, 'never taller than a page may be');
});

test('a widened page: a screen point maps to the same units wherever its new paper went, so ink keeps its place', () => {
  // widened 480 on the left and 480 on the right: the canvas spans [-480, 1480] units over 980 px at x = 10
  const rect = { left: 10, top: 0, width: 980, height: 360 };
  const [x0] = toUnits(10, 0, rect, 720, 1960, -480);
  const [x1] = toUnits(990, 0, rect, 720, 1960, -480);
  assert.equal(x0, -480);
  assert.equal(x1, 1480);
  // the old page's left edge (unit 0) sits 480 units in, wherever the view is
  const [zero] = toUnits(10 + (480 / 1960) * 980, 0, rect, 720, 1960, -480);
  assert.ok(Math.abs(zero) < 1e-9);
});
