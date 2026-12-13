/**
 * The ink model: pages of strokes, the file format, geometry, drawing on a 2D canvas, and the plan for turning
 * pages into images. No DOM.
 *
 * Coordinates are page units: a page is WIDTH units wide whatever its size on screen, so ink keeps its place
 * when the view is resized or zoomed. y grows down; a page is `h` units tall and may grow. A page may also be made
 * wider, on either side: `x` (≤ 0) is its left edge and `w` its width, so it spans [x, x + w], which always holds
 * [0, WIDTH]; widening on the left lowers x, so nothing on the page moves (its picture stays at 0, 0).
 *
 * In memory (what every function here takes):
 *   page   { id, h, strokes, bg?, x?, w? }   x / w: left out while the page is [0, WIDTH]
 *   bg     { src, w, h }: a picture printed at the page's top left, under the ink, `w` × `h` units (the problem being
 *          worked on, rendered once by material.js so every device shows the same pixels); src a data: URL
 *   stroke { id, c, w, p, k? }
 *     c  color: a palette index (PALETTE) or a CSS color string ('#1f6c9f')
 *     w  pen size in units (a highlighter: its width)
 *     p  flat [x, y, pressure, x, y, pressure, …], x and y in units, pressure 0..1
 *     k  1 = highlighter: constant width, translucent, drawn under the ink
 *
 * File format (`ink` version 1), what parse() reads and stringify() writes, one stroke per line so it diffs well:
 *   {"ink":1,"width":1000,"pages":[
 *   {"id":"k3f9qa","h":720,"x":-480,"w":1960,"bg":{"src":"data:image/webp;base64,…","w":620,"h":540},"strokes":[
 *   {"id":"x81c0d","c":0,"w":2.6,"p":[1000,2000,50,1012,2003,55]},
 *   …]}]}
 *   p holds integers: x and y in tenths of a unit, pressure in hundredths. Readers ignore fields they don't know.
 *
 *   uid()                                  a short random id (pages and strokes)
 *   readBg(raw) → bg | null                a page's picture as read from a file or an operation (null: none or bad)
 *   readExtent(raw) → { x?, w? }           a page's extent across as read (clamped; the defaults left out)
 *   extentOf(page) → [left, right]         where a page spans across, in units; spanOf(pages): every page's, joined
 *   blankPage(h?, id?) → page
 *   parse(text | object | '' | null) → pages   tolerant: '' or nothing is one blank page; bad strokes are dropped
 *   stringify(pages) → text                toJSON(pages) → the same as an object
 *   widthAt(w, pressure)                   the line width at a point
 *   addPoint(stroke, x, y, pressure)       appends a point unless too close to the last one → added?
 *   strokeBox(stroke) → [x0, y0, x1, y1]   bounds including the line's half width (cached; reset stroke.box = null)
 *   hitStroke(stroke, x, y, r)             a circle of radius r at (x, y) touches the line
 *   unionBox(strokes), inkBounds(page) → [x0, y0, x1, y1] | null
 *   inLasso(strokes, poly) → strokes       at least half their points inside the polygon [[x, y], …]
 *   moved(stroke, { dx, dy, s, ox, oy }) → { p, w }   scaled by s about (ox, oy), then shifted (a copy)
 *   byLayer(strokes)                       highlighters first (they sit under the ink)
 *   traceStroke(g, stroke, { scale, x, y, color })    draws on a canvas 2D context, offset by (x, y) units
 *   cutBands(boxes, y0, y1, maxH), imagePlan(pages, opts)   cropping and cutting pages into images (see below)
 *   toSVG(pages, { colors, margin }) → string          the ink as one SVG per page with ink (cropped), joined
 */

export const WIDTH = 1000;
export const PAGE_H = 720;
export const GROW_H = 480;
export const MAX_H = 6000;
/** The widest a page gets, and what one widening adds (a multiple of the 40-unit ruling, so it lines up). */
export const MAX_W = 4000;
export const WIDEN = 480;
/** Pen sizes in units (fine, medium, bold); highlighter widths. */
export const SIZES = [1.6, 2.6, 4.2];
export const HL_SIZES = [10, 16, 26];
export const HL_ALPHA = 0.32;
/**
 * The palette. `css`: the custom property a view resolves the color from (so a theme can set it); `print`: the
 * color on white, for images. Index 0 is the text color.
 */
export const PALETTE = [
  { name: 'Ink', css: '--ink-c0', print: '#1b1d1f' },
  { name: 'Blue', css: '--ink-c1', print: '#1f5f9a' },
  { name: 'Red', css: '--ink-c2', print: '#b33a36' },
  { name: 'Green', css: '--ink-c3', print: '#2f6f35' },
  { name: 'Yellow', css: '--ink-c4', print: '#d9a400' },
];

