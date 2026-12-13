/**
 * Changes to a document as operations: what a client sends after an edit, what a server stores and relays to the
 * other clients. Strokes and pages are addressed by id, so operations from two devices commute (except two edits of
 * the same stroke, where the later one wins).
 *
 *   { t: 'pages', pages: [{ id, h, x?, w? }] }   the page list in order, with each page's height and extent across
 *                                            (model.js readExtent; left out: [0, WIDTH]): a new id is a blank page, a missing one goes
 *   { t: 'add', page, strokes: [stroke] }    appended to the page (a stroke whose id is there already is replaced)
 *   { t: 'set', strokes: [stroke] }          replaced in place, by id (one not there is dropped)
 *   { t: 'del', ids: [id] }                  removed wherever they are
 *   { t: 'bg', page, bg }                    the page's picture (model.js bg; null removes it)
 *   strokes in the file's form (model.js writeStroke: integer points)
 *
 *   snapshot(pages) → snap        what diff compares against: page ids, heights, extents and pictures, and each stroke's identity
 *                                 (its point array, color and width: an edit replaces the array)
 *   diff(snap, pages) → ops       what changed since the snapshot, in an order apply() can follow
 *   apply(pages, ops, { read }) → pages   the pages with the operations done (the array and page objects are
 *                                 changed in place where they exist; new pages are added). `read` turns a file
 *                                 stroke into the caller's form: model.js readStroke (default) for a view, identity
 *                                 for a server keeping the file form.
 */
import { readStroke, writeStroke, readBg, readExtent } from './model.js';

const pageEntry = (pg) => ({ id: pg.id, h: pg.h, ...readExtent(pg) });
const bgKey = (bg) => (bg ? `${bg.w}|${bg.h}|${bg.src}` : '');

export function snapshot(pages) {
  const strokes = new Map();
  for (const pg of pages) for (const s of pg.strokes) strokes.set(s.id, { page: pg.id, p: s.p, c: s.c, w: s.w });
  return { pages: pages.map(pageEntry), strokes, bgs: new Map(pages.map((pg) => [pg.id, bgKey(pg.bg)])) };
}

export function diff(snap, pages) {
  const ops = [];
  const now = pages.map(pageEntry);
  const same = snap.pages.length === now.length && snap.pages.every((pg, i) => pg.id === now[i].id && pg.h === now[i].h && pg.x === now[i].x && pg.w === now[i].w);
  if (!same) ops.push({ t: 'pages', pages: now });
  for (const pg of pages) {
    const key = bgKey(pg.bg);
    if (key !== (snap.bgs?.get(pg.id) ?? '')) ops.push({ t: 'bg', page: pg.id, bg: pg.bg ?? null });
  }
  const seen = new Set();
  const set = [];
  const adds = new Map();
  for (const pg of pages) {
    for (const s of pg.strokes) {
      seen.add(s.id);
      const was = snap.strokes.get(s.id);
      if (!was || was.page !== pg.id) {
        if (!adds.has(pg.id)) adds.set(pg.id, []);
        adds.get(pg.id).push(writeStroke(s));
      } else if (was.p !== s.p || was.c !== s.c || was.w !== s.w) set.push(writeStroke(s));
    }
  }
  const gone = [...snap.strokes.keys()].filter((id) => !seen.has(id));
  if (gone.length) ops.push({ t: 'del', ids: gone });
  if (set.length) ops.push({ t: 'set', strokes: set });
  for (const [page, strokes] of adds) ops.push({ t: 'add', page, strokes });
  return ops;
}

export function apply(pages, ops, { read = readStroke } = {}) {
  for (const op of ops) {
    if (op.t === 'pages' && Array.isArray(op.pages)) {
      const byId = new Map(pages.map((pg) => [pg.id, pg]));
      const next = op.pages.filter((x) => x && typeof x.id === 'string').map((x) => {
        const pg = byId.get(x.id) ?? { id: x.id, h: x.h, strokes: [] };
        pg.h = Number(x.h) || pg.h;
        delete pg.x;
        delete pg.w;
        Object.assign(pg, readExtent(x));
        return pg;
      });
      pages.splice(0, pages.length, ...next);
    } else if (op.t === 'bg') {
      const pg = pages.find((x) => x.id === op.page);
      if (!pg) continue;
      const bg = readBg(op.bg);
      if (bg) pg.bg = bg;
      else delete pg.bg;
    } else if (op.t === 'del' && Array.isArray(op.ids)) {
      const ids = new Set(op.ids);
      for (const pg of pages) pg.strokes = pg.strokes.filter((s) => !ids.has(s.id));
    } else if (op.t === 'set' && Array.isArray(op.strokes)) {
      for (const raw of op.strokes) {
        for (const pg of pages) {
          const i = pg.strokes.findIndex((s) => s.id === raw.id);
          if (i >= 0) pg.strokes[i] = read(raw);
        }
      }
    } else if (op.t === 'add' && Array.isArray(op.strokes)) {
      const pg = pages.find((x) => x.id === op.page);
      if (!pg) continue;
      for (const raw of op.strokes) {
        if (!raw || !Array.isArray(raw.p)) continue;
        const i = pg.strokes.findIndex((s) => s.id === raw.id);
        if (i >= 0) pg.strokes[i] = read(raw);
        else pg.strokes.push(read(raw));
      }
    }
  }
  return pages;
}
