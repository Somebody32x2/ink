/**
 * Shapes: a stroke that ends with the pen held still becomes the shape it was drawn as, and the shape keeps following
 * the pen (turned and scaled) until it lifts. No DOM. Coordinates are page units (model.js).
 *
 *   recognize(p, { shapes, near, thresholds }) → shape | null
 *       p: a stroke's flat [x, y, pressure, …]. A straight line, an arrow, a circle, an ellipse, a four-sided figure
 *       or a triangle; null when the stroke fits none of them well (it stays as drawn) or is too small:
 *       a line under MIN_LINE units, a closed shape under MIN_SHAPE or under LETTER_K times the writing's height
 *       (the median height of the last strokes in `near`, the page's strokes), so an "o" or a "0" stays a letter; a
 *       narrow loop under SMALL units is a letter too. Loops lean to circles: one becomes an ellipse only when it is
 *       big and clearly skewed (longer than OVAL_LONG, its axes' ratio under OVAL_SKEW).
 *       Four corners or three are matched to the cleanest figure that fits them (QUADS, TRIANGLES: square, rectangle,
 *       rhombus, isosceles trapezoid, parallelogram, trapezoid; equilateral, right isosceles, isosceles, right), each
 *       when no corner has to move more than its tolerance (a share of the mean side); else the corners as drawn.
 *       Arrows: a shaft (straight, or curved and kept as drawn) with barbs flicked back at one end or both, at least
 *       as long as a closed shape must be big; a "V" held with its tip at the end of a line in `near` becomes a head
 *       on that end, along the line; a big, even "V" on its own an even chevron.
 *       shapes: false → only the straight line, from any stroke long enough (the pad's snap before shapes)
 *       thresholds: some of DEFAULTS changed (the rest stay); every name in capitals above is one of them
 *   DEFAULTS                              every threshold recognition decides by, in one object (lengths in units,
 *                                         angles in degrees, shares as fractions); tools/calibrate.mjs fits them to
 *                                         strokes drawn on a calibration sheet
 *   shape { kind, xy, pivot, ang? }
 *       kind: 'line' | 'arrow' | 'arrowhead' | 'chevron' | 'circle' | 'ellipse' | 'square' | 'rect' | 'rhombus' |
 *         'iso-trapezoid' | 'parallelogram' | 'trapezoid' | 'quad' | 'equilateral' | 'right-isosceles' |
 *         'isosceles' | 'right-triangle' | 'triangle'
 *       xy: the outline as flat [x, y, …] (a closed one ends where it starts; corners doubled so they draw sharp)
 *       pivot: the point it turns and scales about while the pen keeps moving (a line's or arrow's start, a closed
 *         shape's center)
 *       ang: an ellipse's or a figure's orientation (radians; a figure's: its side or diagonal nearest the page's
 *         axes), put square to the page within SQUARE_TO_PAGE
 *   follow(shape, from, to) → shape       turned and scaled about its pivot so that `from` lands on `to` (an
 *                                         arrowhead or a chevron stays where it is)
 *   strokePoints(xy, pressure) → p        the outline as a stroke's points
 *   holdWatch({ ms, px, onHold, clock }) → { move(x, y), stop() }
 *       onHold() once the pen has stayed within `px` of one spot for `ms`; `clock` gives setTimeout / clearTimeout
 */

export const HOLD_MS = 550;
export const HOLD_PX = 5; // screen px the pen may wander while held

