/**
 * Shapes: a stroke that ends with the pen held still becomes the shape it was drawn as, and the shape keeps following
 * the pen (turned and scaled) until it lifts. No DOM. Coordinates are page units (model.js).
 *
 *   recognize(p, { shapes, near }) → shape | null
 *       p: a stroke's flat [x, y, pressure, …]. A straight line, a circle, an ellipse, a rectangle, a triangle or
 *       another four-sided figure; null when the stroke fits none of them well (it stays as drawn) or is too small:
 *       a line under MIN_LINE units, a closed shape under MIN_SHAPE or under LETTER_K times the writing's height
 *       (the median height of the last strokes in `near`, the page's strokes), so an "o" or a "0" stays a letter; a
 *       narrow loop under SMALL units is a letter too. Loops lean to circles: one becomes an ellipse only when it is
 *       big and clearly skewed (longer than OVAL_LONG, its axes' ratio under OVAL_SKEW).
 *       shapes: false → only the straight line, from any stroke long enough (the pad's snap before shapes)
 *   shape { kind, xy, pivot, ang? }
 *       kind: 'line' | 'circle' | 'ellipse' | 'rect' | 'triangle' | 'quad'
 *       xy: the outline as flat [x, y, …] (a closed one ends where it starts; corners doubled so they draw sharp)
 *       pivot: the point it turns and scales about while the pen keeps moving (a line's start, a closed shape's center)
 *       ang: the orientation of a rectangle or an ellipse (radians), kept square to the page when near it
 *   follow(shape, from, to) → shape       turned and scaled about its pivot so that `from` lands on `to`
 *   strokePoints(xy, pressure) → p        the outline as a stroke's points
 *   holdWatch({ ms, px, onHold, clock }) → { move(x, y), stop() }
 *       onHold() once the pen has stayed within `px` of one spot for `ms`; `clock` gives setTimeout / clearTimeout
 */

export const HOLD_MS = 550;
export const HOLD_PX = 5; // screen px the pen may wander while held
export const MIN_LINE = 24;
export const MIN_SHAPE = 30;
export const LETTER_K = 1.8;

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const SAMPLES = 96;
const LINE_DEV = 0.1; // a line's farthest point from its chord, as a share of the chord
const LINE_PATH = 1.2; // the path no longer than this times the chord (no back and forth)
const MIN_TURNS = 0.78; // a closed shape goes this far around its center, and at most MAX_TURNS
const MAX_TURNS = 1.6;
const GAP = 0.55; // and ends this close to its start, as a share of its box's diagonal
const ELL_ERR = 0.035; // mean distance from the fit, as a share of the diagonal
const ELL_MAX = 0.12; // the farthest point from it
const ELL_THIN = 0.12; // an ellipse thinner than this is a loop, not a shape
const OVAL_LONG = 120; // an ellipse longer than this (units)…
const OVAL_SKEW = 0.65; // …with its axes' ratio under this stays an ellipse; any other loop is a circle
const SMALL = 64; // a loop under this many units…
const SMALL_ROUND = 0.7; // …narrower than this ratio is a letter (0, O, D), not a shape
const WRITING = 60; // strokes under this tall are writing, for the letter height
const POLY_EPS = 0.05; // corner finding tolerance, as a share of the diagonal
const POLY_ERR = 0.025;
const POLY_MAX = 0.09;
const POLY_BETTER = 0.7; // a polygon wins over the ellipse when its error is under this share of the ellipse's
const STRAIGHT = 28 * DEG; // a corner turning less than this is no corner
const SPIKE = 150 * DEG; // one turning more is the pen doubling back
const RIGHT = 18 * DEG; // a four-sided figure whose angles are all this close to right is a rectangle
const SQUARE_TO_PAGE = 7 * DEG; // a rectangle or ellipse this close to the page's axes is put square to them
const FOLLOW_SNAP = 3 * DEG;

const round1 = (v) => Math.round(v * 10) / 10;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// ---------------------------------------------------------------- recognition

