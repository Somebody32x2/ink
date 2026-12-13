/**
 * Live sync of a pad with a server document: every device that opens the same document sees the others' ink as it
 * is drawn, and what was drawn offline is sent once the server answers again.
 *
 *   const link = liveLink(pad, { url, fetch, cache, onStatus })
 *     url        the document's endpoint (protocol below)
 *     fetch      default globalThis.fetch (an Obsidian plugin passes one built on requestUrl)
 *     cache      optional { load() → record | null | Promise, save(record) }: the link starts the pad from the
 *                record and keeps it current, so a page opened offline shows the last known ink and its edits sync
 *                later. record: { doc, base, version } (doc: what the pad shows, base: what the server had,
 *                both in the file form (model.js toJSON); version: the server's version of base)
 *     onStatus   (state) 'connecting' | 'live' | 'offline'
 *   link.ready   resolves once the pad holds the cached or server ink
 *   link.close()
 *
 * Protocol (JSON; the server keeps the document and a log of recent operations, ops.js):
 *   GET  url                               → { version, doc }        doc: the file form, null when none yet
 *   POST url  { client, ops }              → { version }             applies the operations in order
 *   GET  url?since=V&client=C              → { version, ops }        the operations after V by other clients;
 *                                            { version, doc }        or the whole document (V too old);
 *                                            204                     nothing within ~25 s (ask again)
 * The client id keeps a device's own operations from coming back to it.
 *
 * Drafts: while a stroke is drawn (pad.onDraft) the link posts it as it grows, { t: 'add', page, strokes: [stroke] }
 * with the stroke's final id, so the other devices see it being written; each draft replaces the last (an 'add' of an
 * id already there replaces it). Drafts stay out of what the link counts as sent, so the finished stroke goes out as
 * a normal 'add' and replaces the last draft everywhere. A stroke whose draft went out but whose final 'add' never
 * does is deleted: one abandoned (the palm), or one erased before its 'add' was sent (lifted and erased at once, or
 * cut short by the eraser), which would otherwise stay on the other devices as a draft. Every POST goes in order, one
 * at a time: a draft never overtakes the edits before it, and only the newest waiting draft is sent. Drafts are
 * dropped while offline.
 */
import { parse, toJSON, uid, writeStroke } from './model.js';
import { snapshot, diff, apply } from './ops.js';

const FLUSH_MS = 60;
const BACKOFF = [1000, 2000, 5000, 10000, 20000];
const same = (raw) => raw;
const clone = (doc) => JSON.parse(JSON.stringify(doc));

