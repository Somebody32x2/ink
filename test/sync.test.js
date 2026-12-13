/** Operations (ops.js) and live sync between devices (sync.js) against an in-memory server. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, toJSON, writeStroke } from '../src/model.js';
import { snapshot, diff, apply } from '../src/ops.js';
import { liveLink } from '../src/sync.js';

const stroke = (id, x = 10, c = 0) => ({ id, c, w: 2.6, p: [x, 10, 0.5, x + 50, 20, 0.5] });
const ids = (pages) => pages.map((pg) => `${pg.id}:${pg.strokes.map((s) => s.id).join(',')}`).join(' ');
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

test('diff finds added, edited, removed strokes and page changes; apply replays them', () => {
  const pages = parse('');
  pages[0].strokes.push(stroke('a'), stroke('b'));
  const snap = snapshot(pages);
  const copy = parse(toJSON(pages));
  pages[0].strokes = pages[0].strokes.filter((s) => s.id !== 'a');
  pages[0].strokes[0] = { ...pages[0].strokes[0], p: [1, 1, 0.5], c: 2 };
  pages.push({ id: 'p2', h: 720, strokes: [stroke('c')] });
  const ops = diff(snap, pages);
  assert.deepEqual(ops.map((o) => o.t), ['pages', 'del', 'set', 'add']);
  apply(copy, ops);
  assert.equal(ids(copy), ids(pages));
  assert.deepEqual(copy[0].strokes[0].p, [1, 1, 0.5]);
  assert.deepEqual(diff(snapshot(pages), pages), []);
});

test('operations from two devices commute: both strokes survive in either order', () => {
  const one = [{ t: 'add', page: 'p1', strokes: [writeStroke(stroke('x'))] }];
  const two = [{ t: 'add', page: 'p1', strokes: [writeStroke(stroke('y'))] }];
  const a = apply(apply(parse(''), one), two);
  const b = apply(apply(parse(''), two), one);
  assert.deepEqual(new Set(a[0].strokes.map((s) => s.id)), new Set(b[0].strokes.map((s) => s.id)));
  assert.equal(a[0].strokes.length, 2);
});

/** The server side of the protocol, in memory; `down` makes every request fail. */
function server() {
  const s = { doc: null, version: 0, log: [], waiters: new Set(), down: false };
  const respond = (status, body) => ({ status, ok: status < 300, json: async () => body });
  s.fetch = async (url, { method = 'GET', body, signal } = {}) => {
    if (s.down) throw new Error('offline');
    const u = new URL(url, 'http://x/');
    if (method === 'POST') {
      const { client, ops } = JSON.parse(body);
      const pages = s.doc ? s.doc.pages : parse('').map((pg) => ({ id: pg.id, h: pg.h, strokes: [] }));
      apply(pages, ops, { read: (r) => r });
      s.doc = { ink: 1, pages };
      s.version++;
      s.log.push({ version: s.version, client, ops });
      for (const w of s.waiters) w();
      return respond(200, { version: s.version });
    }
    if (!u.searchParams.has('since')) return respond(200, { version: s.version, doc: s.doc });
    const since = Number(u.searchParams.get('since'));
    const client = u.searchParams.get('client');
    for (;;) {
      const ops = s.log.filter((e) => e.version > since && e.client !== client).flatMap((e) => e.ops);
      if (ops.length || s.version > since) return respond(200, { version: s.version, ops });
      await new Promise((resolve, reject) => {
        const w = () => {
          s.waiters.delete(w);
          resolve();
        };
        s.waiters.add(w);
        signal?.addEventListener('abort', () => {
          s.waiters.delete(w);
          reject(new Error('aborted'));
        });
      });
    }
  };
  return s;
}