export function recognize(p, { shapes = true, near = null } = {}) {
  const pts = [];
  for (let i = 0; i + 1 < p.length; i += 3) pts.push([p[i], p[i + 1]]);
  if (pts.length < 2) return null;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const chord = dist(first, last);
  if (!shapes) return chord >= MIN_LINE ? line(first, last) : null;
  const len = pathLength(pts);
  if (chord >= MIN_LINE && len <= chord * LINE_PATH && maxOffLine(pts, first, last) <= Math.max(3, chord * LINE_DEV)) return line(first, last);
  return closedShape(pts, len, Math.max(MIN_SHAPE, LETTER_K * letterHeight(near)));
}

/** The median height of the last strokes of writing (under WRITING units tall, more than a dot); 0 with too few. */
export function letterHeight(strokes) {
  const hs = [];
  for (let i = (strokes?.length ?? 0) - 1; i >= 0 && hs.length < 40; i--) {
    const s = strokes[i];
    if (s.k === 1) continue;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (let j = 1; j < s.p.length; j += 3) {
      y0 = Math.min(y0, s.p[j]);
      y1 = Math.max(y1, s.p[j]);
    }
    if (y1 - y0 >= 4 && y1 - y0 < WRITING) hs.push(y1 - y0);
  }
  if (hs.length < 5) return 0;
  hs.sort((a, b) => a - b);
  return hs[hs.length >> 1];
}

const line = (a, b) => ({ kind: 'line', xy: [a[0], a[1], b[0], b[1]], pivot: [a[0], a[1]] });

function pathLength(pts) {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]);
  return len;
}

function maxOffLine(pts, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = Math.hypot(dx, dy);
  let most = 0;
  for (const q of pts) most = Math.max(most, Math.abs((q[0] - a[0]) * dy - (q[1] - a[1]) * dx) / l);
  return most;
}

/** `m` points evenly spaced along the path, its ends included. */
export function resample(pts, m = SAMPLES) {
  const step = pathLength(pts) / (m - 1);
  const out = [pts[0]];
  let [px, py] = pts[0];
  let need = step;
  for (let i = 1; i < pts.length && step > 0; i++) {
    const [qx, qy] = pts[i];
    let d = Math.hypot(qx - px, qy - py);
    while (d >= need && out.length < m - 1) {
      const t = need / d;
      px += t * (qx - px);
      py += t * (qy - py);
      out.push([px, py]);
      d -= need;
      need = step;
    }
    need -= d;
    px = qx;
    py = qy;
  }
  while (out.length < m) out.push(pts[pts.length - 1]);
  out[m - 1] = pts[pts.length - 1];
  return out;
}

function box(pts) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return [x0, y0, x1, y1];
}

/** How far around (cx, cy) the path goes, in turns (signed). */
function turns(pts, cx, cy) {
  let sum = 0;
  let prev = Math.atan2(pts[0][1] - cy, pts[0][0] - cx);
  for (let i = 1; i < pts.length; i++) {
    const a = Math.atan2(pts[i][1] - cy, pts[i][0] - cx);
    let d = a - prev;
    if (d > Math.PI) d -= TAU;
    else if (d < -Math.PI) d += TAU;
    sum += d;
    prev = a;
  }
  return sum / TAU;
}

function closedShape(raw, len, least) {
  const [x0, y0, x1, y1] = box(raw);
  const diag = Math.hypot(x1 - x0, y1 - y0);
  const size = Math.max(x1 - x0, y1 - y0);
  if (size < least || len < least) return null;
  const pts = resample(raw);
  const t = Math.abs(turns(pts, (x0 + x1) / 2, (y0 + y1) / 2));
  if (t < MIN_TURNS || t > MAX_TURNS) return null;
  // short of a full turn it must still end near its start (drawn past it, the end is anywhere on the first side)
  if (t < 1 && dist(raw[0], raw[raw.length - 1]) > GAP * diag) return null;
  const ell = fitEllipse(pts, diag);
  const poly = fitPolygon(pts, diag);
  if (poly && poly.err <= POLY_ERR && poly.max <= POLY_MAX && (!ell || poly.err < ell.err * POLY_BETTER)) return polygonShape(poly.corners);
  if (!ell || ell.err > ELL_ERR || ell.max > ELL_MAX || ell.b / ell.a < ELL_THIN) return null;
  if (size < SMALL && ell.b / ell.a < SMALL_ROUND) return null;
  return ellipseShape(ell);
}

