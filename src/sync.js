/**
 * Live sync of a pad with a server document: every device that opens the same document sees the others' ink as it
 * is drawn, and what was drawn offline is sent once the server answers again.
 *
 *   const link = liveLink(pad, { url, fetch, cache, onStatus, onSaved })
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
 */
import { parse, toJSON, uid } from './model.js';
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
    if (!ops.length) return;
    snap = snapshot(pad.pages);
    queue.push(ops);
    pump();
  }

  async function pump() {
    if (sending || closed || !connected) return;
    sending = true;
    try {
      while (queue.length && !closed) {
        await call('POST', url, { client, ops: queue[0] });
        apply(shadow, queue.shift(), { read: same });
        retry = 0;
        setStatus('live');
      }
      saveCache();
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
    saveCache();
    if (!flushTimer) flushTimer = setTimeout(flush, FLUSH_MS);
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
        // first contact without a cache: whatever the pad holds counts as drawn here (an older local copy)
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
      globalThis.removeEventListener?.('online', onOnline);
      for (const ctl of aborts) ctl.abort();
      saveCache();
    },
  };
}
