/** The ink model (model.js): hit testing, lasso, transforms, cropping pages into images, the file format. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addPoint, hitStroke, inkBounds, imagePlan, cutBands, inLasso, moved, byLayer, strokeBox, parse, stringify, toSVG, WIDTH } from '../src/model.js';

/** A horizontal stroke from x0 to x1 at height y. */
const line = (y, x0 = 100, x1 = 600) => {
  const s = { id: `s${y}-${x0}`, c: 0, w: 2.6, p: [] };
  for (let x = x0; x <= x1; x += 10) addPoint(s, x, y, 0.5);
  return s;
};

test('points closer than the minimum step are merged, keeping the harder pressure', () => {
  const s = { c: 0, w: 2, p: [] };
  assert.equal(addPoint(s, 10, 10, 0.3), true);
  assert.equal(addPoint(s, 10.2, 10.1, 0.7), false);
  assert.deepEqual(s.p, [10, 10, 0.7]);
  assert.equal(addPoint(s, 12, 10, 0.5), true);
  assert.equal(s.p.length, 6);
});

test('the eraser hits a line where it passes, not beside it, and a single dot', () => {
  const s = line(200);
  assert.equal(hitStroke(s, 350, 205, 6), true);
  assert.equal(hitStroke(s, 350, 230, 6), false);
  assert.equal(hitStroke(s, 640, 200, 6), false);
  const dot = { c: 0, w: 2, p: [50, 50, 0.5] };
  assert.equal(hitStroke(dot, 53, 50, 3), true);
  assert.equal(hitStroke(dot, 60, 50, 3), false);
});

test('a short page becomes one image cropped to its ink plus the margin', () => {
  const page = { h: 720, strokes: [line(100), line(160)] };
  const plan = imagePlan([page], { margin: 20 });
  assert.equal(plan.tiles.length, 1);
  const [t] = plan.tiles;
  const [x0, y0, x1, y1] = inkBounds(page);
  assert.ok(Math.abs(t.x - (x0 - 20)) < 1e-9 && Math.abs(t.y - (y0 - 20)) < 1e-9);
  assert.ok(Math.abs(t.w - (x1 - x0 + 40)) < 1e-9 && Math.abs(t.h - (y1 - y0 + 40)) < 1e-9);
  assert.ok(t.w * plan.scale <= 1568 && t.h * plan.scale <= 1568);
});

test('blank pages send nothing, and pages keep their order', () => {
  const plan = imagePlan([{ h: 720, strokes: [] }, { h: 720, strokes: [line(300)] }, { h: 720, strokes: [line(50)] }]);
  assert.deepEqual(plan.tiles.map((t) => t.page), [1, 2]);
  assert.deepEqual(imagePlan([{ h: 720, strokes: [] }]).tiles, []);
});

test('extra boxes (a material) count as ink: the crop takes them in, a page with only them is sent', () => {
  const page = { h: 1200, strokes: [line(700)] };
  const [t] = imagePlan([page], { margin: 20, extra: [{ page: 0, box: [0, 0, 600, 300] }] }).tiles;
  assert.equal(t.x, 0);
  assert.equal(t.y, 0);
  assert.ok(t.y + t.h >= inkBounds(page)[3] + 20 - 1e-9);
  // a blank first page under a material, and the box isn't a stroke of another page
  const plan = imagePlan([{ h: 720, strokes: [] }, { h: 720, strokes: [line(100)] }], { extra: [{ page: 0, box: [0, 0, 500, 200] }] });
  assert.deepEqual(plan.tiles.map((x) => x.page), [0, 1]);
  assert.ok(plan.tiles[0].w <= 528 + 1e-9 && plan.tiles[0].h <= 228 + 1e-9);
});

test('a tall page is cut between lines of writing, never through one', () => {
  // lines of writing every 60 units down a 3000-unit page
  const strokes = [];
  for (let y = 40; y < 2960; y += 60) strokes.push(line(y));
  const page = { h: 3000, strokes };
  const plan = imagePlan([page], { maxImages: 6 });
  assert.ok(plan.tiles.length > 1);
  for (const t of plan.tiles) {
    assert.ok(t.h * plan.scale <= 1568 + 1e-6, 'each tile fits the model\'s edge');
    for (const s of strokes) {
      const [, sy0, , sy1] = s.box;
      const cut = t.y + t.h;
      assert.ok(!(sy0 < cut && sy1 > cut) || cut >= page.h, `a cut at ${cut} crosses the line at ${sy0}–${sy1}`);
    }
  }
  // the tiles cover the ink without gaps
  plan.tiles.slice(1).forEach((t, i) => assert.equal(t.y, plan.tiles[i].y + plan.tiles[i].h));
});

test('too many tiles: the scale drops until they fit, then the rest are dropped and counted', () => {
  const strokes = [];
  for (let y = 40; y < 5960; y += 60) strokes.push(line(y, 0, WIDTH));
  const pages = [{ h: 6000, strokes }, { h: 6000, strokes: strokes.map((s) => ({ ...s, p: [...s.p] })) }];
  const fit = imagePlan(pages, { maxImages: 6, minScale: 0.3 });
  assert.equal(fit.dropped, 0);
  assert.ok(fit.tiles.length <= 6 && fit.scale < 1.4);
  const capped = imagePlan(pages, { maxImages: 2, minScale: 1 });
  assert.equal(capped.tiles.length, 2);
  assert.ok(capped.dropped > 0);
});