// ---------------------------------------------------------------- ellipses

/**
 * The ellipse through the points: its axes from their spread (principal axes), then an axis-aligned conic
 * A u² + B v² + C u + D v = 1 in that frame by least squares, which frees the center. Error: mean and largest
 * distance of the points from it (along the ray from its center), as shares of `diag`.
 */
export function fitEllipse(pts, diag) {
  const n = pts.length;
  let mx = 0;
  let my = 0;
  for (const [x, y] of pts) {
    mx += x / n;
    my += y / n;
  }
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const [x, y] of pts) {
    sxx += (x - mx) ** 2;
    syy += (y - my) ** 2;
    sxy += (x - mx) * (y - my);
  }
  let ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const k = Math.sqrt((sxx + syy) / n) || 1; // scaled to about 1, for a well-conditioned solve
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  const N = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  const r = [0, 0, 0, 0];
  for (const [x, y] of pts) {
    const u = ((x - mx) * cos + (y - my) * sin) / k;
    const v = (-(x - mx) * sin + (y - my) * cos) / k;
    const f = [u * u, v * v, u, v];
    for (let i = 0; i < 4; i++) {
      r[i] += f[i];
      for (let j = 0; j < 4; j++) N[i][j] += f[i] * f[j];
    }
  }
  const sol = solve(N, r);
  if (!sol) return null;
  const [A, B, C, D] = sol;
  if (!(A > 0 && B > 0)) return null;
  const u0 = -C / (2 * A);
  const v0 = -D / (2 * B);
  const K = 1 + A * u0 * u0 + B * v0 * v0;
  if (!(K > 0)) return null;
  let a = Math.sqrt(K / A) * k;
  let b = Math.sqrt(K / B) * k;
  const cx = mx + (u0 * cos - v0 * sin) * k;
  const cy = my + (u0 * sin + v0 * cos) * k;
  if (b > a) {
    [a, b] = [b, a];
    ang += Math.PI / 2;
  }
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  let sum = 0;
  let max = 0;
  for (const [x, y] of pts) {
    const u = (x - cx) * c + (y - cy) * s;
    const v = -(x - cx) * s + (y - cy) * c;
    const q = Math.hypot(u, v);
    const e = Math.hypot(u / a, v / b);
    const d = e > 0 ? q * Math.abs(1 - 1 / e) : Math.min(a, b);
    sum += d;
    max = Math.max(max, d);
  }
  return { cx, cy, a, b, ang, err: sum / n / diag, max: max / diag };
}