/** Just enough of a pad for the link: pages, change and draft events, setPages, applyRemote. */
function fakePad(pages = parse('')) {
  const listeners = new Set();
  const drafts = new Set();
  const pad = {
    pages,
    onChange: (fn) => (listeners.add(fn), () => listeners.delete(fn)),
    onDraft: (fn) => (drafts.add(fn), () => drafts.delete(fn)),
    /** what the real pad's onDraft sends while a stroke is drawn: { page, stroke } or { cancel: id } */
    draft(d) {
      for (const fn of drafts) fn(d);
    },
    setPages(next) {
      pad.pages = next;
      for (const fn of listeners) fn({ remote: true });
    },
    applyRemote(ops) {
      apply(pad.pages, ops);
      for (const fn of listeners) fn({ remote: true });
    },
    draw(s, page = 0) {
      pad.pages[page].strokes.push(s);
      for (const fn of listeners) fn({ remote: false });
    },
    /** a local edit already made to the pages */
    applyLocal() {
      for (const fn of listeners) fn({ remote: false });
    },
  };
  return pad;
}

test('a stroke drawn on one device shows up on the other, and the server keeps both', async () => {
  const srv = server();
  const tablet = fakePad();
  const laptop = fakePad();
  const a = liveLink(tablet, { url: 'http://x/doc', fetch: srv.fetch });
  const b = liveLink(laptop, { url: 'http://x/doc', fetch: srv.fetch });
  await Promise.all([a.ready, b.ready]);
  tablet.draw(stroke('t1'));
  await tick(150);
  assert.equal(ids(laptop.pages), 'p1:t1');
  laptop.draw(stroke('l1', 200));
  await tick(150);
  assert.equal(ids(tablet.pages), 'p1:t1,l1');
  assert.deepEqual(srv.doc.pages[0].strokes.map((s) => s.id), ['t1', 'l1']);
  a.close();
  b.close();
});

/** The server's fetch with slow POSTs, counting how many are in flight at once and logging their operations. */
function slowPosts(srv, ms = 30) {
  const log = { posts: [], inFlight: 0, most: 0 };
  log.fetch = async (url, init = {}) => {
    if (init.method !== 'POST') return srv.fetch(url, init);
    log.posts.push(JSON.parse(init.body).ops);
    log.most = Math.max(log.most, ++log.inFlight);
    try {
      await tick(ms);
      return await srv.fetch(url, init);
    } finally {
      log.inFlight--;
    }
  };
  return log;
}

const grown = (id, n) => ({ id, c: 0, w: 2.6, p: Array.from({ length: n }, (_, i) => [10 + i * 5, 10, 0.5]).flat() });

test('a stroke being drawn shows on the other device as it grows, and the finished stroke replaces it', async () => {
  const srv = server();
  const net = slowPosts(srv);
  const tablet = fakePad();
  const laptop = fakePad();
  const a = liveLink(tablet, { url: 'http://x/doc', fetch: net.fetch });
  const b = liveLink(laptop, { url: 'http://x/doc', fetch: srv.fetch });
  await Promise.all([a.ready, b.ready]);
  // four drafts while the first is on its way: one POST at a time, and only the newest waiting one goes next
  for (let n = 2; n <= 5; n++) tablet.draft({ page: 'p1', stroke: grown('s1', n) });
  await tick(120);
  assert.equal(net.most, 1);
  assert.deepEqual(net.posts.map((ops) => ops.map((o) => `${o.t}:${o.strokes[0].p.length / 3}`)), [['add:2'], ['add:5']]);
  assert.equal(laptop.pages[0].strokes.length, 1);
  assert.equal(laptop.pages[0].strokes[0].p.length / 3, 5);
  // the stroke is done: the normal edit still sends it whole, and it replaces the draft everywhere
  tablet.draft({ page: 'p1', stroke: grown('s1', 7) });
  tablet.draw(grown('s1', 9));
  await tick(200);
  assert.equal(net.most, 1);
  assert.deepEqual(net.posts.at(-1), [{ t: 'add', page: 'p1', strokes: [writeStroke(grown('s1', 9))] }]);
  assert.deepEqual(srv.doc.pages[0].strokes.map((s) => [s.id, s.p.length / 3]), [['s1', 9]]);
  assert.deepEqual(laptop.pages[0].strokes.map((s) => [s.id, s.p.length / 3]), [['s1', 9]]);
  a.close();
  b.close();
});