const MIN_STEP = 0.6;
const round1 = (v) => Math.round(v * 10) / 10;
const round2 = (v) => Math.round(v * 100) / 100;

export const uid = () => Math.random().toString(36).slice(2, 8).padEnd(6, '0');
/** A blank page. The first page of a new document is always 'p1', so two devices starting one at once agree. */
export const blankPage = (h = PAGE_H, id = uid()) => ({ id, h, strokes: [] });

// ---------------------------------------------------------------- the file format

/** A page's picture: a data: URL of an image (or an http(s) URL), its size in units within the page's width. */
export function readBg(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.src !== 'string') return null;
  if (!/^data:image\/(png|webp|jpeg|svg\+xml)[;,]/.test(raw.src) && !/^https?:\/\//.test(raw.src)) return null;
  const w = Number(raw.w);
  const h = Number(raw.h);
  if (!(w > 0 && h > 0)) return null;
  return { src: raw.src, w: Math.min(WIDTH, w), h: Math.min(MAX_H, h) };
}

/** A page's extent across ({ x, w }, from a file or an operation): x ≤ 0, x + w ≥ WIDTH, w ≤ MAX_W; defaults left out. */
export function readExtent(raw) {
  const x = Math.max(WIDTH - MAX_W, Math.min(0, Math.round(Number(raw?.x) || 0)));
  const w = Math.max(WIDTH - x, Math.min(MAX_W, Math.round(Number(raw?.w) || WIDTH)));
  return { ...(x ? { x } : {}), ...(w !== WIDTH ? { w } : {}) };
}

export const extentOf = (pg) => [pg.x ?? 0, (pg.x ?? 0) + (pg.w ?? WIDTH)];

export function spanOf(pages) {
  let left = 0;
  let right = WIDTH;
  for (const pg of pages) {
    const [l, r] = extentOf(pg);
    left = Math.min(left, l);
    right = Math.max(right, r);
  }
  return [left, right];
}

const isColor = (c) => (Number.isInteger(c) && c >= 0 && c < PALETTE.length) || (typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c));

/** Pages read from a document (text or parsed), dropping anything malformed. Nothing at all: one blank page. */
export function parse(input) {
  let data = input;
  if (typeof input === 'string') {
    if (!input.trim()) return [blankPage(PAGE_H, 'p1')];
    try {
      data = JSON.parse(input);
    } catch {
      return [blankPage(PAGE_H, 'p1')];
    }
  }
  const raw = Array.isArray(data?.pages) ? data.pages : [];
  const pages = raw
    .filter((pg) => pg && Array.isArray(pg.strokes))
    .map((pg) => {
      const bg = readBg(pg.bg);
      return {
        id: typeof pg.id === 'string' && pg.id ? pg.id : uid(),
        h: Math.min(MAX_H, Math.max(120, Number(pg.h) || PAGE_H)),
        ...readExtent(pg),
        strokes: pg.strokes.filter((s) => s && Array.isArray(s.p) && s.p.length >= 3 && s.p.length % 3 === 0).map(readStroke),
        ...(bg ? { bg } : {}),
      };
    });
  return pages.length ? pages : [blankPage(PAGE_H, 'p1')];
}

/** One stroke from the file (integers) into memory (units). */
export function readStroke(s) {
  const p = new Array(s.p.length);
  for (let i = 0; i < s.p.length; i += 3) {
    p[i] = (Number(s.p[i]) || 0) / 10;
    p[i + 1] = (Number(s.p[i + 1]) || 0) / 10;
    p[i + 2] = (Number(s.p[i + 2]) || 0) / 100;
  }
  return { id: typeof s.id === 'string' && s.id ? s.id : uid(), c: isColor(s.c) ? s.c : 0, w: Number(s.w) > 0 ? Number(s.w) : SIZES[1], p, ...(s.k === 1 ? { k: 1 } : {}) };
}

/** One stroke from memory into the file's form. */
export function writeStroke(s) {
  const p = new Array(s.p.length);
  for (let i = 0; i < s.p.length; i += 3) {
    p[i] = Math.round(s.p[i] * 10);
    p[i + 1] = Math.round(s.p[i + 1] * 10);
    p[i + 2] = Math.round(s.p[i + 2] * 100);
  }
  return { id: s.id, c: s.c, w: s.w, p, ...(s.k === 1 ? { k: 1 } : {}) };
}

