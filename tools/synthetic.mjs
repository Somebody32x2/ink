/**
 * Synthetic strokes for the shape recognizer (src/shapes.js): drawn as a hand would, with a wobble and a jitter, from
 * a seeded random source, so they are the same on every run. The tests draw with them, and the fitter
 * (tools/calibrate.mjs) holds a hand's thresholds to them, so a fit to a few dozen strokes doesn't lose what every
 * hand needs (rectangles that aren't squares, trapezoids that aren't isosceles, letters that stay ink).
 *
 *   rng(seed) → () → [0, 1)
 *   stroke([[x, y], …]) → p          a stroke's flat points as the pad records them (addPoint drops points too close)
 *   ellipse({ cx, cy, a, b, ang, turns, t0, noise, seed, n }) → p     a hand-drawn ellipse (b = a: a circle), going
 *                                    `turns` round from angle t0, its radius wobbling by `noise` (a share)
 *   polygon(corners, { bow, seed, start, overshoot, step }) → p      a hand-drawn closed figure: sides bowed by `bow`
 *                                    units, starting `start` of the way round, drawn on `overshoot` of the way past
 *   run(a, b, r) → [[x, y], …]       a straight run from a to b (a point every 4 units, a little jitter)
 *   path(...corners) → p             a stroke through the corners in straight runs
 *   samples({ n, seed }) → [sample]  calibration samples (src/calibration.js): n of every figure, arrow and line at
 *                                    random sizes and turns, each `expected` its kind; and strokes that must stay ink
 *                                    (`expected` null): letters and signs at writing size, alone and among writing,
 *                                    scribbles, spirals, arcs, an 8, a heart
 */
import { addPoint } from '../src/model.js';

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export function stroke(xy) {
  const s = { p: [] };
  for (const [x, y] of xy) addPoint(s, x, y, 0.5);
  return s.p;
}

export function ellipse({ cx = 500, cy = 400, a = 100, b = a, ang = 0, turns = 1, t0 = 0.3, noise = 0, seed = 1, n = 160 }) {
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

export function polygon(corners, { bow = 0, seed = 1, start = 0, overshoot = 0, step = 3 } = {}) {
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

export function run(a, b, r = rng(5)) {
  const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4));
  const out = [];
  for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n + (r() - 0.5), a[1] + ((b[1] - a[1]) * k) / n + (r() - 0.5)]);
  return out;
}

export const path = (...cs) => stroke([cs[0], ...cs.slice(1).flatMap((c, i) => run(cs[i], c))]);

/** A line of writing: 30 strokes 14–26 units tall. */
function writing() {
  const w = [];
  for (let i = 0; i < 30; i++) {
    const h = 14 + ((i * 7) % 13);
    w.push({ p: stroke([[100 + i * 20, 200], [105 + i * 20, 200 - h], [110 + i * 20, 200]]) });
  }
  return w;
}

const centred = (cs) => {
  const cx = cs.reduce((s, q) => s + q[0], 0) / cs.length;
  const cy = cs.reduce((s, q) => s + q[1], 0) / cs.length;
  return cs.map(([x, y]) => [x - cx, y - cy]);
};

