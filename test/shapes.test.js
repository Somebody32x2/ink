/** Shape recognition (shapes.js): what a held stroke becomes, what stays as drawn, following the pen, the hold. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recognize, follow, strokePoints, holdWatch, letterHeight, HOLD_MS, HOLD_PX, MIN_SHAPE, LETTER_K } from '../src/shapes.js';
import { addPoint } from '../src/model.js';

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
    assert.equal(s.ang % (Math.PI / 2), 0);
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

test('triangles and other four-sided figures keep their corners, with straight sides', () => {
  const tri = [[300, 500], [500, 200], [700, 520]];
  for (const opts of [{}, { start: 0.5, bow: 2 }, { overshoot: 0.06, seed: 3 }]) {
    const s = recognize(polygon(tri, opts));
    assert.equal(s?.kind, 'triangle', JSON.stringify(opts));
    const c = corners(s);
    assert.equal(c.length, 3);
    for (const q of tri) assert.ok(c.some((k) => Math.hypot(k[0] - q[0], k[1] - q[1]) < 14), `corner ${q} in ${JSON.stringify(c)}`);
  }
  const kite = [[500, 150], [650, 330], [500, 600], [350, 330]];
  const s = recognize(polygon(kite, { bow: 1 }));
  assert.equal(s?.kind, 'quad');
  // corners drawn sharp: each one is doubled in the outline
  assert.equal(s.xy.length, 2 + 3 * 4 + 2);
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