export const toJSON = (pages) => ({ ink: 1, width: WIDTH, pages: pages.map((pg) => ({ id: pg.id, h: pg.h, ...readExtent(pg), ...(pg.bg ? { bg: pg.bg } : {}), strokes: pg.strokes.map(writeStroke) })) });

export function stringify(pages) {
  const body = pages.map((pg) => {
    const ext = readExtent(pg);
    const across = `${ext.x !== undefined ? `"x":${ext.x},` : ''}${ext.w !== undefined ? `"w":${ext.w},` : ''}`;
    const head = `{"id":${JSON.stringify(pg.id)},"h":${pg.h},${across}${pg.bg ? `"bg":${JSON.stringify(pg.bg)},` : ''}"strokes":[`;
    return pg.strokes.length ? `${head}\n${pg.strokes.map((s) => JSON.stringify(writeStroke(s))).join(',\n')}]}` : `${head}]}`;
  });
  return `{"ink":1,"width":${WIDTH},"pages":[\n${body.join(',\n')}]}`;
}

// ---------------------------------------------------------------- geometry

export const widthAt = (w, pressure) => w * (0.4 + 0.9 * Math.min(1, Math.max(0, pressure)));
/** Half the widest the line gets. */
const halfWidth = (stroke) => (stroke.k === 1 ? stroke.w : widthAt(stroke.w, 1)) / 2;

export function addPoint(stroke, x, y, pressure) {
  const p = stroke.p;
  const n = p.length;
  if (n >= 3) {
    const dx = x - p[n - 3];
    const dy = y - p[n - 2];
    if (dx * dx + dy * dy < MIN_STEP * MIN_STEP) {
      // the pen pressing harder in place still counts
      if (pressure > p[n - 1]) p[n - 1] = round2(pressure);
      return false;
    }
  }
  p.push(round1(x), round1(y), round2(pressure));
  stroke.box = null;
  return true;
}

export function strokeBox(stroke) {
  if (stroke.box) return stroke.box;
  const p = stroke.p;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < p.length; i += 3) {
    if (p[i] < x0) x0 = p[i];
    if (p[i] > x1) x1 = p[i];
    if (p[i + 1] < y0) y0 = p[i + 1];
    if (p[i + 1] > y1) y1 = p[i + 1];
  }
  const r = halfWidth(stroke);
  const box = [x0 - r, y0 - r, x1 + r, y1 + r];
  // cached out of sight: stringify and copies never carry it
  Object.defineProperty(stroke, 'box', { value: box, writable: true, enumerable: false, configurable: true });
  return box;
}

/** Squared distance from (x, y) to the segment a-b. */
function segDist2(x, y, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  let t = len ? ((x - ax) * dx + (y - ay) * dy) / len : 0;
  t = Math.max(0, Math.min(1, t));
  const ex = ax + t * dx - x;
  const ey = ay + t * dy - y;
  return ex * ex + ey * ey;
}

export function hitStroke(stroke, x, y, r) {
  const [x0, y0, x1, y1] = strokeBox(stroke);
  if (x < x0 - r || x > x1 + r || y < y0 - r || y > y1 + r) return false;
  const p = stroke.p;
  const reach = r + halfWidth(stroke);
  const reach2 = reach * reach;
  if (p.length === 3) return (p[0] - x) ** 2 + (p[1] - y) ** 2 <= reach2;
  for (let i = 3; i < p.length; i += 3) {
    if (segDist2(x, y, p[i - 3], p[i - 2], p[i], p[i + 1]) <= reach2) return true;
  }
  return false;
}

export function unionBox(strokes) {
  if (!strokes.length) return null;
  const out = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of strokes) {
    const b = strokeBox(s);
    out[0] = Math.min(out[0], b[0]);
    out[1] = Math.min(out[1], b[1]);
    out[2] = Math.max(out[2], b[2]);
    out[3] = Math.max(out[3], b[3]);
  }
  return out;
}

export const inkBounds = (page) => unionBox(page?.strokes ?? []);

