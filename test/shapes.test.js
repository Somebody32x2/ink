/** Shape recognition (shapes.js): what a held stroke becomes, what stays as drawn, following the pen, the hold. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recognize, follow, strokePoints, holdWatch, letterHeight, HOLD_MS, HOLD_PX, DEFAULTS } from '../src/shapes.js';
import { addPoint } from '../src/model.js';

const { MIN_SHAPE, LETTER_K } = DEFAULTS;

/** A seeded random source, so noisy strokes are the same on every run. */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** A stroke through (x, y) points as the pad records them (addPoint drops points too close together). */
function stroke(xy) {
  const s = { p: [] };
  for (const [x, y] of xy) addPoint(s, x, y, 0.5);
  return s.p;
}

/**
 * A hand-drawn ellipse: center (cx, cy), semi-axes a, b, turned by ang, going `turns` around from angle t0, with a
 * wobble of `noise` (a share of the radius, slowly varying like a hand's) and a jitter of a unit or so.
 */
function ellipse({ cx = 500, cy = 400, a = 100, b = a, ang = 0, turns = 1, t0 = 0.3, noise = 0, seed = 1, n = 160 }) {
  const r = rng(seed);
  const phase = [r() * 6, r() * 6, r() * 6];
  const out = [];
  for (let i = 0; i <= n * turns; i++) {
    const t = t0 + (i / n) * Math.PI * 2;
    const wob = 1 + noise * (0.6 * Math.sin(2 * t + phase[0]) + 0.3 * Math.sin(3 * t + phase[1]) + 0.2 * Math.sin(5 * t + phase[2]));
    const u = a * wob * Math.cos(t);
    const v = b * wob * Math.sin(t);
    out.push([cx + u * Math.cos(ang) - v * Math.sin(ang) + (r() - 0.5) * 1.2, cy + u * Math.sin(ang) + v * Math.cos(ang) + (r() - 0.5) * 1.2]);
  }
  return stroke(out);
}

/** A hand-drawn polygon through `corners` (closed), sides bowed by `bow` units, starting `start` along the first side. */
function polygon(corners, { bow = 0, seed = 1, start = 0, overshoot = 0, step = 3 } = {}) {
  const r = rng(seed);
  const pts = [];
  const n = corners.length;
  for (let i = 0; i < n; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % n];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = -(b[1] - a[1]) / len;
    const ny = (b[0] - a[0]) / len;
    const k = Math.ceil(len / step);
    for (let j = 0; j < k; j++) {
      const t = j / k;
      const off = bow * Math.sin(Math.PI * t) + (r() - 0.5) * 1.2;
      pts.push([a[0] + t * (b[0] - a[0]) + off * nx, a[1] + t * (b[1] - a[1]) + off * ny]);
    }
  }
  const s = Math.round(start * pts.length);
  const ring = [...pts.slice(s), ...pts.slice(0, s)];
  const extra = Math.round(overshoot * pts.length);
  return stroke([...ring, ...ring.slice(0, extra + 1)]);
}