test('an abandoned stroke is deleted only when a draft of it went out', async () => {
  const srv = server();
  const net = slowPosts(srv, 5);
  const tablet = fakePad();
  const laptop = fakePad();
  const a = liveLink(tablet, { url: 'http://x/doc', fetch: net.fetch });
  const b = liveLink(laptop, { url: 'http://x/doc', fetch: srv.fetch });
  await Promise.all([a.ready, b.ready]);
  tablet.draft({ cancel: 'never-sent' });
  await tick(50);
  assert.equal(net.posts.length, 0);
  tablet.draft({ page: 'p1', stroke: grown('palm', 3) });
  await tick(50);
  assert.equal(ids(laptop.pages), 'p1:palm');
  tablet.draft({ cancel: 'palm' });
  await tick(80);
  assert.deepEqual(net.posts.map((ops) => ops[0].t), ['add', 'del']);
  assert.deepEqual(srv.doc.pages[0].strokes, []);
  assert.equal(ids(laptop.pages), 'p1:');
  a.close();
  b.close();
});

test('ink drawn offline is kept in the cache and sent once the server answers', async () => {
  const srv = server();
  srv.down = true;
  let record = null;
  const cache = { load: () => record, save: (r) => (record = r) };
  const pad = fakePad();
  const link = liveLink(pad, { url: 'http://x/doc', fetch: srv.fetch, cache });
  await tick(20);
  pad.draw(stroke('off'));
  await tick(100);
  assert.equal(srv.doc, null);
  link.close();
  // later, online: a new page load starts from the cache and sends what was drawn
  srv.down = false;
  const again = fakePad();
  const link2 = liveLink(again, { url: 'http://x/doc', fetch: srv.fetch, cache });
  await link2.ready;
  await tick(150);
  assert.deepEqual(srv.doc.pages[0].strokes.map((s) => s.id), ['off']);
  assert.equal(ids(again.pages), 'p1:off');
  link2.close();
});

/** Two devices on one document: the tablet's link POSTs slowly (`ms`), the laptop's answers at once. */
async function pair(ms = 30) {
  const srv = server();
  const net = slowPosts(srv, ms);
  const tablet = fakePad();
  const laptop = fakePad();
  const a = liveLink(tablet, { url: 'http://x/doc', fetch: net.fetch });
  const b = liveLink(laptop, { url: 'http://x/doc', fetch: srv.fetch });
  await Promise.all([a.ready, b.ready]);
  return { srv, net, tablet, laptop, close: () => (a.close(), b.close()) };
}
/** What the real pad does when its eraser takes a stroke: the stroke leaves the page, and onChange tells. */
function erase(pad, id) {
  for (const pg of pad.pages) pg.strokes = pg.strokes.filter((s) => s.id !== id);
  pad.applyLocal();
}
const strokesOn = (pad) => pad.pages.flatMap((pg) => pg.strokes.map((s) => s.id)).join(',');
const serverStrokes = (srv) => (srv.doc?.pages ?? []).flatMap((pg) => pg.strokes.map((s) => s.id)).join(',');

test('a stroke lifted and erased at once (before its add went out) leaves no draft on the other device', async () => {
  const { srv, net, tablet, laptop, close } = await pair(5);
  tablet.draft({ page: 'p1', stroke: grown('s1', 4) });
  await tick(40);
  assert.equal(strokesOn(laptop), 's1'); // the draft shows there
  tablet.draw(grown('s1', 6));
  erase(tablet, 's1'); // within the link's flush delay: the diff alone sees nothing
  await tick(150);
  assert.deepEqual(net.posts.map((ops) => ops.map((o) => o.t).join('+')), ['add', 'del']);
  assert.equal(serverStrokes(srv), '');
  assert.equal(strokesOn(laptop), '');
  close();
});

test('a stroke erased while its draft is still on the way is deleted after the draft lands', async () => {
  const { srv, net, tablet, laptop, close } = await pair(60);
  tablet.draft({ page: 'p1', stroke: grown('s1', 4) });
  await tick(10); // the draft's POST is in flight
  tablet.draw(grown('s1', 6));
  erase(tablet, 's1');
  await tick(250);
  assert.equal(net.most, 1);
  assert.deepEqual(net.posts.map((ops) => ops.map((o) => o.t).join('+')), ['add', 'del']);
  assert.equal(serverStrokes(srv), '');
  assert.equal(strokesOn(laptop), '');
  close();
});