/** Gaussian elimination with partial pivoting; null when singular. */
function solve(M, r) {
  const n = r.length;
  const m = M.map((row, i) => [...row, r[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let i = c + 1; i < n; i++) if (Math.abs(m[i][c]) > Math.abs(m[piv][c])) piv = i;
    if (Math.abs(m[piv][c]) < 1e-12) return null;
    [m[c], m[piv]] = [m[piv], m[c]];
    for (let i = c + 1; i < n; i++) {
      const f = m[i][c] / m[c][c];
      for (let j = c; j <= n; j++) m[i][j] -= f * m[c][j];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = m[i][n];
    for (let j = i + 1; j < n; j++) s -= m[i][j] * x[j];
    x[i] = s / m[i][i];
  }
  return x;
}

/** Turned to the page's axes when within SQUARE_TO_PAGE of them (every quarter turn). */
function squared(ang) {
  const q = Math.round(ang / (Math.PI / 2)) * (Math.PI / 2);
  return Math.abs(ang - q) < SQUARE_TO_PAGE ? q + 0 : ang; // (+ 0: never -0)
}

function ellipseShape({ cx, cy, a, b, ang }) {
  const round = 2 * a <= OVAL_LONG || b / a >= OVAL_SKEW;
  if (round) a = b = (a + b) / 2;
  ang = round ? 0 : squared(ang);
  const per = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
  const n = Math.max(24, Math.min(160, Math.ceil(per / 6)));
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const xy = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * TAU;
    const u = a * Math.cos(t);
    const v = b * Math.sin(t);
    xy.push(cx + u * c - v * s, cy + u * s + v * c);
  }
  xy.push(xy[0], xy[1]);
  return round ? { kind: 'circle', xy, pivot: [cx, cy] } : { kind: 'ellipse', xy, pivot: [cx, cy], ang };
}

// ---------------------------------------------------------------- polygons

/** Ramer–Douglas–Peucker: the indices of the points kept. */
function simplify(pts, eps) {
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    let most = -1;
    let at = -1;
    for (let k = i + 1; k < j; k++) {
      const d = segDist(pts[k], pts[i], pts[j]);
      if (d > most) {
        most = d;
        at = k;
      }
    }
    if (most > eps) {
      keep[at] = 1;
      stack.push([i, at], [at, j]);
    }
  }
  const out = [];
  keep.forEach((k, i) => k && out.push(pts[i]));
  return out;
}

function segDist(q, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(a[0] + t * dx - q[0], a[1] + t * dy - q[1]);
}

/** How sharply the outline turns at corner i of the closed polygon v (0 straight on, π doubling back). */
function turnAt(v, i) {
  const a = v[(i + v.length - 1) % v.length];
  const b = v[i];
  const c = v[(i + 1) % v.length];
  const t = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
  return Math.abs(Math.atan2(Math.sin(t), Math.cos(t)));
}

const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** The corners of a closed path: simplified, then corners that are none (straight on, doubling back, too close) go. */
export function fitPolygon(pts, diag) {
  let v = simplify(pts, POLY_EPS * diag);
  const near = 0.1 * diag;
  if (v.length > 2 && dist(v[0], v[v.length - 1]) < near) v = [mid(v[0], v[v.length - 1]), ...v.slice(1, -1)];
  for (let changed = true; changed && v.length > 2; ) {
    changed = false;
    // the closest pair of neighbours, merged
    let close = -1;
    let closest = near;
    for (let i = 0; i < v.length; i++) {
      const d = dist(v[i], v[(i + 1) % v.length]);
      if (d < closest) {
        closest = d;
        close = i;
      }
    }
    if (close >= 0) {
      const j = (close + 1) % v.length;
      v[close] = mid(v[close], v[j]);
      v.splice(j, 1);
      changed = true;
      continue;
    }
    // the least corner: on a straight side, or the tip of a doubling back
    let worst = -1;
    let score = 0;
    for (let i = 0; i < v.length; i++) {
      const t = turnAt(v, i);
      const s = t < STRAIGHT ? STRAIGHT - t : t > SPIKE ? t - SPIKE : 0;
      if (s > score) {
        score = s;
        worst = i;
      }
    }
    if (worst >= 0) {
      v.splice(worst, 1);
      changed = true;
    }
  }
  if (v.length !== 3 && v.length !== 4) return null;
  let sum = 0;
  let max = 0;
  for (const q of pts) {
    let d = Infinity;
    for (let i = 0; i < v.length; i++) d = Math.min(d, segDist(q, v[i], v[(i + 1) % v.length]));
    sum += d;
    max = Math.max(max, d);
  }
  return { corners: v, err: sum / pts.length / diag, max: max / diag };
}