test('a band with no free place to cut is cut straight at the limit', () => {
  // one tall stroke covering the whole range
  const boxes = [[0, 0, 10, 1000]];
  assert.deepEqual(cutBands(boxes, 0, 1000, 400), [[0, 400], [400, 800], [800, 1000]]);
});

test('a page a little taller than one image is drawn a little smaller, not cut into a strip', () => {
  // ink (or a material) from 0 to 1200 units: at the default 1.4 that's 1680 px, over the 1568 px edge
  const tall = { h: 1300, strokes: [] };
  const plan = imagePlan([tall], { margin: 0, extra: [{ page: 0, box: [0, 0, 600, 1200] }] });
  assert.equal(plan.tiles.length, 1);
  assert.ok(plan.tiles[0].h * plan.scale <= 1568 + 1e-6);
  // far taller pages are still cut
  assert.ok(imagePlan([{ h: 3000, strokes: [] }], { extra: [{ page: 0, box: [0, 0, 600, 2900] }] }).tiles.length > 1);
});

test('a cut that leaves only the margin under the last line makes no strip of an image', () => {
  // writing (or a material) down to 1100, the crop's margin to 1128, tiles of at most 1120: one cut at 1101, then
  // nothing but margin below it
  assert.deepEqual(cutBands([[0, 0, 600, 1100]], 0, 1128, 1120), [[0, 1101]]);
  // a line under the cut keeps its band
  assert.deepEqual(cutBands([[0, 0, 600, 1100], [0, 1110, 600, 1125]], 0, 1140, 1120), [[0, 1101], [1101, 1140]]);
});

test('the lasso takes strokes mostly inside it, not ones it only clips', () => {
  const a = line(100, 100, 300);
  const b = line(400, 100, 300);
  const clipped = line(200, 250, 700); // a third of it inside
  const poly = [[80, 60], [420, 60], [420, 260], [80, 260]];
  assert.deepEqual(inLasso([a, b, clipped], poly), [a]);
  assert.deepEqual(inLasso([a], [[0, 0], [10, 10]]), []);
});

test('moving and resizing keep the shape, scale the pen, and leave the stroke itself alone', () => {
  const s = line(100, 100, 200);
  const before = [...s.p];
  const m = moved(s, { dx: 10, dy: -5 });
  assert.equal(m.p[0], 110);
  assert.equal(m.p[1], 95);
  assert.equal(m.p[2], before[2]);
  const big = moved(s, { s: 2, ox: 100, oy: 100 });
  assert.equal(big.p[big.p.length - 3], 300);
  assert.equal(big.w, 5.2);
  assert.deepEqual(s.p, before);
});

test('highlighter strokes sit under the ink and count their full width', () => {
  const ink = line(100);
  const hl = { c: 4, w: 16, k: 1, p: [100, 100, 0.5, 200, 100, 0.5] };
  assert.deepEqual(byLayer([ink, hl]), [hl, ink]);
  assert.equal(strokeBox(hl)[1], 92);
  assert.equal(hitStroke(hl, 150, 107, 0), true);
  assert.equal(parse(stringify([{ id: 'p', h: 720, strokes: [{ id: 'h', ...hl }] }]))[0].strokes[0].k, 1);
});

test('the file round-trips at a tenth of a unit, one stroke per line, and keeps ids and colors', () => {
  const pages = [{ id: 'a', h: 1200, strokes: [line(100), { id: 'b', c: '#ff0000', w: 2, p: [1.26, 2.5, 0.333] }] }];
  const text = stringify(pages);
  assert.equal(text.split('\n').length, 4);
  const back = parse(text);
  assert.deepEqual(back[0].strokes[0].p, pages[0].strokes[0].p);
  assert.deepEqual(back[0].strokes[1].p, [1.3, 2.5, 0.33]);
  assert.equal(back[0].strokes[1].c, '#ff0000');
  assert.deepEqual([back[0].id, back[0].h, back[0].strokes[0].id], ['a', 1200, pages[0].strokes[0].id]);
});

test('an empty or broken document is one blank page every device names alike; malformed strokes are dropped', () => {
  assert.deepEqual(parse(''), [{ id: 'p1', h: 720, strokes: [] }]);
  assert.deepEqual(parse('{nope'), parse(null));
  const bad = parse({ pages: [null, { h: 'x', strokes: [{ p: [1, 2] }, { c: 99, p: [10, 20, 50] }] }] });
  assert.equal(bad.length, 1);
  assert.equal(bad[0].strokes.length, 1);
  assert.equal(bad[0].strokes[0].c, 0);
  assert.ok(bad[0].strokes[0].id);
});