export function samples({ n = 16, seed = 77 } = {}) {
  const r = rng(seed);
  const U = (a, b) => a + (b - a) * r();
  const seedOf = () => Math.floor(r() * 1e6);
  const out = [];
  const add = (kind, expected, p, near = []) => out.push({ page: `synthetic~${kind}`, box: out.length, id: `s${out.length}`, expected, p, near });
  const fig = (corners) => {
    const ang = U(0, Math.PI * 2);
    const k = U(120, 320);
    const pts = corners.map(([x, y]) => [500 + k * (x * Math.cos(ang) - y * Math.sin(ang)), 400 + k * (x * Math.sin(ang) + y * Math.cos(ang))]);
    return polygon(pts, { bow: U(0, 0.025) * k, seed: seedOf(), start: r(), overshoot: U(0, 0.05) });
  };
  for (let i = 0; i < n; i++) {
    add('circle', 'circle', ellipse({ a: U(40, 220), noise: U(0, 0.08), turns: U(0.9, 1.2), t0: U(0, 6), seed: seedOf() }));
    const a = U(90, 220);
    add('ellipse', 'ellipse', ellipse({ a, b: a * U(0.35, 0.55), ang: U(0, 3), noise: U(0, 0.05), turns: U(0.95, 1.15), t0: U(0, 6), seed: seedOf() }));
    add('square', 'square', fig(centred([[0, 0], [1, 0], [1, 1], [0, 1]])));
    const h = U(0.4, 0.7);
    add('rect', 'rect', fig(centred([[0, 0], [1, 0], [1, h], [0, h]])));
    const d = U(0.45, 0.7);
    add('rhombus', 'rhombus', fig([[-0.7, 0], [0, -0.7 * d], [0.7, 0], [0, 0.7 * d]]));
    const top = U(0.35, 0.6);
    add('iso-trapezoid', 'iso-trapezoid', fig(centred([[0, 0], [1, 0], [(1 + top) / 2, -0.5], [(1 - top) / 2, -0.5]])));
    const sk = U(0.25, 0.45);
    add('parallelogram', 'parallelogram', fig(centred([[0, 0], [1, 0], [1 + sk, -0.5], [sk, -0.5]])));
    const tl = U(0.05, 0.15);
    const tr = U(0.35, 0.5);
    add('trapezoid', 'trapezoid', fig(centred([[0, 0], [1, 0], [1 - tr, -0.5], [tl, -0.5]])));
    add('equilateral', 'equilateral', fig(centred([[0, 0], [1, 0], [0.5, -Math.sqrt(3) / 2]])));
    add('right-isosceles', 'right-isosceles', fig(centred([[0, 0], [1, 0], [0, -1]])));
    const ap = U(0.25, 0.35);
    add('isosceles', 'isosceles', fig(centred([[0, 0], [1, 0], [0.5, -0.5 / Math.tan(ap)]])));
    add('right-triangle', 'right-triangle', fig(centred([[0, 0], [1, 0], [0, -U(0.45, 0.65)]])));
    add('triangle', 'triangle', fig(centred([[0, 0], [1, 0], [U(0.62, 0.75), -U(0.22, 0.3)]])));
    // arrows: a barb out and back then the other, a single flick, heads at both ends, or a curved shaft
    const L = U(150, 350);
    const t = U(0, Math.PI * 2);
    const A = [500, 400];
    const B = [500 + L * Math.cos(t), 400 + L * Math.sin(t)];
    const bl = L * U(0.07, 0.3);
    const ba = U(22, 38) * (Math.PI / 180);
    const barb = (P, dir, s) => [P[0] - bl * Math.cos(dir + s * ba), P[1] - bl * Math.sin(dir + s * ba)];
    const rr = rng(seedOf());
    const [b1, b2] = [barb(B, t, 1), barb(B, t, -1)];
    if (i % 4 === 0) add('arrow', 'arrow', stroke([A, ...run(A, B, rr), ...run(B, b1, rr), ...run(b1, B, rr), ...run(B, b2, rr)]));
    else if (i % 4 === 1) add('arrow', 'arrow', stroke([A, ...run(A, B, rr), ...run(B, b1, rr)]));
    else if (i % 4 === 2) {
      // an arc bulging U(0.15, 0.3) of its chord to one side, the head along its end
      const bulge = U(0.15, 0.3) * L * (r() < 0.5 ? -1 : 1);
      const arc = [];
      for (let k = 0; k <= 60; k++) {
        const u = k / 60;
        const off = bulge * Math.sin(Math.PI * u);
        arc.push([A[0] + u * (B[0] - A[0]) - off * Math.sin(t), A[1] + u * (B[1] - A[1]) + off * Math.cos(t)]);
      }
      const e = Math.atan2(arc[60][1] - arc[57][1], arc[60][0] - arc[57][0]);
      const [c1, c2] = [barb(B, e, 1), barb(B, e, -1)];
      add('arrow', 'arrow', stroke([...arc, ...run(B, c1, rr), ...run(c1, B, rr), ...run(B, c2, rr)]));
    } else {
      const [a1, a2] = [barb(A, t + Math.PI, 1), barb(A, t + Math.PI, -1)];
      add('arrow', 'arrow', stroke([a1, ...run(a1, A, rr), ...run(A, a2, rr), ...run(a2, A, rr), ...run(A, B, rr), ...run(B, b1, rr), ...run(b1, B, rr), ...run(B, b2, rr)]));
    }
    add('line', 'line', stroke([A, ...run(A, B, rr)]));
  }
  // writing: letters and signs at writing size, every other one among a line of writing
  const w = writing();
  for (let i = 0; i < 2 * n; i++) {
    const h = U(14, 28);
    const [x, y] = [700, 200];
    const near = i % 2 ? w : [];
    const ink = (what, p) => add(what, null, p, near);
    ink('o', ellipse({ cx: x, cy: y, a: (h * U(0.6, 1)) / 2, b: h / 2, ang: Math.PI / 2, noise: 0.05, turns: U(0.95, 1.15), seed: i + 1 }));
    ink('0', ellipse({ cx: x, cy: y, a: h * 0.8, b: h * U(0.3, 0.45), ang: Math.PI / 2, noise: 0.05, turns: U(0.95, 1.15), seed: i + 99 }));
    ink('v', path([x, y - h], [x + h * 0.4, y], [x + h * 0.8, y - h]));
    ink('>', path([x, y - h / 2], [x + h * 0.6, y - h / 4], [x, y]));
    ink('7', path([x, y - h], [x + h * 0.6, y - h], [x + h * 0.2, y + h * 0.3]));
    ink('check', path([x, y - h / 2], [x + h * 0.3, y], [x + h * 0.9, y - h * 1.2]));
    ink('->', path([x, y], [x + h * 1.2, y], [x + h * 0.9, y - h * 0.3], [x + h * 1.2, y], [x + h * 0.9, y + h * 0.3]));
    ink('z', path([x, y - h], [x + h * 0.7, y - h], [x, y], [x + h * 0.7, y]));
    ink('4', path([x + h * 0.5, y + h * 0.3], [x + h * 0.5, y - h], [x, y - h * 0.2], [x + h * 0.7, y - h * 0.2]));
    ink('d', polygon([[x, y], [x + h * 0.7, y], [x + h * 0.3, y - h]], { seed: i + 7 }));
  }
  // an O or a 0 written large on a blank page: tall and narrow
  for (let i = 0; i < n; i++) {
    const h = U(30, 56);
    add('O', null, ellipse({ a: h / 2, b: (h / 2) * U(0.45, 0.65), ang: Math.PI / 2 + U(-0.2, 0.2), noise: 0.04, turns: U(0.95, 1.15), seed: i + 300 }));
  }
  // not shapes at any size
  const sr = rng(seedOf());
  const scribble = [];
  let [x, y] = [400, 400];
  for (let i = 0; i < 200; i++) {
    x += (sr() - 0.5) * 30;
    y += (sr() - 0.5) * 30;
    scribble.push([x, y]);
  }
  add('scribble', null, stroke(scribble));
  const spiral = [];
  for (let t = 0; t < 4 * Math.PI; t += 0.05) spiral.push([500 + (20 + 12 * t) * Math.cos(t), 400 + (20 + 12 * t) * Math.sin(t)]);
  add('spiral', null, stroke(spiral));
  for (const turns of [0.5, 0.7]) add('arc', null, ellipse({ a: 120, noise: 0.03, turns }));
  add('twice round', null, ellipse({ a: 120, turns: 2.2 }));
  const heart = [];
  for (let t = 0; t <= Math.PI * 2; t += 0.04) heart.push([500 + 160 * Math.sin(t) ** 3, 400 - (130 * Math.cos(t) - 50 * Math.cos(2 * t) - 20 * Math.cos(3 * t) - 10 * Math.cos(4 * t))]);
  add('heart', null, stroke(heart));
  const S = [];
  for (let t = 0; t <= 1; t += 0.01) S.push([400 + 120 * Math.sin(Math.PI * 2 * t), 200 + 300 * t]);
  add('S', null, stroke(S));
  const eight = [];
  for (let t = 0; t <= Math.PI * 2; t += 0.05) eight.push([300 + 14 * Math.sin(2 * t), 300 - 25 * Math.cos(t)]);
  add('8', null, stroke(eight));
  return out;
}