/** Every threshold recognition decides by. Lengths in units, angles in degrees, the rest shares (see each). */
export const DEFAULTS = Object.freeze({
  // sizes
  MIN_LINE: 24, // the shortest line (between its ends)
  MIN_SHAPE: 30, // the least size of a closed shape or an arrow's shaft…
  LETTER_K: 1.8, // …and with writing near, at least this many times its letters' height
  WRITING: 60, // strokes under this tall are writing, for the letter height…
  LETTER_DOT: 4, // …and over this (less is a dot)
  LETTER_COUNT: 5, // the letter height needs this many strokes of writing (else none)
  // lines
  LINE_DEV: 0.1, // a line's farthest point from its chord, as a share of the chord…
  LINE_SLACK: 3, // …or this many units, whichever is more
  LINE_PATH: 1.2, // the path no longer than this times the chord (no back and forth)
  // closed shapes
  MIN_TURNS: 0.78, // a closed shape goes this far around its center, and at most MAX_TURNS
  MAX_TURNS: 1.6,
  GAP: 0.55, // and ends this close to its start, as a share of its box's diagonal
  ELL_ERR: 0.035, // an ellipse's mean distance from the fit, as a share of the diagonal
  ELL_MAX: 0.12, // the farthest point from it
  ELL_THIN: 0.12, // an ellipse thinner than this is a loop, not a shape
  OVAL_LONG: 120, // an ellipse longer than this (units)…
  OVAL_SKEW: 0.65, // …with its axes' ratio under this stays an ellipse; any other loop is a circle
  SMALL: 64, // a loop under this many units…
  SMALL_ROUND: 0.7, // …narrower than this ratio is a letter (0, O, D), not a shape
  POLY_EPS: 0.05, // corner finding tolerance, as a share of the diagonal
  POLY_NEAR: 0.1, // corners closer than this share of the diagonal are one
  POLY_ERR: 0.025, // a polygon's mean distance from the stroke, as a share of the diagonal
  POLY_MAX: 0.09, // the farthest point from it
  POLY_BETTER: 0.7, // a polygon wins over the ellipse when its error is under this share of the ellipse's
  STRAIGHT: 28, // a corner turning less than this (degrees) is no corner
  SPIKE: 165, // one turning more is the pen doubling back
  // clean figures: each fits when no corner moves more than this share of the mean side (tried in this order)
  TOL_SQUARE: 0.07,
  TOL_RECT: 0.08,
  TOL_RHOMBUS: 0.08,
  TOL_ISO_TRAPEZOID: 0.05,
  TOL_PARALLELOGRAM: 0.07,
  TOL_TRAPEZOID: 0.05,
  TOL_EQUILATERAL: 0.08,
  TOL_RIGHT_ISOSCELES: 0.08,
  TOL_ISOSCELES: 0.07,
  TOL_RIGHT_TRIANGLE: 0.07,
  // arrows
  ARROW_EPS: 0.025, // corner finding tolerance, as a share of the diagonal
  ARROW_OPEN: 0.3, // its ends at least this share of the shaft apart (closer is a closed figure)
  SHAFT_TURN: 60, // an arrow's shaft bends less than this at each corner (a head's barb turns back far more)
  BARB_BACK: 75, // a barb leaves the tip at most this far from straight back along the shaft
  BARB_ONE: 55, // a lone barb at most this far (wider is a check mark)
  BARB_LEAST: 6, // and at least this far
  HEAD_MAX: 0.55, // a head is at most this share of its shaft long…
  HEAD_MIN: 0.07, // …and at least this share (less is a flick of the pen)…
  HEAD_LEAST: 8, // …and at least this many units
  // chevrons ("V"s)
  V_EPS: 0.08, // corner finding tolerance, as a share of the diagonal
  V_EVEN: 0.4, // a chevron's shorter arm is at least this share of its longer…
  V_MIN_OPEN: 20, // …it opens at least this wide…
  V_MAX_OPEN: 130, // …and at most this wide
  V_ALONE: 0.75, // on its own (no line to point), the arms this even, its opening at most V_OPEN (an L or a 7 stays)
  V_OPEN: 80,
  ATTACH: 0.7, // a chevron's tip this close to a line's end (a share of its arms' length…
  ATTACH_LEAST: 10, // …at least this many units) is its head…
  ATTACH_ANGLE: 45, // …when it opens back along the line within this
});

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const SAMPLES = 96;
const BARB_ANG = 28 * DEG; // a clean head's barbs, either side of the shaft
const BARB_MIN = 0.05; // its barbs' length: as drawn, kept between these shares of the shaft
const BARB_MAX = 0.35;
const SQUARE_TO_PAGE = 7 * DEG; // a rectangle or ellipse this close to the page's axes is put square to them
const FOLLOW_SNAP = 3 * DEG;

const round1 = (v) => Math.round(v * 10) / 10;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// ---------------------------------------------------------------- recognition