test('SVG export crops each inked page and keeps highlighters translucent under the ink', () => {
  const svg = toSVG([{ id: 'a', h: 720, strokes: [line(100)] }, { id: 'b', h: 720, strokes: [] }, { id: 'c', h: 720, strokes: [{ id: 'h', c: 4, w: 16, k: 1, p: [0, 0, 0.5, 50, 0, 0.5] }] }]);
  const parts = svg.split('\n');
  assert.equal(parts.length, 2);
  assert.match(parts[0], /viewBox="0 0 53\d /);
  assert.match(parts[1], /stroke-opacity="0.32"/);
});

test('a page picture survives the file format and the operations, and reaches a second copy identically', async () => {
  const { parse, stringify, toJSON, readBg } = await import('../src/model.js');
  const { snapshot, diff, apply } = await import('../src/ops.js');
  const bg = { src: 'data:image/webp;base64,UklGRg==', w: 620, h: 455 };
  const pages = [{ id: 'p1', h: 960, strokes: [], bg }];
  assert.deepEqual(parse(stringify(pages))[0].bg, bg, 'stringify / parse');
  assert.deepEqual(parse(toJSON(pages))[0].bg, bg, 'toJSON / parse');
  assert.equal(readBg({ src: 'javascript:alert(1)', w: 10, h: 10 }), null, 'only pictures');
  assert.equal(readBg({ src: bg.src, w: 0, h: 10 }), null);
  assert.equal(readBg({ src: bg.src, w: 5000, h: 10 }).w, 1000, 'within the page width');
  assert.equal(parse('{"ink":1,"pages":[{"id":"p1","h":720,"bg":{"src":"nope"},"strokes":[]}]}')[0].bg, undefined, 'a bad picture is dropped');
  // a device adds the picture: one operation, and another device's copy ends the same
  const mine = [{ id: 'p1', h: 720, strokes: [] }];
  const theirs = [{ id: 'p1', h: 720, strokes: [] }];
  const snap = snapshot(mine);
  mine[0].bg = bg;
  mine[0].h = 960;
  const ops = diff(snap, mine);
  assert.deepEqual(ops.map((o) => o.t), ['pages', 'bg']);
  apply(theirs, JSON.parse(JSON.stringify(ops)));
  assert.deepEqual(theirs, mine);
  assert.deepEqual(diff(snapshot(mine), mine), [], 'nothing more to send');
  // removed again
  const snap2 = snapshot(mine);
  delete mine[0].bg;
  apply(theirs, diff(snap2, mine));
  assert.equal(theirs[0].bg, undefined);
});

test('a page widened on either side keeps its strokes and picture where they were, in the file and across devices', async () => {
  const { parse, stringify, toJSON, readExtent, extentOf, spanOf, imagePlan, WIDEN, MAX_W } = await import('../src/model.js');
  const { snapshot, diff, apply } = await import('../src/ops.js');
  const left = { id: 'l', c: 0, w: 2, p: [-300, 100, 0.5, -250, 120, 0.5] };
  const pages = [{ id: 'p1', h: 720, x: -WIDEN, w: 1000 + 2 * WIDEN, strokes: [left], bg: { src: 'data:image/png;base64,iVBO', w: 620, h: 400 } }];
  const back = parse(stringify(pages));
  assert.deepEqual(extentOf(back[0]), [-480, 1480]);
  assert.deepEqual(back[0].strokes[0].p, left.p, 'a stroke left of the old edge keeps its (negative) units');
  assert.deepEqual(parse(toJSON(pages))[0].bg, pages[0].bg);
  // an old document has no extent: [0, WIDTH], and nothing more is written
  assert.deepEqual(extentOf(parse('')[0]), [0, 1000]);
  assert.ok(!stringify(parse('')).includes('"x"'));
  // clamped: x never right of 0, the page always holds [0, WIDTH], never wider than MAX_W
  assert.deepEqual(readExtent({ x: 50, w: 10 }), {});
  assert.deepEqual(readExtent({ x: -99999, w: 99999 }), { x: 1000 - MAX_W, w: MAX_W });
  assert.deepEqual(spanOf([{ x: -480 }, { w: 1480 }]), [-480, 1480]);
  // the widening reaches another device through the page list, and an image crops to ink in the new paper
  const mine = [{ id: 'p1', h: 720, strokes: [] }];
  const theirs = [{ id: 'p1', h: 720, strokes: [] }];
  const snap = snapshot(mine);
  Object.assign(mine[0], { x: -480, w: 1480 });
  mine[0].strokes.push(left);
  apply(theirs, JSON.parse(JSON.stringify(diff(snap, mine))));
  assert.deepEqual(extentOf(theirs[0]), [-480, 1000]);
  assert.deepEqual(theirs[0].strokes[0].p, left.p);
  const tile = imagePlan(theirs).tiles[0];
  assert.ok(tile.x < -300 && tile.x >= -480, 'the image includes the paper added on the left');
  // and back to the plain page (an undo)
  const snap2 = snapshot(mine);
  delete mine[0].x;
  delete mine[0].w;
  apply(theirs, diff(snap2, mine));
  assert.deepEqual(extentOf(theirs[0]), [0, 1000]);
});