export function liveLink(pad, { url, fetch: fetchFn = globalThis.fetch.bind(globalThis), cache = null, onStatus = null } = {}) {
  const client = uid() + uid();
  let closed = false;
  let version = 0;
  let snap = snapshot(pad.pages); // what has been sent (or came from the server)
  let shadow = []; // the server's pages as far as known (file form), for the cache's base
  let connected = false; // the server has answered once: sending may start
  const queue = []; // operation batches waiting to be sent
  let sending = false;
  let flushTimer = 0;
  let retry = 0;
  let status = '';
  const aborts = new Set();
  let draft = null; // the newest draft waiting to go: { page, stroke } (file form)
  const drafted = new Set(); // ids whose drafts were posted and whose final form hasn't been: deleted if they go
  let drawing = ''; // the id of the stroke being drawn (its drafts' id), until it ends

  const setStatus = (s) => {
    if (s === status) return;
    status = s;
    onStatus?.(s);
  };

  async function call(method, target, body) {
    const ctl = new AbortController();
    aborts.add(ctl);
    try {
      const res = await fetchFn(target, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: ctl.signal,
        cache: 'no-store',
      });
      if (res.status === 204) return null;
      if (!res.ok) throw new Error(`${method} ${target}: ${res.status}`);
      return await res.json();
    } finally {
      aborts.delete(ctl);
    }
  }

  function saveCache() {
    if (!cache) return;
    try {
      cache.save({ doc: toJSON(pad.pages), base: { ink: 1, pages: shadow }, version });
    } catch {}
  }

  // ---- sending ----
  function flush() {
    clearTimeout(flushTimer);
    flushTimer = 0;
    const ops = diff(snap, pad.pages);
    if (drafted.size) {
      // drafted strokes now done: the diff sends the kept ones; the gone ones (erased before they were sent, so the
      // diff doesn't know them) are deleted, or their last draft stays on the other devices
      const here = new Set();
      for (const pg of pad.pages) for (const s of pg.strokes) here.add(s.id);
      const gone = [];
      for (const id of drafted) {
        if (id === drawing) continue;
        drafted.delete(id);
        if (!here.has(id) && !snap.strokes.has(id)) gone.push(id);
      }
      if (gone.length) ops.unshift({ t: 'del', ids: gone });
    }
    if (!ops.length) return;
    snap = snapshot(pad.pages);
    queue.push(ops);
    pump();
  }

  async function pump() {
    if (sending || closed || !connected) return;
    sending = true;
    let wrote = false;
    try {
      while (!closed) {
        if (queue.length) {
          await call('POST', url, { client, ops: queue[0] });
          apply(shadow, queue.shift(), { read: same });
          wrote = true;
        } else if (draft) {
          // not in `snap` or `shadow`: the stroke's final 'add' still goes, and replaces it
          const { page, stroke } = draft;
          draft = null;
          drafted.add(stroke.id);
          await call('POST', url, { client, ops: [{ t: 'add', page, strokes: [stroke] }] });
        } else break;
        retry = 0;
        setStatus('live');
      }
      if (wrote) saveCache();
    } catch {
      if (!closed) {
        setStatus('offline');
        setTimeout(pump, BACKOFF[Math.min(retry++, BACKOFF.length - 1)]);
      }
    } finally {
      sending = false;
    }
  }

  const offChange = pad.onChange(({ remote }) => {
    if (remote) return;
    draft = null; // the stroke is done: its final form goes with this change
    drawing = '';
    saveCache();
    if (!flushTimer) flushTimer = setTimeout(flush, FLUSH_MS);
  });

  const offDraft = pad.onDraft((d) => {
    if (closed) return;
    if (d.cancel) {
      if (draft?.stroke.id === d.cancel) draft = null;
      if (drawing === d.cancel) drawing = '';
      if (!drafted.delete(d.cancel)) return;
      queue.push([{ t: 'del', ids: [d.cancel] }]);
    } else {
      drawing = d.stroke.id;
      if (status !== 'live') return; // a draft is only worth sending now
      draft = { page: d.page, stroke: writeStroke(d.stroke) };
    }
    pump();
  });

  // ---- receiving ----
  function takeRemote(ops) {
    flush(); // what was drawn here goes first; then the others' changes land on top
    pad.applyRemote(ops);
    apply(shadow, ops, { read: same });
    snap = snapshot(pad.pages);
  }

  /** The server's document replaces what is shown; edits made here since `base` are put back on top. */
  function adopt(doc, base) {
    const local = diff(snapshot(parse(base)), pad.pages);
    shadow = clone(doc?.pages ?? []);
    const pages = parse(doc ?? '');
    pad.setPages(pages);
    snap = snapshot(pages);
    if (local.length) pad.applyRemote(local);
    flush();
    saveCache();
  }

  async function poll() {
    while (!closed) {
      try {
        const res = await call('GET', `${url}${url.includes('?') ? '&' : '?'}since=${version}&client=${client}`);
        if (closed) return; // a fetch that can't be aborted (Obsidian's requestUrl) answers after close
        retry = 0;
        setStatus('live');
        if (!res) continue;
        if (res.doc !== undefined) {
          version = res.version;
          adopt(res.doc, { ink: 1, pages: shadow });
        } else if (Array.isArray(res.ops)) {
          version = res.version;
          if (res.ops.length) takeRemote(res.ops);
          saveCache();
        }
        pump();
      } catch {
        if (closed) return;
        setStatus('offline');
        await new Promise((r) => setTimeout(r, BACKOFF[Math.min(retry++, BACKOFF.length - 1)]));
      }
    }
  }

  async function start() {
    setStatus('connecting');
    let record = null;
    try {
      record = cache ? await cache.load() : null;
    } catch {}
    if (closed) return;
    if (record?.doc) {
      pad.setPages(parse(record.doc));
      snap = snapshot(pad.pages);
    }
    if (record?.base?.pages) shadow = clone(record.base.pages);
    // the first answer from the server; offline, the cached ink stays and edits wait
    for (;;) {
      try {
        const res = await call('GET', url);
        if (closed) return;
        version = res.version ?? 0;
        // what the pad holds beyond the last known server state was drawn here (offline, or before syncing)
        adopt(res.doc, { ink: 1, pages: shadow });
        connected = true;
        pump();
        setStatus('live');
        break;
      } catch {
        if (closed) return;
        setStatus('offline');
        await new Promise((r) => setTimeout(r, BACKOFF[Math.min(retry++, BACKOFF.length - 1)]));
      }
    }
    retry = 0;
    poll();
  }

  const onOnline = () => {
    retry = 0;
    pump();
  };
  globalThis.addEventListener?.('online', onOnline);
  const ready = start();

  return {
    ready,
    get status() {
      return status;
    },
    close() {
      if (closed) return;
      flush();
      closed = true;
      clearTimeout(flushTimer);
      offChange();
      offDraft();
      globalThis.removeEventListener?.('online', onOnline);
      for (const ctl of aborts) ctl.abort();
      saveCache();
    },
  };
}