export function recognize(p, { shapes = true, near = null, thresholds = null } = {}) {
  const T = thresholds ? { ...DEFAULTS, ...thresholds } : DEFAULTS;
  const pts = [];
  for (let i = 0; i + 1 < p.length; i += 3) pts.push([p[i], p[i + 1]]);
  if (pts.length < 2) return null;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const chord = dist(first, last);
  if (!shapes) return chord >= T.MIN_LINE ? line(first, last) : null;
  const len = pathLength(pts);
  const least = Math.max(T.MIN_SHAPE, T.LETTER_K * letterHeight(near, T));
  const v = chevron(pts, T);
  const head = v && headOnLine(v, near, least, T);
  if (head) return head;
  const arrow = arrowShape(pts, least, T);
  if (arrow) return arrow;
  if (chord >= T.MIN_LINE && len <= chord * T.LINE_PATH && maxOffLine(pts, first, last) <= Math.max(T.LINE_SLACK, chord * T.LINE_DEV)) return line(first, last);
  return closedShape(pts, len, least, T) ?? (v && freeChevron(v, least, T));
}

/** The median height of the last strokes of writing (under WRITING units tall, more than a dot); 0 with too few. */
export function letterHeight(strokes, T = DEFAULTS) {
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
    if (y1 - y0 >= T.LETTER_DOT && y1 - y0 < T.WRITING) hs.push(y1 - y0);
  }
  if (hs.length < T.LETTER_COUNT) return 0;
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