function polygonShape(v) {
  let cx = 0;
  let cy = 0;
  for (const [x, y] of v) {
    cx += x / v.length;
    cy += y / v.length;
  }
  let kind = v.length === 3 ? 'triangle' : 'quad';
  let ang;
  if (v.length === 4 && v.every((_, i) => Math.abs(turnAt(v, i) - Math.PI / 2) < RIGHT)) {
    // a rectangle: its orientation from the sides' directions (averaged a quarter turn apart), its sides where the
    // corners on them are on average
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < 4; i++) {
      const a = v[i];
      const b = v[(i + 1) % 4];
      const l = dist(a, b);
      const t = 4 * Math.atan2(b[1] - a[1], b[0] - a[0]);
      sx += l * Math.cos(t);
      sy += l * Math.sin(t);
    }
    ang = squared(Math.atan2(sy, sx) / 4);
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const us = v.map(([x, y]) => (x - cx) * c + (y - cy) * s).sort((p, q) => p - q);
    const ws = v.map(([x, y]) => -(x - cx) * s + (y - cy) * c).sort((p, q) => p - q);
    const u0 = (us[0] + us[1]) / 2;
    const u1 = (us[2] + us[3]) / 2;
    const w0 = (ws[0] + ws[1]) / 2;
    const w1 = (ws[2] + ws[3]) / 2;
    const at = (u, w) => [cx + u * c - w * s, cy + u * s + w * c];
    v = [at(u0, w0), at(u1, w0), at(u1, w1), at(u0, w1)];
    [cx, cy] = at((u0 + u1) / 2, (w0 + w1) / 2);
    kind = 'rect';
  }
  const xy = [v[0][0], v[0][1]];
  for (let i = 1; i < v.length; i++) xy.push(v[i][0], v[i][1], v[i][0], v[i][1]);
  xy.push(v[0][0], v[0][1]);
  return kind === 'rect' ? { kind, xy, pivot: [cx, cy], ang } : { kind, xy, pivot: [cx, cy] };
}

// ---------------------------------------------------------------- after the snap

export function follow(shape, from, to) {
  const [ox, oy] = shape.pivot;
  const ux = from[0] - ox;
  const uy = from[1] - oy;
  const lu = Math.hypot(ux, uy);
  if (lu < 1e-6) return shape;
  const vx = to[0] - ox;
  const vy = to[1] - oy;
  const k = Math.hypot(vx, vy) / lu;
  let rot = shape.kind === 'circle' ? 0 : Math.atan2(vy, vx) - Math.atan2(uy, ux);
  let ang = shape.ang;
  if (ang !== undefined) {
    const q = Math.round((ang + rot) / (Math.PI / 2)) * (Math.PI / 2) + 0;
    if (Math.abs(ang + rot - q) < FOLLOW_SNAP) {
      rot = q - ang;
      ang = q;
    } else ang += rot;
  }
  const c = Math.cos(rot) * k;
  const s = Math.sin(rot) * k;
  const xy = new Array(shape.xy.length);
  for (let i = 0; i < xy.length; i += 2) {
    const x = shape.xy[i] - ox;
    const y = shape.xy[i + 1] - oy;
    xy[i] = ox + x * c - y * s;
    xy[i + 1] = oy + x * s + y * c;
  }
  return ang === undefined ? { ...shape, xy } : { ...shape, xy, ang };
}

export function strokePoints(xy, pressure) {
  const p = [];
  for (let i = 0; i < xy.length; i += 2) p.push(round1(xy[i]), round1(xy[i + 1]), pressure);
  return p;
}

// ---------------------------------------------------------------- the hold

export function holdWatch({ ms = HOLD_MS, px = HOLD_PX, onHold, clock = globalThis }) {
  let at = null;
  let timer = 0;
  let stopped = false;
  return {
    move(x, y) {
      if (stopped || (at && Math.hypot(x - at[0], y - at[1]) <= px)) return;
      at = [x, y];
      clock.clearTimeout(timer);
      timer = clock.setTimeout(() => {
        timer = 0;
        onHold();
      }, ms);
    },
    stop() {
      stopped = true;
      clock.clearTimeout(timer);
    },
  };
}