/** Even-odd point-in-polygon. */
function inside(x, y, poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

export function inLasso(strokes, poly) {
  if (poly.length < 3) return [];
  return strokes.filter((s) => {
    const p = s.p;
    let n = 0;
    for (let i = 0; i < p.length; i += 3) if (inside(p[i], p[i + 1], poly)) n++;
    return n * 2 >= p.length / 3;
  });
}

export function moved(stroke, { dx = 0, dy = 0, s = 1, ox = 0, oy = 0 } = {}) {
  const p = stroke.p.slice();
  for (let i = 0; i < p.length; i += 3) {
    p[i] = round1(ox + (p[i] - ox) * s + dx);
    p[i + 1] = round1(oy + (p[i + 1] - oy) * s + dy);
  }
  return { p, w: round2(stroke.w * s) };
}

export const byLayer = (strokes) => [...strokes.filter((s) => s.k === 1), ...strokes.filter((s) => s.k !== 1)];

// ---------------------------------------------------------------- drawing

/**
 * Draws the stroke as quadratic curves through the midpoints of its points, each piece as wide as the pressure at
 * its control point; pieces of about the same width share one path (round caps hide the joins). A highlighter
 * stroke is one translucent path of constant width (so its overlaps don't darken).
 */
export function traceStroke(g, stroke, { scale = 1, x = 0, y = 0, color = '#000' } = {}) {
  const p = stroke.p;
  const n = p.length / 3;
  if (!n) return;
  const X = (i) => (p[i * 3] - x) * scale;
  const Y = (i) => (p[i * 3 + 1] - y) * scale;
  const W = (i) => Math.max(0.6, widthAt(stroke.w, p[i * 3 + 2]) * scale);
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (stroke.k === 1) {
    g.save();
    g.globalAlpha = HL_ALPHA;
    g.lineWidth = Math.max(1, stroke.w * scale);
    g.beginPath();
    g.moveTo(X(0), Y(0));
    if (n === 1) g.lineTo(X(0) + 0.01, Y(0));
    for (let i = 1; i < n; i++) {
      if (i === n - 1) g.lineTo(X(i), Y(i));
      else g.quadraticCurveTo(X(i), Y(i), (X(i) + X(i + 1)) / 2, (Y(i) + Y(i + 1)) / 2);
    }
    g.stroke();
    g.restore();
    return;
  }
  if (n === 1) {
    g.beginPath();
    g.arc(X(0), Y(0), W(0) / 2, 0, Math.PI * 2);
    g.fill();
    return;
  }
  if (n === 2) {
    g.lineWidth = (W(0) + W(1)) / 2;
    g.beginPath();
    g.moveTo(X(0), Y(0));
    g.lineTo(X(1), Y(1));
    g.stroke();
    return;
  }
  let sx = X(0);
  let sy = Y(0);
  let width = -1;
  let open = false;
  const flush = () => {
    if (open) g.stroke();
    open = false;
  };
  for (let i = 1; i < n; i++) {
    const last = i === n - 1;
    const ex = last ? X(i) : (X(i) + X(i + 1)) / 2;
    const ey = last ? Y(i) : (Y(i) + Y(i + 1)) / 2;
    const w = Math.round(W(i) * 4) / 4;
    if (w !== width) {
      flush();
      width = w;
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(sx, sy);
      open = true;
    }
    if (last) g.lineTo(ex, ey);
    else g.quadraticCurveTo(X(i), Y(i), ex, ey);
    sx = ex;
    sy = ey;
  }
  flush();
}

/** The print color of a stroke (images on white). */
export const printColor = (c) => (typeof c === 'string' ? c : PALETTE[c]?.print ?? PALETTE[0].print);

// ---------------------------------------------------------------- images

/**
 * Cuts [y0, y1] into bands of at most maxH, each cut where no box crosses it when there is such a place in the
 * lower half of the band (between lines of writing), else straight through at maxH.
 */
export function cutBands(boxes, y0, y1, maxH) {
  const bands = [];
  let top = y0;
  while (y1 - top > maxH) {
    const limit = top + maxH;
    const floor = top + maxH / 2;
    const cands = boxes.map((b) => b[3] + 1).filter((c) => c > floor && c <= limit).sort((a, b) => b - a);
    const free = (c) => !boxes.some((b) => b[1] < c && b[3] > c);
    const cut = cands.find(free) ?? limit;
    bands.push([top, cut]);
    top = cut;
  }
  // after a cut, a last band with nothing in it (only the margin under the last line) isn't worth an image
  if (!bands.length || boxes.some((b) => b[3] > top && b[1] < y1)) bands.push([top, y1]);
  return bands;
}

/**
 * imagePlan(pages, { maxEdge, maxImages, scale, minScale, margin, extra }) → { scale, tiles: [{ page, x, y, w, h }], dropped }
 * Crops each page with ink to its ink (plus a margin) and cuts tall ones into tiles of at most maxEdge px a side,
 * preferably between lines of writing; lowers the scale (not below minScale) until the tiles fit in maxImages, then
 * drops the last ones (`dropped`: how many). Defaults suit a vision model (1568 px, 6 images). `extra`:
 * [{ page: index, box: [x0, y0, x1, y1] }], more to show as if it were ink (a pad's material), never cut through.
 */
export function imagePlan(pages, { maxEdge = 1568, maxImages = 6, scale = 1.4, minScale = 0.75, margin = 28, extra = [] } = {}) {
  const inked = [];
  pages.forEach((page, index) => {
    const more = extra.filter((x) => x.page === index).map((x) => x.box);
    const all = [inkBounds(page), ...more].filter(Boolean);
    if (!all.length) return;
    const b = all.reduce((u, x) => [Math.min(u[0], x[0]), Math.min(u[1], x[1]), Math.max(u[2], x[2]), Math.max(u[3], x[3])]);
    const [left, right] = extentOf(page);
    inked.push({
      index,
      x0: Math.max(left, b[0] - margin),
      x1: Math.min(right, b[2] + margin),
      y0: Math.max(0, b[1] - margin),
      y1: Math.min(page.h ?? Infinity, b[3] + margin),
      boxes: [...page.strokes.map(strokeBox), ...more],
    });
  });
  if (!inked.length || maxImages < 1) return { scale, tiles: [], dropped: 0 };
  const plan = (s) => {
    const maxH = maxEdge / s;
    const tiles = [];
    for (const pg of inked) {
      for (const [top, bottom] of cutBands(pg.boxes, pg.y0, pg.y1, maxH)) tiles.push({ page: pg.index, x: pg.x0, y: top, w: pg.x1 - pg.x0, h: bottom - top });
    }
    return tiles;
  };
  let s = Math.min(scale, maxEdge / Math.max(...inked.map((pg) => pg.x1 - pg.x0)));
  // a page a little taller than one image (up to a fifth) is drawn a little smaller, not cut into a strip
  for (const pg of inked) {
    const h = pg.y1 - pg.y0;
    if (h * s > maxEdge && h * s <= maxEdge * 1.2) s = Math.max(minScale, maxEdge / h);
  }
  let tiles = plan(s);
  while (tiles.length > maxImages && s > minScale) {
    s = Math.max(minScale, s * 0.85);
    tiles = plan(s);
  }
  return { scale: s, tiles: tiles.slice(0, maxImages), dropped: Math.max(0, tiles.length - maxImages) };
}

/** An SVG path for a stroke (midpoint curves; the width is the stroke's average). */
function svgPath(stroke, ox, oy) {
  const p = stroke.p;
  const n = p.length / 3;
  const f = (v) => Math.round(v * 10) / 10;
  const X = (i) => f(p[i * 3] - ox);
  const Y = (i) => f(p[i * 3 + 1] - oy);
  if (n === 1) return `M${X(0)} ${Y(0)}l0.01 0`;
  let d = `M${X(0)} ${Y(0)}`;
  for (let i = 1; i < n; i++) {
    if (i === n - 1) d += `L${X(i)} ${Y(i)}`;
    else d += `Q${X(i)} ${Y(i)} ${f((p[i * 3] + p[i * 3 + 3]) / 2 - ox)} ${f((p[i * 3 + 1] + p[i * 3 + 4]) / 2 - oy)}`;
  }
  return d;
}

/**
 * The pages with ink as SVG (one <svg> per page, cropped to the ink plus `margin`, in page units), joined by
 * newlines. `colors(c)` → a CSS color for a stroke's color (default: the print colors, for a white background).
 */
export function toSVG(pages, { colors = printColor, margin = 16 } = {}) {
  const out = [];
  for (const page of pages) {
    const b = inkBounds(page);
    if (!b) continue;
    const [left, right] = extentOf(page);
    const x0 = Math.max(left, b[0] - margin);
    const y0 = Math.max(0, b[1] - margin);
    const w = Math.ceil(Math.min(right, b[2] + margin) - x0);
    const h = Math.ceil(b[3] + margin - y0);
    const paths = byLayer(page.strokes).map((s) => {
      let avg = 0;
      for (let i = 2; i < s.p.length; i += 3) avg += s.p[i];
      const width = s.k === 1 ? s.w : widthAt(s.w, avg / (s.p.length / 3));
      return `<path d="${svgPath(s, x0, y0)}" stroke="${colors(s.c)}" stroke-width="${Math.round(width * 100) / 100}"${s.k === 1 ? ` stroke-opacity="${HL_ALPHA}"` : ''}/>`;
    });
    out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" fill="none" stroke-linecap="round" stroke-linejoin="round">${paths.join('')}</svg>`);
  }
  return out.join('\n');
}