/** A circle's fitted radius and center, from its outline. */
function circleOf(shape) {
  const [cx, cy] = shape.pivot;
  const rs = [];
  for (let i = 0; i < shape.xy.length; i += 2) rs.push(Math.hypot(shape.xy[i] - cx, shape.xy[i + 1] - cy));
  return { cx, cy, r: rs.reduce((a, b) => a + b) / rs.length, spread: Math.max(...rs) - Math.min(...rs) };
}
const corners = (shape) => {
  const out = [[shape.xy[0], shape.xy[1]]];
  for (let i = 2; i < shape.xy.length - 2; i += 4) out.push([shape.xy[i], shape.xy[i + 1]]);
  return out;
};
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b} (±${tol})`);

test('circles of every size snap to a true circle at their center and radius', () => {
  for (const r of [30, 60, 150, 400]) {
    for (const seed of [1, 2, 3]) {
      const s = recognize(ellipse({ a: r, noise: 0.04, seed }));
      assert.equal(s?.kind, 'circle', `radius ${r}, seed ${seed}`);
      const c = circleOf(s);
      near(c.cx, 500, r * 0.08, 'cx');
      near(c.cy, 400, r * 0.08, 'cy');
      near(c.r, r, r * 0.08, 'r');
      assert.ok(c.spread < 0.5, 'a true circle');
      assert.ok(s.xy[0] === s.xy[s.xy.length - 2] && s.xy[1] === s.xy[s.xy.length - 1], 'closed');
    }
  }
});

test('a circle left a little open or drawn past its start still snaps; an arc does not', () => {
  for (const turns of [0.8, 0.88, 0.93, 1.05, 1.2, 1.5]) assert.equal(recognize(ellipse({ a: 120, noise: 0.03, turns }))?.kind, 'circle', `turns ${turns}`);
  for (const turns of [0.5, 0.7]) assert.equal(recognize(ellipse({ a: 120, noise: 0.03, turns })), null, `arc of ${turns}`);
  assert.equal(recognize(ellipse({ a: 120, turns: 2.2 })), null, 'drawn round twice: a scribble, not a circle');
});

test('a wobbly circle and a slightly squashed one are still circles', () => {
  assert.equal(recognize(ellipse({ a: 100, noise: 0.08, seed: 7 }))?.kind, 'circle');
  const s = recognize(ellipse({ a: 100, b: 88, ang: 0.4, noise: 0.03 }));
  assert.equal(s?.kind, 'circle');
  near(circleOf(s).r, 94, 6);
});

test('ellipses keep their axes: turned ones turned, nearly square ones squared to the page', () => {
  const s = recognize(ellipse({ a: 160, b: 70, ang: 0.6, noise: 0.03 }));
  assert.equal(s?.kind, 'ellipse');
  near(s.ang, 0.6, 0.06, 'angle');
  const [cx, cy] = s.pivot;
  near(cx, 500, 8);
  near(cy, 400, 8);
  const rs = [];
  for (let i = 0; i < s.xy.length; i += 2) rs.push(Math.hypot(s.xy[i] - cx, s.xy[i + 1] - cy));
  near(Math.max(...rs), 160, 10, 'major');
  near(Math.min(...rs), 70, 7, 'minor');
  const flat = recognize(ellipse({ a: 150, b: 60, ang: 0.07, noise: 0.03, seed: 4 }));
  assert.equal(flat?.kind, 'ellipse');
  near(flat.ang % (Math.PI / 2), 0, 1e-9, 'squared');
});

test('straight strokes become lines between their ends; a bowed one and a zigzag do not', () => {
  const xy = [];
  for (let x = 100; x <= 500; x += 4) xy.push([x, 300 + 0.04 * (x - 100) + Math.sin(x / 30) * 4]);
  const s = recognize(stroke(xy));
  assert.equal(s?.kind, 'line');
  const ends = [...xy[0], ...xy.at(-1)].map((v) => Math.round(v * 10) / 10);
  assert.deepEqual(s.xy, ends);
  assert.deepEqual(s.pivot, ends.slice(0, 2));
  const arc = [];
  for (let t = 0; t <= 1; t += 0.02) arc.push([100 + 400 * t, 300 - 90 * Math.sin(Math.PI * t)]);
  assert.equal(recognize(stroke(arc)), null, 'an arc');
  const zig = [];
  for (let x = 100; x <= 500; x += 5) zig.push([x, 300 + ((x / 5) % 2 ? 12 : -12)]);
  assert.equal(recognize(stroke(zig)), null, 'a zigzag');
  assert.equal(recognize(stroke([[100, 100], [110, 102]])), null, 'too short');
});

test('rectangles, squared to the page when nearly so, and turned ones', () => {
  for (const opts of [{}, { start: 0.4 }, { bow: 3, seed: 2 }, { overshoot: 0.08 }]) {
    const s = recognize(polygon([[200, 200], [500, 205], [498, 400], [203, 396]], opts));
    assert.equal(s?.kind, 'rect', JSON.stringify(opts));
    assert.equal(Math.abs(s.ang % (Math.PI / 2)), 0);
    const c = corners(s);
    assert.equal(c.length, 4);
    const xs = c.map((q) => q[0]).sort((a, b) => a - b);
    const ys = c.map((q) => q[1]).sort((a, b) => a - b);
    assert.equal(xs[0], xs[1]);
    assert.equal(ys[0], ys[1]);
    near(xs[0], 201, 6);
    near(xs[3], 499, 6);
    near(ys[0], 202, 6);
    near(ys[3], 398, 6);
  }
  const t = 0.5;
  const rot = (x, y) => [500 + x * Math.cos(t) - y * Math.sin(t), 400 + x * Math.sin(t) + y * Math.cos(t)];
  const s = recognize(polygon([rot(-150, -80), rot(150, -80), rot(150, 80), rot(-150, 80)], { bow: 2 }));
  assert.equal(s?.kind, 'rect');
  near(((s.ang % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2), t, 0.04);
});

/** A figure's sides and its angles (degrees) at each corner. */
function measure(s) {
  const c = corners(s);
  const n = c.length;
  const sides = c.map((q, i) => Math.hypot(c[(i + 1) % n][0] - q[0], c[(i + 1) % n][1] - q[1]));
  const angles = c.map((q, i) => {
    const a = c[(i + n - 1) % n];
    const b = c[(i + 1) % n];
    const u = [a[0] - q[0], a[1] - q[1]];
    const v = [b[0] - q[0], b[1] - q[1]];
    return (Math.acos((u[0] * v[0] + u[1] * v[1]) / Math.hypot(...u) / Math.hypot(...v)) * 180) / Math.PI;
  });
  return { c, sides, angles };
}
/** Direction of the side from corner i to the next (degrees, 0–180). */
const sideDir = (c, i) => {
  const b = c[(i + 1) % c.length];
  return ((((Math.atan2(b[1] - c[i][1], b[0] - c[i][0]) * 180) / Math.PI) % 180) + 180) % 180;
};
const parallel = (c, i, j) => {
  const d = Math.abs(sideDir(c, i) - sideDir(c, j));
  return Math.min(d, 180 - d) < 1e-6;
};
const turned = (pts, t, [ox, oy] = [500, 400]) => pts.map(([x, y]) => [ox + (x - ox) * Math.cos(t) - (y - oy) * Math.sin(t), oy + (x - ox) * Math.sin(t) + (y - oy) * Math.cos(t)]);

test('a slightly crooked square comes out a square, square to the page; a turned one stays turned', () => {
  for (const opts of [{}, { start: 0.3, bow: 2 }, { overshoot: 0.06, seed: 4 }]) {
    const s = recognize(polygon([[300, 300], [503, 306], [497, 504], [304, 497]], opts));
    assert.equal(s?.kind, 'square', JSON.stringify(opts));
    const { c, sides, angles } = measure(s);
    for (const l of sides) near(l, sides[0], 1e-2);
    for (const a of angles) near(a, 90, 1e-3);
    near(sideDir(c, 0) % 90, 0, 1e-3, 'square to the page');
    near(sides[0], 199, 6);
  }
  const s = recognize(polygon(turned([[400, 300], [600, 302], [598, 500], [401, 497]], 0.5), { bow: 1 }));
  assert.equal(s?.kind, 'square');
  near(sideDir(measure(s).c, 0), 0.5 * (180 / Math.PI), 2, 'still turned');
  // a diamond: a square standing on a corner, its diagonals put square to the page
  const d = recognize(polygon([[500, 250], [652, 398], [503, 552], [348, 404]], { bow: 1 }));
  assert.equal(d?.kind, 'square');
  const dc = measure(d).c;
  near(dc[0][0], dc[2][0], 1e-3, 'vertical diagonal');
});

test('rectangles, rhombuses, trapezoids and parallelograms, each with its own clean geometry', () => {
  const rect = recognize(polygon([[200, 300], [520, 306], [516, 497], [203, 492]], { bow: 2 }));
  assert.equal(rect?.kind, 'rect');
  for (const a of measure(rect).angles) near(a, 90, 1e-3);

  const rh = recognize(polygon([[340, 402], [500, 312], [662, 398], [498, 492]], { bow: 1, seed: 2 }));
  assert.equal(rh?.kind, 'rhombus');
  const r = measure(rh);
  for (const l of r.sides) near(l, r.sides[0], 1e-2);
  near(r.c[0][1], r.c[2][1], 1e-3, 'its long diagonal level');
  assert.ok(Math.abs(r.angles[0] - 90) > 20, 'not a square');

  const iso = recognize(polygon([[250, 450], [650, 455], [542, 252], [361, 248]], { bow: 1 }));
  assert.equal(iso?.kind, 'iso-trapezoid');
  const t = measure(iso);
  assert.ok(parallel(t.c, 0, 2));
  near(t.sides[1], t.sides[3], 1e-2, 'equal legs');

  const trap = recognize(polygon([[250, 452], [650, 448], [625, 250], [400, 253]], { bow: 1 }));
  assert.equal(trap?.kind, 'trapezoid');
  const tt = measure(trap);
  assert.ok(parallel(tt.c, 0, 2));
  assert.ok(!parallel(tt.c, 1, 3));

  const par = recognize(polygon([[250, 450], [550, 453], [652, 250], [351, 247]], { bow: 1 }));
  assert.equal(par?.kind, 'parallelogram');
  const p = measure(par);
  assert.ok(parallel(p.c, 0, 2) && parallel(p.c, 1, 3));
  near(p.angles[0], 63.4, 3);
});

test('a rounded rectangle is a rectangle; a clearly irregular four-sided figure keeps its corners', () => {
  const rounded = [];
  const rad = 18;
  const arcs = [[480 - rad, 300 + rad, -Math.PI / 2], [480 - rad, 460 - rad, 0], [200 + rad, 460 - rad, Math.PI / 2], [200 + rad, 300 + rad, Math.PI]];
  for (let i = 0; i < 4; i++) {
    const [cx, cy, a0] = arcs[i];
    for (let k = 0; k <= 8; k++) rounded.push([cx + rad * Math.cos(a0 + (k / 8) * (Math.PI / 2)), cy + rad * Math.sin(a0 + (k / 8) * (Math.PI / 2))]);
    const [nx, ny, na] = arcs[(i + 1) % 4];
    const [sx, sy] = rounded.at(-1);
    const [ex, ey] = [nx + rad * Math.cos(na), ny + rad * Math.sin(na)];
    for (let k = 1; k < 30; k++) rounded.push([sx + ((ex - sx) * k) / 30, sy + ((ey - sy) * k) / 30]);
  }
  rounded.push(rounded[0]);
  assert.equal(recognize(stroke(rounded))?.kind, 'rect');

  const odd = [[200, 200], [540, 260], [420, 440], [180, 320]];
  const s = recognize(polygon(odd, { bow: 1 }));
  assert.equal(s?.kind, 'quad');
  for (const q of odd) assert.ok(measure(s).c.some((k) => Math.hypot(k[0] - q[0], k[1] - q[1]) < 12), `corner ${q}`);
  // corners drawn sharp: each one is doubled in the outline
  assert.equal(s.xy.length, 2 + 3 * 4 + 2);
});

test('triangles: equilateral, right isosceles, isosceles, right, and any other as drawn', () => {
  const eq = [-90, 30, 150].map((a, i) => [500 + 150 * Math.cos((a * Math.PI) / 180) + [4, -5, 3][i], 400 + 150 * Math.sin((a * Math.PI) / 180) + [-3, 4, 5][i]]);
  for (const opts of [{}, { start: 0.5, bow: 2 }, { overshoot: 0.06, seed: 3 }]) {
    const s = recognize(polygon(eq, opts));
    assert.equal(s?.kind, 'equilateral', JSON.stringify(opts));
    const { sides, angles } = measure(s);
    for (const l of sides) near(l, sides[0], 1e-2);
    for (const a of angles) near(a, 60, 1e-3);
  }
  const ri = recognize(polygon([[300, 500], [503, 496], [302, 302]], { bow: 1 }));
  assert.equal(ri?.kind, 'right-isosceles');
  assert.deepEqual(measure(ri).angles.map(Math.round).sort(), [45, 45, 90]);

  const iso = recognize(polygon([[380, 500], [500, 200], [622, 506]], { bow: 1 }));
  assert.equal(iso?.kind, 'isosceles');
  const i = measure(iso);
  near(i.sides[0], i.sides[1], 1e-2, 'equal legs');

  const right = recognize(polygon([[300, 500], [600, 506], [303, 300]], { bow: 1 }));
  assert.equal(right?.kind, 'right-triangle');
  const r = measure(right);
  assert.ok(r.angles.some((a) => Math.abs(a - 90) < 1e-3));
  near(sideDir(r.c, 0) % 90, 0, 1e-3, 'its legs square to the page');

  const scalene = [[200, 500], [700, 500], [537, 305]];
  const s = recognize(polygon(scalene, { bow: 1 }));
  assert.equal(s?.kind, 'triangle');
  for (const q of scalene) assert.ok(measure(s).c.some((k) => Math.hypot(k[0] - q[0], k[1] - q[1]) < 12), `corner ${q}`);
});

/** A straight run of points from a to b, a point every 4 units, with a little jitter. */
function run(a, b, r = rng(5)) {
  const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4));
  const out = [];
  for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n + (r() - 0.5), a[1] + ((b[1] - a[1]) * k) / n + (r() - 0.5)]);
  return out;
}
/** A path through the corners, as drawn. */
const path = (...cs) => stroke([cs[0], ...cs.slice(1).flatMap((c, i) => run(cs[i], c))]);
/** An arrow's barbs: their tips' distances from the head's tip, and their angles from straight back along `dir`. */
function barbs(tip, b1, b2, dir) {
  const ang = (b) => {
    const v = [b[0] - tip[0], b[1] - tip[1]];
    return (Math.acos(-(v[0] * dir[0] + v[1] * dir[1]) / Math.hypot(...v)) * 180) / Math.PI;
  };
  return { l1: Math.hypot(b1[0] - tip[0], b1[1] - tip[1]), l2: Math.hypot(b2[0] - tip[0], b2[1] - tip[1]), a1: ang(b1), a2: ang(b2) };
}
const pairs = (xy) => xy.reduce((o, v, i) => (i % 2 ? o : [...o, [v, xy[i + 1]]]), []);

test('arrows in one stroke: a straight shaft with a clean, even head, at one end or both', () => {
  // the shaft, then a barb, back to the tip, the other barb
  const s = recognize(path([100, 500], [500, 480], [462, 460], [499, 481], [470, 512]));
  assert.equal(s?.kind, 'arrow');
  const q = pairs(s.xy);
  assert.deepEqual(q[0].map(Math.round), [100, 500]);
  const tip = q[1];
  near(tip[0], 500, 2);
  near(tip[1], 480, 2);
  const dir = [(tip[0] - 100) / Math.hypot(tip[0] - 100, tip[1] - 500), (tip[1] - 500) / Math.hypot(tip[0] - 100, tip[1] - 500)];
  const b = barbs(tip, q[3], q[7], dir);
  near(b.l1, b.l2, 1e-6, 'even barbs');
  near(b.a1, 28, 1e-6);
  near(b.a2, 28, 1e-6);
  // one flick back is enough: the head is made whole
  const one = recognize(path([100, 300], [500, 300], [460, 278]));
  assert.equal(one?.kind, 'arrow');
  const oq = pairs(one.xy);
  const ob = barbs(oq[1], oq[3], oq[7], [1, 0]);
  near(ob.l1, ob.l2, 1e-6);
  assert.ok(Math.sign(oq[3][1] - 300) !== Math.sign(oq[7][1] - 300), 'a barb either side');
  // heads at both ends
  const two = recognize(path([140, 620], [100, 600], [136, 578], [101, 599], [500, 600], [462, 580], [499, 601], [465, 622]));
  assert.equal(two?.kind, 'arrow');
  const tq = pairs(two.xy);
  near(tq[1][0], 100, 3);
  near(tq.at(-1)[0], 465, 8);
  assert.equal(tq.length, 7 + 7);
  // a curved shaft is kept, the head turned along its end
  const arc = [];
  for (let t = 0; t <= 1; t += 0.01) arc.push([200 + 300 * t, 500 - 160 * Math.sin(Math.PI * t * 0.8)]);
  const end = arc.at(-1);
  const prev = arc.at(-6);
  const t = Math.atan2(end[1] - prev[1], end[0] - prev[0]);
  const barb = (k) => [end[0] - 30 * Math.cos(t + k * 0.5), end[1] - 30 * Math.sin(t + k * 0.5)];
  const curved = recognize(stroke([...arc, ...run(end, barb(1)), ...run(barb(1), end), ...run(end, barb(-1))]));
  assert.equal(curved?.kind, 'arrow');
  assert.ok(curved.xy.length > 40, 'the shaft as drawn');
  const cq = pairs(curved.xy);
  const cb = barbs(cq.at(-2), cq.at(-4), cq.at(-1), [Math.cos(t), Math.sin(t)]);
  near(cb.a1, 28, 4, 'along the end');
  near(cb.a2, 28, 4);
  // a line without a head is a line; a check mark is no arrow
  assert.equal(recognize(path([100, 200], [500, 210]))?.kind, 'line');
  assert.equal(recognize(path([300, 300], [340, 350], [440, 200])), null, 'a check mark');
});

test('a "V" held at the end of a line becomes its head; a big one alone an even chevron', () => {
  const lineStroke = { p: path([100, 300], [500, 300]) };
  const lines = [lineStroke];
  const s = recognize(path([468, 282], [503, 301], [470, 321]), { near: lines });
  assert.equal(s?.kind, 'arrowhead');
  const [b1, tip, , b2] = pairs(s.xy);
  near(tip[0], 500, 1.5);
  near(tip[1], 300, 1.5);
  const b = barbs(tip, b1, b2, [1, 0]);
  near(b.l1, b.l2, 1e-6);
  near(b.a1, 28, 1, 'along the line');
  near(b.a2, 28, 1);
  near(b.a1 + b.a2, 56, 1e-6);
  assert.deepEqual(follow(s, [470, 321], [600, 400]), s, 'it stays on its line');
  // at the line's start, pointing back along it
  const back = recognize(path([132, 280], [98, 299], [131, 322]), { near: lines });
  assert.equal(back?.kind, 'arrowhead');
  near(pairs(back.xy)[1][0], 100, 1.5);
  // a V far from any line end, or opening the wrong way, is no head
  assert.notEqual(recognize(path([268, 282], [303, 301], [270, 321]), { near: lines })?.kind, 'arrowhead');
  assert.notEqual(recognize(path([535, 282], [500, 301], [533, 321]), { near: lines })?.kind, 'arrowhead');
  // a big V alone: even arms about its own axis
  const v = recognize(path([300, 200], [360, 330], [430, 205]));
  assert.equal(v?.kind, 'chevron');
  const [va, vt, , vb] = pairs(v.xy);
  near(Math.hypot(va[0] - vt[0], va[1] - vt[1]), Math.hypot(vb[0] - vt[0], vb[1] - vt[1]), 1e-6);
});

test('arrows and chevrons in writing stay ink', () => {
  const writing = [];
  for (let i = 0; i < 30; i++) {
    const h = 14 + ((i * 7) % 13);
    writing.push({ p: stroke([[100 + i * 20, 200], [105 + i * 20, 200 - h], [110 + i * 20, 200]]) });
  }
  assert.equal(recognize(path([700, 190], [712, 196], [700, 203]), { near: writing }), null, 'a ">"');
  assert.equal(recognize(path([700, 203], [706, 190], [712, 203]), { near: writing }), null, 'a "^"');
  assert.equal(recognize(path([700, 196], [728, 196], [721, 190], [728, 196], [721, 202]), { near: writing }), null, 'a small →');
  // "x -> y": a dash, then a ">" held at its end
  const dash = { p: path([700, 196], [724, 196]) };
  assert.equal(recognize(path([718, 190], [726, 196], [718, 202]), { near: [...writing, dash] }), null);
  // clearly bigger than the writing: an arrow after all
  assert.equal(recognize(path([700, 300], [820, 300], [800, 288], [820, 300], [800, 312]), { near: writing })?.kind, 'arrow');
});

test('scribbles, letters, spirals and unclosed loops stay as drawn', () => {
  const r = rng(9);
  const scribble = [];
  let [x, y] = [400, 400];
  for (let i = 0; i < 200; i++) {
    x += (r() - 0.5) * 30;
    y += (r() - 0.5) * 30;
    scribble.push([x, y]);
  }
  assert.equal(recognize(stroke(scribble)), null, 'a scribble');
  const spiral = [];
  for (let t = 0; t < 4 * Math.PI; t += 0.05) spiral.push([500 + (20 + 12 * t) * Math.cos(t), 400 + (20 + 12 * t) * Math.sin(t)]);
  assert.equal(recognize(stroke(spiral)), null, 'a spiral');
  assert.equal(recognize(ellipse({ a: MIN_SHAPE / 2 - 4, noise: 0.02 })), null, 'an "o" in handwriting');
  const heart = [];
  for (let t = 0; t <= Math.PI * 2; t += 0.04) {
    heart.push([500 + 160 * Math.sin(t) ** 3, 400 - (130 * Math.cos(t) - 50 * Math.cos(2 * t) - 20 * Math.cos(3 * t) - 10 * Math.cos(4 * t))]);
  }
  assert.equal(recognize(stroke(heart)), null, 'a heart');
  const s = [];
  for (let t = 0; t <= 1; t += 0.01) s.push([400 + 120 * Math.sin(TAU2 * t), 200 + 300 * t]);
  assert.equal(recognize(stroke(s)), null, 'an S');
  assert.equal(recognize(stroke([[0, 0]])), null, 'a dot');
});
const TAU2 = Math.PI * 2;

test('loose circles snap: wobbly, left open, small on a blank page', () => {
  for (const seed of [1, 2, 3, 4, 5]) assert.equal(recognize(ellipse({ a: 90, noise: 0.14, seed }))?.kind, 'circle', `wobble, seed ${seed}`);
  assert.equal(recognize(ellipse({ a: 70, noise: 0.08, turns: 0.82, seed: 6 }))?.kind, 'circle', 'open and wobbly');
  assert.equal(recognize(ellipse({ a: 18, noise: 0.03 }))?.kind, 'circle', `${36} units across, no writing near`);
});

test('loops lean to circles: only a big, clearly skewed one stays an ellipse', () => {
  // small or mildly squashed: a circle between the axes
  for (const [a, b] of [[55, 30], [100, 70], [140, 95], [40, 30]]) {
    const s = recognize(ellipse({ a, b, ang: 0.3, noise: 0.03 }));
    assert.equal(s?.kind, 'circle', `${a}×${b}`);
    near(circleOf(s).r, (a + b) / 2, (a + b) * 0.06, `${a}×${b} radius`);
  }
  // big and skewed: an ellipse, even a wobbly one
  for (const [a, b, noise] of [[150, 80, 0.03], [70, 40, 0.03], [200, 90, 0.07], [120, 70, 0.05]]) {
    assert.equal(recognize(ellipse({ a, b, ang: 0.5, noise, seed: 3 }))?.kind, 'ellipse', `${a}×${b}, noise ${noise}`);
  }
});

test('letters and digits at handwriting size stay ink, with writing around them or on a blank page', () => {
  // a line of writing: strokes 14–26 units tall
  const writing = [];
  for (let i = 0; i < 30; i++) {
    const h = 14 + ((i * 7) % 13);
    writing.push({ p: stroke([[100 + i * 20, 200], [105 + i * 20, 200 - h], [110 + i * 20, 200]]) });
  }
  const typical = letterHeight(writing);
  assert.ok(typical >= 18 && typical <= 22, `letter height ${typical}`);
  assert.equal(letterHeight(writing.slice(0, 3)), 0, 'too few strokes to tell');
  assert.equal(letterHeight([{ p: stroke([[0, 0], [0, 400]]) }, ...writing.slice(0, 4)]), 0, 'a drawing is not writing');
  const o = (w, h, seed) => ellipse({ a: Math.max(w, h) / 2, b: Math.min(w, h) / 2, ang: h > w ? Math.PI / 2 : 0, noise: 0.04, seed });
  for (const [what, w, h] of [['o', 16, 14], ['O', 30, 32], ['0', 20, 32], ['big 0', 22, 34]]) {
    assert.equal(recognize(o(w, h, 2), { near: writing }), null, `${what} among writing`);
  }
  // on a blank page: small letters, and narrow loops of letter size (a 0, an O written tall)
  for (const [what, w, h] of [['o', 16, 14], ['0', 18, 30], ['0 written large', 26, 44], ['tall O', 36, 56]]) {
    assert.equal(recognize(o(w, h, 3)), null, `${what} alone`);
  }
  // an 8 in one stroke goes round two loops, not round its middle
  const eight = [];
  for (let t = 0; t <= TAU2; t += 0.05) eight.push([300 + 14 * Math.sin(2 * t), 300 - 25 * Math.cos(t)]);
  assert.equal(recognize(stroke(eight)), null, 'an 8');
  // the floor rises with the writing: a circle a bit bigger than letters still snaps
  assert.equal(recognize(ellipse({ a: (LETTER_K * typical) / 2 + 6, noise: 0.03 }), { near: writing })?.kind, 'circle');
  assert.ok(MIN_SHAPE <= 36);
});

test('shapes off: only the old straight line, from any stroke long enough', () => {
  const arc = [];
  for (let t = 0; t <= 1; t += 0.02) arc.push([100 + 400 * t, 300 - 90 * Math.sin(Math.PI * t)]);
  assert.deepEqual(recognize(stroke(arc), { shapes: false })?.kind, 'line');
  assert.equal(recognize(ellipse({ a: 100 }), { shapes: false }), null, 'a circle ends where it starts');
});

test('after the snap the shape follows the pen: a line its end, a closed shape turned and scaled about its center', () => {
  const l = { kind: 'line', xy: [0, 0, 100, 0], pivot: [0, 0] };
  assert.deepEqual(follow(l, [100, 0], [0, 50]).xy.map((v) => Math.round(v * 1e6) / 1e6), [0, 0, 0, 50]);
  const c = recognize(ellipse({ a: 100 }));
  const { cx, cy, r } = circleOf(c);
  const big = circleOf(follow(c, [cx + r, cy], [cx, cy + 2 * r]));
  near(big.r, 2 * r, 1e-6);
  near(big.cx, cx, 1e-9);
  const rect = recognize(polygon([[200, 200], [500, 200], [500, 400], [200, 400]]));
  const [px, py] = rect.pivot;
  // a nudge of a degree or two keeps it square to the page; a real turn turns it
  const nudged = follow(rect, [500, 400], [500 - 4, 400 + 4]);
  assert.equal(nudged.ang, rect.ang);
  assert.equal(corners(nudged)[0][1], corners(nudged)[1][1]);
  const turned = follow(rect, [500, py], [px, py + 300]);
  near(turned.ang, rect.ang + Math.PI / 2, 1e-9);
  assert.deepEqual(strokePoints([1.234, 5.678], 0.5), [1.2, 5.7, 0.5]);
});

test('the hold: onHold once the pen stays still for HOLD_MS, never while it moves, never after stop', () => {
  let now = 0;
  const timers = new Map();
  let next = 1;
  const clock = {
    setTimeout: (fn, ms) => (timers.set(next, { fn, at: now + ms }), next++),
    clearTimeout: (id) => timers.delete(id),
  };
  const advance = (ms) => {
    now += ms;
    for (const [id, t] of [...timers]) if (t.at <= now) (timers.delete(id), t.fn());
  };
  let held = 0;
  const w = holdWatch({ onHold: () => held++, clock });
  w.move(0, 0);
  // moving steadily: each step farther than HOLD_PX re-arms
  for (let i = 1; i <= 20; i++) {
    advance(100);
    w.move(i * (HOLD_PX + 1), 0);
  }
  assert.equal(held, 0);
  // still within HOLD_PX: a tremble doesn't re-arm
  advance(HOLD_MS - 100);
  w.move(20 * (HOLD_PX + 1) + HOLD_PX - 1, 1);
  advance(99);
  assert.equal(held, 0);
  advance(1);
  assert.equal(held, 1);
  advance(5000);
  assert.equal(held, 1, 'once per stop');
  w.move(500, 0);
  advance(HOLD_MS - 1);
  w.stop();
  advance(10);
  assert.equal(held, 1, 'lifted before the hold');
});