function closedShape(raw, len, least, T) {
  const [x0, y0, x1, y1] = box(raw);
  const diag = Math.hypot(x1 - x0, y1 - y0);
  const size = Math.max(x1 - x0, y1 - y0);
  if (size < least || len < least) return null;
  const pts = resample(raw);
  const t = Math.abs(turns(pts, (x0 + x1) / 2, (y0 + y1) / 2));
  if (t < T.MIN_TURNS || t > T.MAX_TURNS) return null;
  // short of a full turn it must still end near its start (drawn past it, the end is anywhere on the first side)
  if (t < 1 && dist(raw[0], raw[raw.length - 1]) > T.GAP * diag) return null;
  const ell = fitEllipse(pts, diag);
  const poly = fitPolygon(pts, diag, T);
  if (poly && poly.err <= T.POLY_ERR && poly.max <= T.POLY_MAX && (!ell || poly.err < ell.err * T.POLY_BETTER)) return polygonShape(poly.corners, T);
  if (!ell || ell.err > T.ELL_ERR || ell.max > T.ELL_MAX || ell.b / ell.a < T.ELL_THIN) return null;
  if (size < T.SMALL && ell.b / ell.a < T.SMALL_ROUND) return null;
  return ellipseShape(ell, T);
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

function ellipseShape({ cx, cy, a, b, ang }, T) {
  const round = 2 * a <= T.OVAL_LONG || b / a >= T.OVAL_SKEW;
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
function simplifyAt(pts, eps) {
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
  keep.forEach((k, i) => k && out.push(i));
  return out;
}
const simplify = (pts, eps) => simplifyAt(pts, eps).map((i) => pts[i]);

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
export function fitPolygon(pts, diag, T = DEFAULTS) {
  let v = simplify(pts, T.POLY_EPS * diag);
  const near = T.POLY_NEAR * diag;
  const straight = T.STRAIGHT * DEG;
  const spike = T.SPIKE * DEG;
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
      const s = t < straight ? straight - t : t > spike ? t - spike : 0;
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

// ---- clean forms: the drawn corners are matched to the likeliest regular figure that fits them

const centroid = (v) => [v.reduce((s, q) => s + q[0], 0) / v.length, v.reduce((s, q) => s + q[1], 0) / v.length];
/** Twice the signed area (its sign: the direction the corners go round). */
function area2(v) {
  let a = 0;
  for (let i = 0; i < v.length; i++) {
    const [x0, y0] = v[i];
    const [x1, y1] = v[(i + 1) % v.length];
    a += x0 * y1 - x1 * y0;
  }
  return a;
}
const rot = ([x, y], t) => [x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t)];
const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const angOf = (d) => Math.atan2(d[1], d[0]);
const wrap = (t) => Math.atan2(Math.sin(t), Math.cos(t));
/** The corners turned by k places (the same figure, starting elsewhere). */
const shift = (v, k) => v.map((_, i) => v[(i + k) % v.length]);

/** The template `w` placed (turned, scaled, moved) to fit the corners `v` best, corner for corner (least squares). */
function placed(v, w) {
  const [vx, vy] = centroid(v);
  const [wx, wy] = centroid(w);
  let re = 0;
  let im = 0;
  let den = 0;
  for (let i = 0; i < v.length; i++) {
    const zx = v[i][0] - vx;
    const zy = v[i][1] - vy;
    const ux = w[i][0] - wx;
    const uy = w[i][1] - wy;
    re += ux * zx + uy * zy;
    im += ux * zy - uy * zx;
    den += ux * ux + uy * uy;
  }
  return w.map(([x, y]) => {
    const ux = x - wx;
    const uy = y - wy;
    return [vx + (re * ux - im * uy) / den, vy + (im * ux + re * uy) / den];
  });
}
/** A regular n-gon going round the same way as `v`. */
const regular = (v, n) => Array.from({ length: n }, (_, k) => [Math.cos((TAU * k) / n), Math.sign(area2(v)) * Math.sin((TAU * k) / n)]);

/** The four corners as a center and two half diagonals: c + p, c + q, c - p, c - q (a parallelogram's). */
function halves(v) {
  return { c: centroid(v), p: [(v[0][0] - v[2][0]) / 2, (v[0][1] - v[2][1]) / 2], q: [(v[1][0] - v[3][0]) / 2, (v[1][1] - v[3][1]) / 2] };
}
const fromHalves = ({ c, p, q }) => [add(c, p), add(c, q), add(c, p, -1), add(c, q, -1)];
/** Two directions turned towards each other (or apart) by half the difference each until they are a right angle apart. */
function squareUp(p, q) {
  const t = wrap(angOf(q) - angOf(p));
  const d = (t - Math.sign(t || 1) * (Math.PI / 2)) / 2;
  return [rot(p, d), rot(q, -d)];
}
/** Two vectors brought to their mean length. */
function evenUp(p, q) {
  const lp = Math.hypot(...p);
  const lq = Math.hypot(...q);
  const l = (lp + lq) / 2;
  return [[(p[0] * l) / lp, (p[1] * l) / lp], [(q[0] * l) / lq, (q[1] * l) / lq]];
}
/** One pair of opposite sides (0–1 and 3–2) made parallel, each kept at its corners' mean height across; iso: centred on one axis. */
function trapezoid(v, iso) {
  const d = add(sub(v[1], v[0]), sub(v[2], v[3]));
  if (sub(v[1], v[0])[0] * sub(v[2], v[3])[0] + sub(v[1], v[0])[1] * sub(v[2], v[3])[1] <= 0) return null;
  const t = angOf(d);
  const o = centroid(v);
  const uw = v.map((q) => rot(sub(q, o), -t));
  const wa = (uw[0][1] + uw[1][1]) / 2;
  const wb = (uw[2][1] + uw[3][1]) / 2;
  let sa = 0;
  let sb = 0;
  if (iso) {
    const ma = (uw[0][0] + uw[1][0]) / 2;
    const mb = (uw[2][0] + uw[3][0]) / 2;
    sa = (mb - ma) / 2;
    sb = (ma - mb) / 2;
  }
  const out = [[uw[0][0] + sa, wa], [uw[1][0] + sa, wa], [uw[2][0] + sb, wb], [uw[3][0] + sb, wb]];
  return out.map((q) => add(o, rot(q, t)));
}
/** Of the figures from `fit(corners turned by k)`, the one closest to `v`, turned back. */
function bestTurn(v, fit) {
  let best = null;
  for (let k = 0; k < v.length; k++) {
    const f = fit(shift(v, k));
    if (!f) continue;
    const g = shift(f, v.length - k);
    const e = moved(v, g);
    if (!best || e < best.e) best = { f: g, e };
  }
  return best?.f ?? null;
}
/** The most any corner moved. */
const moved = (v, f) => Math.max(...v.map((q, i) => dist(q, f[i])));

/** Quadrilaterals and triangles, the cleanest first; each fits when no corner moves more than its tolerance (a DEFAULTS name) of the mean side. */
const QUADS = [
  ['square', 'TOL_SQUARE', (v) => placed(v, regular(v, 4))],
  ['rect', 'TOL_RECT', (v) => {
    const h = halves(v);
    [h.p, h.q] = evenUp(h.p, h.q);
    return fromHalves(h);
  }],
  ['rhombus', 'TOL_RHOMBUS', (v) => {
    const h = halves(v);
    [h.p, h.q] = squareUp(h.p, h.q);
    return fromHalves(h);
  }],
  ['iso-trapezoid', 'TOL_ISO_TRAPEZOID', (v) => bestTurn(v, (u) => trapezoid(u, true))],
  ['parallelogram', 'TOL_PARALLELOGRAM', (v) => fromHalves(halves(v))],
  ['trapezoid', 'TOL_TRAPEZOID', (v) => bestTurn(v, (u) => trapezoid(u, false))],
];
const TRIANGLES = [
  ['equilateral', 'TOL_EQUILATERAL', (v) => placed(v, regular(v, 3))],
  ['right-isosceles', 'TOL_RIGHT_ISOSCELES', (v) => bestTurn(v, (u) => placed(u, [[0, 0], [1, 0], [0, Math.sign(area2(u))]]))],
  ['isosceles', 'TOL_ISOSCELES', (v) => bestTurn(v, ([a, b, c]) => {
    const [p, q] = evenUp(sub(b, a), sub(c, a));
    return [a, add(a, p), add(a, q)];
  })],
  ['right-triangle', 'TOL_RIGHT_TRIANGLE', (v) => bestTurn(v, ([a, b, c]) => {
    const [p, q] = squareUp(sub(b, a), sub(c, a));
    return [a, add(a, p), add(a, q)];
  })],
];
/** Sides (and a rhombus's or square's diagonals) whose direction may be put square to the page. */
const DIAGONALS = new Set(['square', 'rhombus']);

function polygonShape(v, T) {
  const side = v.reduce((s, q, i) => s + dist(q, v[(i + 1) % v.length]), 0) / v.length;
  let kind = v.length === 3 ? 'triangle' : 'quad';
  for (const [name, tol, fit] of v.length === 3 ? TRIANGLES : QUADS) {
    const f = fit(v);
    if (f && moved(v, f) <= T[tol] * side) {
      kind = name;
      v = f;
      break;
    }
  }
  // the side (or diagonal) nearest the page's axes: put square to them when within SQUARE_TO_PAGE
  const dirs = v.map((q, i) => sub(v[(i + 1) % v.length], q));
  if (DIAGONALS.has(kind)) dirs.push(sub(v[2], v[0]), sub(v[3], v[1]));
  let turn = Infinity;
  let ang = 0;
  for (const d of dirs) {
    const a = angOf(d);
    const q = Math.round(a / (Math.PI / 2)) * (Math.PI / 2);
    if (Math.abs(q - a) < Math.abs(turn)) {
      turn = q - a;
      ang = a;
    }
  }
  const pivot = centroid(v);
  if (Math.abs(turn) < SQUARE_TO_PAGE) {
    v = v.map((q) => add(pivot, rot(sub(q, pivot), turn)));
    ang = wrap(ang + turn) + 0;
    ang = Math.round(ang / (Math.PI / 2)) * (Math.PI / 2) + 0;
  }
  const r3 = (x) => Math.round(x * 1000) / 1000;
  const xy = [r3(v[0][0]), r3(v[0][1])];
  for (let i = 1; i < v.length; i++) xy.push(r3(v[i][0]), r3(v[i][1]), r3(v[i][0]), r3(v[i][1]));
  xy.push(xy[0], xy[1]);
  return { kind, xy, pivot, ang };
}

// ---------------------------------------------------------------- arrows

/** Turning between segments a→b and b→c (0 straight on, π doubling back). */
const turnOf = (a, b, c) => Math.abs(wrap(angOf(sub(c, b)) - angOf(sub(b, a))));
const unit = (d) => {
  const l = Math.hypot(d[0], d[1]);
  return [d[0] / l, d[1] / l];
};
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

/** The direction a stroke leaves through its end `pts[pts.length - 1]`, from a point `back` units before it. */
function endDir(pts, back) {
  const end = pts[pts.length - 1];
  for (let i = pts.length - 2; i >= 0; i--) if (dist(pts[i], end) >= back) return unit(sub(end, pts[i]));
  return unit(sub(end, pts[0]));
}

/** A clean head at `tip` pointing along `dir` (unit), its barbs `len` long: [barb, tip, tip, barb]. */
function headAt(tip, dir, len) {
  const back = [-dir[0] * len, -dir[1] * len];
  return [add(tip, rot(back, BARB_ANG)), tip, tip, add(tip, rot(back, -BARB_ANG))];
}

/**
 * The head drawn after a shaft's tip: `chain` from the tip on (barb tips, and returns to the tip between them), `dir`
 * the way the shaft points. Its barbs' mean length, or 0 when the chain is no head.
 */
function headOf(chain, dir, shaft, T) {
  const tip = chain[0];
  const ds = chain.slice(1).map((q) => dist(q, tip));
  const most = Math.max(...ds);
  if (most > T.HEAD_MAX * shaft || most < Math.max(T.HEAD_LEAST, T.HEAD_MIN * shaft)) return 0;
  const barbs = [];
  for (let i = 1; i < chain.length; i++) {
    const d = ds[i - 1];
    if (d <= 0.35 * most) continue; // back to the tip, for the other barb
    if (d < 0.5 * most) return 0;
    const out = sub(chain[i], tip);
    const back = Math.acos(Math.max(-1, Math.min(1, -dot(out, dir) / d)));
    if (back < T.BARB_LEAST * DEG || back > T.BARB_BACK * DEG) return 0;
    barbs.push({ side: Math.sign(cross(dir, out)), d, back });
  }
  if (barbs.length === 1 && barbs[0].back > T.BARB_ONE * DEG) return 0;
  if (!barbs.length || barbs.length > 2 || (barbs.length === 2 && barbs[0].side === barbs[1].side)) return 0;
  return barbs.reduce((s, b) => s + b.d, 0) / barbs.length;
}

/**
 * An arrow in one stroke: a shaft (straight, or curved and kept as drawn) with a head at one end or both, the head
 * drawn as barbs flicked back from the tip. The shaft is at least `least` long (a → in writing stays ink).
 */
function arrowShape(pts, least, T) {
  const [x0, y0, x1, y1] = box(pts);
  const at = simplifyAt(pts, Math.max(1.5, T.ARROW_EPS * Math.hypot(x1 - x0, y1 - y0)));
  const v = at.map((i) => pts[i]);
  if (v.length < 3) return null;
  let i = 0;
  for (let k = 1; k + 1 < v.length; k++) if (dist(v[k], v[k + 1]) > dist(v[i], v[i + 1])) i = k;
  let s = i;
  let e = i + 1;
  const bend = T.SHAFT_TURN * DEG;
  while (s > 0 && turnOf(v[s - 1], v[s], v[s + 1]) < bend) s--;
  while (e + 1 < v.length && turnOf(v[e - 1], v[e], v[e + 1]) < bend) e++;
  if (s === 0 && e === v.length - 1) return null;
  const A = v[s];
  const B = v[e];
  const shaft = pts.slice(at[s], at[e] + 1);
  const chord = dist(A, B);
  if (chord < least || dist(pts[0], pts[pts.length - 1]) < T.ARROW_OPEN * chord) return null; // a closed stroke is a figure
  const straight = maxOffLine(shaft, A, B) <= Math.max(T.LINE_SLACK, chord * T.LINE_DEV);
  const back = Math.min(40, 0.2 * chord);
  const dirB = straight ? unit(sub(B, A)) : endDir(shaft, back);
  const dirA = straight ? unit(sub(A, B)) : endDir([...shaft].reverse(), back);
  const la = s > 0 ? headOf(v.slice(0, s + 1).reverse(), dirA, chord, T) : 0;
  const lb = e < v.length - 1 ? headOf(v.slice(e), dirB, chord, T) : 0;
  if ((s > 0 && !la) || (e < v.length - 1 && !lb)) return null;
  const size = (l) => Math.min(BARB_MAX * chord, Math.max(BARB_MIN * chord, l));
  const xy = [];
  const push = (...qs) => qs.forEach((q) => xy.push(q[0], q[1]));
  if (la) {
    const [b1, , , b2] = headAt(A, dirA, size(la));
    push(b1, A, A, b2, b2, A, A);
  } else push(A);
  if (!straight) push(...shaft.slice(1, -1));
  if (lb) {
    const [b1, , , b2] = headAt(B, dirB, size(lb));
    push(B, B, b1, b1, B, B, b2);
  } else push(B);
  return { kind: 'arrow', xy, pivot: A };
}

/** A stroke that is a "V": its tip and two arm ends, or null. */
function chevron(pts, T) {
  const [x0, y0, x1, y1] = box(pts);
  const v = simplify(pts, Math.max(1.5, T.V_EPS * Math.hypot(x1 - x0, y1 - y0)));
  if (v.length !== 3) return null;
  const [a, tip, b] = v;
  const la = dist(a, tip);
  const lb = dist(b, tip);
  if (Math.min(la, lb) < T.V_EVEN * Math.max(la, lb)) return null;
  const open = Math.abs(wrap(angOf(sub(a, tip)) - angOf(sub(b, tip))));
  if (open < T.V_MIN_OPEN * DEG || open > T.V_MAX_OPEN * DEG) return null;
  return { a, tip, b, len: (la + lb) / 2, even: Math.min(la, lb) / Math.max(la, lb), open, axis: unit(add(unit(sub(tip, a)), unit(sub(tip, b)))) };
}

/**
 * A "V" held with its tip at the end of a line on the page (a stroke at least `least` long, straight near that end):
 * a clean head on that end, along the line.
 */
function headOnLine(v, near, least, T) {
  const reach = Math.max(T.ATTACH_LEAST, T.ATTACH * v.len);
  let best = null;
  for (const s of near ?? []) {
    if (s.k === 1 || s.p.length < 6) continue;
    const pts = [];
    for (let i = 0; i + 1 < s.p.length; i += 3) pts.push([s.p[i], s.p[i + 1]]);
    if (dist(pts[0], pts[pts.length - 1]) < least) continue;
    for (const end of [pts, [...pts].reverse()]) {
      const d = dist(end[end.length - 1], v.tip);
      if (d > reach || (best && d >= best.d)) continue;
      const dir = endDir(end, Math.min(40, 0.25 * pathLength(end)));
      // the V opens back along the line
      if (dot(dir, v.axis) < Math.cos(T.ATTACH_ANGLE * DEG)) continue;
      best = { d, tip: end[end.length - 1], dir, line: pathLength(end) };
    }
  }
  if (!best) return null;
  const len = Math.min(BARB_MAX * best.line, Math.max(BARB_MIN * best.line, v.len));
  const xy = headAt(best.tip, best.dir, len).flat();
  return { kind: 'arrowhead', xy, pivot: best.tip };
}

/** A "V" on its own, at least `least` across: made even about its own axis. */
function freeChevron(v, least, T) {
  if (Math.max(dist(v.a, v.b), v.len) < least || v.even < T.V_ALONE || v.open > T.V_OPEN * DEG) return null;
  const half = Math.abs(wrap(angOf(sub(v.a, v.tip)) - angOf(sub(v.b, v.tip)))) / 2;
  const back = [-v.axis[0] * v.len, -v.axis[1] * v.len];
  let a = add(v.tip, rot(back, half));
  let b = add(v.tip, rot(back, -half));
  if (dist(a, v.a) + dist(b, v.b) > dist(b, v.a) + dist(a, v.b)) [a, b] = [b, a];
  return { kind: 'chevron', xy: [...a, ...v.tip, ...v.tip, ...b], pivot: v.tip };
}

// ---------------------------------------------------------------- after the snap

export function follow(shape, from, to) {
  if (shape.kind === 'arrowhead' || shape.kind === 'chevron') return shape; // in place: on its line, or as drawn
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