test('a stroke erased just before the next one starts drafting: only the erased one is deleted', async () => {
  const { srv, tablet, laptop, close } = await pair(5);
  tablet.draft({ page: 'p1', stroke: grown('s1', 4) });
  await tick(30);
  tablet.draw(grown('s1', 5));
  erase(tablet, 's1');
  tablet.draft({ page: 'p1', stroke: grown('s2', 3) }); // the next stroke has started before the link flushes
  await tick(150);
  assert.equal(serverStrokes(srv), 's2'); // s2's draft is still there: it is being drawn
  assert.equal(strokesOn(laptop), 's2');
  tablet.draft({ page: 'p1', stroke: grown('s2', 6) });
  await tick(30);
  tablet.draw(grown('s2', 8));
  await tick(150);
  assert.deepEqual(srv.doc.pages[0].strokes.map((s) => [s.id, s.p.length / 3]), [['s2', 8]]);
  assert.deepEqual(laptop.pages[0].strokes.map((s) => [s.id, s.p.length / 3]), [['s2', 8]]);
  close();
});

test('a stroke erased before its add is acknowledged: the delete follows the add, never overtakes it', async () => {
  const { srv, net, tablet, laptop, close } = await pair(50);
  tablet.draw(grown('s1', 6));
  await tick(80); // flushed: the add is in flight
  erase(tablet, 's1');
  await tick(250);
  assert.equal(net.most, 1);
  assert.deepEqual(net.posts.map((ops) => ops.map((o) => o.t).join('+')), ['add', 'del']);
  assert.deepEqual(srv.log.map((e) => e.ops[0].t), ['add', 'del']);
  assert.equal(serverStrokes(srv), '');
  assert.equal(strokesOn(laptop), '');
  close();
});

test('a stroke cut short by the eraser (kept, then erased by the same pen) and a later stroke: only the later one stays', async () => {
  const { srv, tablet, laptop, close } = await pair(5);
  for (let n = 3; n <= 9; n += 3) {
    tablet.draft({ page: 'p1', stroke: grown('cut', n) });
    await tick(25);
  }
  tablet.draw(grown('cut', 10)); // the button came down mid-stroke: the stroke so far is kept…
  erase(tablet, 'cut'); // …and erased at once by the eraser it turned into
  tablet.draw(stroke('next'));
  await tick(150);
  assert.equal(serverStrokes(srv), 'next');
  assert.equal(strokesOn(laptop), 'next');
  close();
});

test('a page picture set on the laptop reaches the tablet as the same image, and ink keeps its place on it', async () => {
  const srv = server();
  const laptop = fakePad();
  const tablet = fakePad();
  const a = liveLink(laptop, { url: 'http://x/doc', fetch: srv.fetch });
  const b = liveLink(tablet, { url: 'http://x/doc', fetch: srv.fetch });
  await Promise.all([a.ready, b.ready]);
  const bg = { src: 'data:image/webp;base64,UklGRiQAAABXRUJQ', w: 620, h: 455 };
  laptop.pages[0].bg = bg;
  laptop.pages[0].h = 960;
  laptop.applyLocal();
  await tick(150);
  assert.deepEqual(tablet.pages[0].bg, bg, 'the tablet draws the laptop\'s picture, byte for byte');
  assert.equal(tablet.pages[0].h, 960);
  assert.deepEqual(srv.doc.pages[0].bg, bg, 'the server keeps it with the document');
  // a stroke on the tablet over the picture lands at the same units on the laptop
  tablet.pages[0].strokes.push(stroke('t', 300));
  tablet.applyLocal();
  await tick(150);
  assert.deepEqual(laptop.pages[0].strokes[0].p, tablet.pages[0].strokes[0].p);
  // a device that opens the document later gets the picture with it
  const later = fakePad();
  const c = liveLink(later, { url: 'http://x/doc', fetch: srv.fetch });
  await c.ready;
  assert.deepEqual(later.pages[0].bg, bg);
  a.close();
  b.close();
  c.close();
});
