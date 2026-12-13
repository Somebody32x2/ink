/**
 * The pad: pages to write on with a stylus (S Pen, Apple Pencil), a finger or a mouse, with a toolbar and a full
 * screen with every tool. Storage and sync are the host's: it gives the pages, listens for changes, and can apply
 * changes from elsewhere (sync.js).
 *
 *   const pad = createPad({ pages, label, header, prefsKey, onFull })
 *       pages: the initial pages (model.js; default one blank page)
 *       label: the pad's accessible name; header: an HTML string or a Node shown above the pages in full screen
 *       prefsKey: localStorage key for this device's choices (default 'ink.prefs'): { pen, finger, color, penW,
 *         hlColor, hlW, sheet } (penW / hlW: sizes in units; older prefs' size / hlSize indices are still read)
 *       buttonKey: localStorage key for this device's side button choices, shared by every pad that names it
 *         (default 'ink.button'): { double: 'colors' | 'tools' | 'off', colors, tools, triple } (buttonPrefs)
 *       onFull(on): full screen was entered or left
 *       history: full screen adds a history entry, so Back leaves it (default true; false when the host routes Back)
 *       sheet: 'grid' | 'lines' | 'dots' | 'plain': the pad's own paper, kept by the host with the document (a change
 *         of it is a change: onChange); without it the paper is this device's choice
 *       fullHost: an element full screen fills instead of the window (a tab of an app: style `.ink.is-full` in it
 *         with position: absolute)
 *       hoverButton: the stylus side button held erases along the pen's moves, touching or hovering (for Android
 *         WebView hosts without an app of their own, which report a held button only that way; see below)
 *       room: units left to write under a page's picture (default 480): setBackground grows the page to leave them
 *       chrome: 'full' (default) | 'compact': full screen's chrome. 'full' puts a row with the header and Done above
 *         the toolbar row; 'compact' keeps one row for the most paper: the header as one slim line at the start of
 *         the toolbar (cut short; a tap or Enter on it opens the whole header in a panel below, a tap outside or
 *         Escape closes it) and Done at its end. In place both are the same.
 *       shapes: a stroke held still at its end becomes the shape it was drawn as (default true; shapes.js); false
 *         keeps only the straight line, made from any stroke held still (the snap before shapes)
 *   pad.node              toolbar + pages + 'Add a page' (and, in full screen, 'Wider on the left / right': the
 *                         pages grow sideways by WIDEN units, an undoable change; x / w of the model, synced; the view
 *                         keeps its place and pans across) (inject the styles once with injectStyles(), styles.js)
 *   pad.pages             the live pages (read; change them only through the pad)
 *   pad.hasInk            any stroke on any page
 *   pad.version           bumped on every change
 *   pad.sheet             the paper shown ('grid', 'lines', 'dots', 'plain')
 *   pad.background        the first page's picture (model.js bg: { src, w, h }) or null
 *   pad.setBackground(bg) the first page's picture, shown at its top left under the ink (the problem worked on,
 *                         rendered once by material.js renderMaterial, so every device shows the same pixels and ink
 *                         lines up with it everywhere); the page grows to leave `room` under it. A change of the
 *                         document (onChange, synced as a 'bg' operation), not undoable; null removes it. The pen
 *                         and the eraser never touch it; a dark theme shows it through --ink-bg-filter.
 *   pad.restyle()         reads the --ink-c* colors again (a host's own theme switch; the system's is followed)
 *   pad.onChange(fn) → unsubscribe     fn({ remote }) after every change (remote: it came from applyRemote)
 *   pad.onDraft(fn) → unsubscribe      while a stroke is drawn, fn({ page, stroke }) every DRAFT_MS (page: its id;
 *                         stroke: the stroke so far, in memory, with the id it will have once done; read it at once,
 *                         don't keep it); fn({ cancel: id }) when a stroke that had drafts is abandoned. The finished
 *                         stroke arrives through onChange as usual. sync.js shows the drafts on other devices.
 *   pad.setPages(pages)   replaces everything (loaded later, say), not undoable
 *   pad.applyRemote(ops)  changes from another device (ops.js), not undoable
 *   pad.images({ max, material }) → Promise<{ blobs, dropped }>   the pages with ink as PNGs on white, cropped to the
 *                         ink, tall ones cut between lines of writing (model.js imagePlan); material: true draws each
 *                         page's picture under the ink too (the same image every device shows)
 *   pad.svg()             the ink as SVG (model.js toSVG, print colors)
 *   pad.setFull(on)       enter or leave full screen
 *   pad.clear()           every page blank, not undoable
 *   pad.destroy()
 *
 * In place the toolbar is short: pen, eraser, undo, redo, full screen. Full screen (Escape, Back or Done leave it)
 * shows the header above the pages (in the toolbar's row with chrome 'compact') and every tool:
 *   - pen (5 colors, any size from a slider), highlighter (under the ink, its own size), eraser (whole strokes),
 *     lasso: circle strokes to select them, then drag to move, the corner handle to resize, or delete / duplicate /
 *     recolor from the bar above them (Delete or Backspace delete, Escape lets go);
 *   - zoom 50–400 % of the page fitted to the screen's width: pinch, Ctrl + wheel, the − / + buttons, the percentage
 *     (back to 100 %), + / − / 0 keys; a finger pans and flings; two fingers tapped together undo, three redo;
 *   - squared, lined, dotted or plain paper (a menu); whether a finger draws or scrolls; clear everything;
 *   - ⋯ (once a stylus has been seen): what a double click of the side button does: cycle colors, cycle tools (the
 *     chosen ones fold out under it, at least two) or nothing; and whether a triple click switches it between colors
 *     and tools (off by default).
 * The size, paper and ⋯ buttons open a small popover next to them; a tap outside, Escape or a choice closes it.
 * Anywhere: a stylus always draws; its side button (or eraser end, or the right mouse button) erases while held. Two
 * quick presses of the side button (DOUBLE_MS from press to press, no writing between) are a double click: the next
 * color or tool of the device's cycle, named for a moment above the pen; what the first press erased comes back.
 * With the triple click on, a double waits DOUBLE_MS after its second press for a third: three quick presses switch
 * the double click to the other cycle (colors ↔ tools, kept) and move on once in it ("Tools · Highlighter").
 * A finger draws until a stylus has been seen on the device, then it scrolls (the hand button switches it); while
 * the stylus is near, touches are the palm and are ignored. Hold the pen still at the end of a stroke (HOLD_MS) and
 * it snaps to the shape it was drawn as: a straight line, a circle, an ellipse, a rectangle, a triangle or another
 * four-sided figure (shapes.js; a stroke that is none of them stays as drawn), with a tick of the vibrator and a
 * short glow (no fading with reduced motion); the shape follows the pen, turned and scaled, until it lifts. It is a
 * stroke like any other; one undo brings back the stroke as drawn, the next removes it. Undo / redo (Ctrl+Z,
 * Ctrl+Shift+Z) cover every change made here. A page grows as the writing nears its bottom. Keys in full screen:
 * P pen, H highlighter, E eraser, L lasso.
 *
 * Android WebView note: it drops the stylus side button from touches, and with the button held the pen reads the
 * same touching or hovering (moves at buttons 1, pressure 0, no pointerdown). A host app can rewrite such touches to
 * TOOL_TYPE_ERASER, which arrives here as the eraser end; a host that can't (an Obsidian plugin) passes hoverButton:
 * while the button is held the eraser is on and erases along those moves, touching or hovering, and it goes back
 * to the tool before when the button lets go (or the pen leaves the paper).
 *
 * Pure helpers (no DOM): widthOf(prefs, hl) the pen's or highlighter's size in a prefs record; toUnits(x, y, rect, h)
 * a screen point in page units; SIZE_RANGE the size sliders' bounds; roomFor(units, room) a page's least height under
 * a picture `units` tall; readPen(e,
 * touching) and buttonWatch() the side button's presses from pointer events; buttonPrefs(raw) the side button's
 * choices; nextInCycle(list, current).
 */
import {
  WIDTH, GROW_H, parse, readBg, readExtent, spanOf, WIDEN, MAX_W, MAX_H, SIZES, HL_SIZES, HL_ALPHA, PALETTE, uid, blankPage, addPoint, strokeBox, hitStroke,
  traceStroke, imagePlan, unionBox, inLasso, moved, byLayer, printColor, toSVG, widthAt,
} from './model.js';
import { apply as applyOps } from './ops.js';
import { recognize, follow, strokePoints, holdWatch } from './shapes.js';

// ---------------------------------------------------------------- DOM helpers

const SVG_NS = 'http://www.w3.org/2000/svg';
/** el('button', { class, text, html, style, dataset, onclick, 'aria-label': … }, ...children) */
function el(tag, props = {}, ...children) {
  return fill(document.createElement(tag), props, children);
}
function svg(tag, props = {}, ...children) {
  return fill(document.createElementNS(SVG_NS, tag), props, children);
}
function fill(node, props, children) {
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === false || value === null || value === undefined) continue;
    if (key === 'class') node.setAttribute('class', Array.isArray(value) ? value.filter(Boolean).join(' ') : value);
    else if (key === 'text') node.textContent = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key === 'style') for (const [k, v] of Object.entries(value)) node.style.setProperty(k, v);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false || child === '') continue;
    node.append(child instanceof Node ? child : String(child));
  }
  return node;
}
function haptic(pattern) {
  try {
    navigator.vibrate?.(pattern);
  } catch {}
}

const PATHS = {
  pen: 'M4.5 19.5l1-4L16 5l3 3L8.5 18.5l-4 1zM13.5 7.5l3 3',
  highlighter: 'M14.5 4.5l5 5-7.5 7.5H7v-5zM7 17l-2.5 2.5h6M10 7.5l6.5 6.5',
  eraser: 'M9 19.5h10.5M5.6 14.4l8.8-8.8a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L12 18a3.5 3.5 0 0 1-2.5 1.1H8.6a2 2 0 0 1-1.4-.6l-1.6-1.6a1.8 1.8 0 0 1 0-2.5zM9.5 10.5l5 5',
  lasso: 'M12 4.5c4.4 0 8 2.3 8 5.2s-3.6 5.1-8 5.1c-1.7 0-3.3-.3-4.6-.9M5.3 12.6C4.5 11.8 4 10.8 4 9.7c0-2.9 3.6-5.2 8-5.2M7.4 13.9c-1.3.4-2 1.4-1.6 2.6.4 1.3 2 1.7 2.3 3',
  undo: 'M9 6.5L5 10.5l4 4M5 10.5h9.5a4.5 4.5 0 0 1 0 9H12',
  redo: 'M15 6.5l4 4-4 4M19 10.5H9.5a4.5 4.5 0 0 0 0 9H12',
  trash: 'M5 7h14M10 7V5h4v2M7 7l1 12.5h8L17 7',
  copy: 'M9 9h10.5v10.5H9zM5 15V4.5h10.5',
  expand: 'M14 4.5h5.5V10M10 19.5H4.5V14M19.5 4.5l-6 6M4.5 19.5l6-6',
  hand: 'M8 13V6.5a1.5 1.5 0 0 1 3 0V12m0-1.5v-5a1.5 1.5 0 0 1 3 0V12m0-4.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-2.7L3.6 14a1.5 1.5 0 0 1 2.4-1.8L8 14.5',
  slash: 'M4 4l16 16',
  chevron: 'M7 10l5 5 5-5',
  plus: 'M12 5v14M5 12h14',
  wideLeft: 'M19.5 4.5v15M10 8l-4 4 4 4M6 12h10',
  wideRight: 'M4.5 4.5v15M14 8l4 4-4 4M18 12H8',
  minus: 'M5 12h14',
  cross: 'M7 7l10 10M17 7L7 17',
  grid: 'M4.5 4.5h15v15h-15zM4.5 9.5h15M4.5 14.5h15M9.5 4.5v15M14.5 4.5v15',
  lines: 'M4.5 4.5h15v15h-15zM4.5 9.5h15M4.5 14.5h15',
  dots: 'M4.5 4.5h15v15h-15zM9.5 9.5h.01M14.5 9.5h.01M9.5 14.5h.01M14.5 14.5h.01',
  plain: 'M4.5 4.5h15v15h-15z',
  more: 'M6 10.9a1.1 1.1 0 1 1 0 2.2a1.1 1.1 0 1 1 0-2.2zM12 10.9a1.1 1.1 0 1 1 0 2.2a1.1 1.1 0 1 1 0-2.2zM18 10.9a1.1 1.1 0 1 1 0 2.2a1.1 1.1 0 1 1 0-2.2z',
  swap: 'M5 9h13.5M15 5.5L18.5 9 15 12.5M19 15H5.5M9 11.5L5.5 15 9 18.5',
};
const icon = (name) => svg('svg', { class: 'ink-ico', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' }, svg('path', { d: PATHS[name] }));

const PALM_MS = 700; // touches this soon after the stylus was near are the palm
const ERASER_PX = 12; // the eraser's radius on screen
const GROW_AT = 150; // a stroke ending this close to the bottom grows the page
const MAX_PX = 8e6; // canvas pixels per page (huge pages and zooms draw at a lower density)
const CUE_MS = 260; // the glow of a stroke snapping to a shape
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 4;
const SEL_PAD = 10; // units around a selection
const DRAFT_MS = 120; // how often onDraft hears of the stroke being drawn
const SHEETS = { grid: 'Squared paper', lines: 'Lined paper', dots: 'Dotted paper', plain: 'Plain paper' };
const SHEET_ORDER = ['grid', 'lines', 'dots', 'plain'];
// touches and presses on these are theirs (a click), never the paper's
const CONTROLS = 'button, input, select, textarea, a[href], .ink-selbar, .ink-popover';

/** The size sliders, in units: the pen's `w` and the highlighter's width. */
export const SIZE_RANGE = { pen: { min: 0.8, max: 8, step: 0.1 }, hl: { min: 6, max: 40, step: 1 } };

/** The pen's (hl: the highlighter's) size in a prefs record: penW / hlW, else an older prefs' 3-step index. */
export function widthOf(prefs, hl) {
  const { min, max } = SIZE_RANGE[hl ? 'hl' : 'pen'];
  const w = Number(hl ? prefs?.hlW : prefs?.penW);
  if (w > 0) return clamp(w, min, max);
  const sizes = hl ? HL_SIZES : SIZES;
  return sizes[hl ? prefs?.hlSize : prefs?.size] ?? sizes[1];
}

/** The least height of a page under a picture `units` tall: room to write under it, on the 40-unit ruling. */
export const roomFor = (units, room = 480) => Math.min(MAX_H, Math.ceil((units + room) / 40) * 40);

// ---------------------------------------------------------------- the stylus side button

/** The tools in toolbar order, with their names (the double click's tool cycle, its indicator). */
export const TOOLS = ['pen', 'hl', 'eraser', 'lasso'];
export const TOOL_NAMES = { pen: 'Pen', hl: 'Highlighter', eraser: 'Eraser', lasso: 'Lasso' };
/** Two presses of the side button starting at most this far apart are a double click. */
export const DOUBLE_MS = 350;
/** A release shorter than this, between two reports of the button held, is the report flickering, not a press. */
export const FLICKER_MS = 45;
const BUTTON_DEFAULTS = { double: 'colors', colors: [0, 1, 2], tools: ['pen', 'eraser'] };

/**
 * This device's side button choices from what was stored (anything: missing, old, garbage):
 * { double: 'colors' | 'tools' | 'off', colors: palette indices, tools: TOOLS, triple: boolean }, each list in
 * toolbar order, without repeats, at least two long (else the default list); triple (off unless stored true): a
 * triple click switches the double click between colors and tools.
 */
export function buttonPrefs(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const pick = (list, all, fallback) => {
    const want = new Set(Array.isArray(list) ? list : []);
    const out = all.filter((x) => want.has(x));
    return out.length >= 2 ? out : fallback.slice();
  };
  return {
    double: ['colors', 'tools', 'off'].includes(r.double) ? r.double : BUTTON_DEFAULTS.double,
    colors: pick(r.colors, PALETTE.map((_, i) => i), BUTTON_DEFAULTS.colors),
    tools: pick(r.tools, TOOLS, BUTTON_DEFAULTS.tools),
    triple: r.triple === true,
  };
}

/** The item after `current` in a cycle (the first when `current` isn't in it). */
export function nextInCycle(list, current) {
  const i = list.indexOf(current);
  return list[i < 0 ? 0 : (i + 1) % list.length];
}

/**
 * A pen pointer event as the side button sees it, or null when it says nothing about it (not a pen; a contact the
 * pad didn't see start). `touching`: a contact of this pen is in progress here (its moves aren't hovers).
 *   held     the button is down: the eraser end in contact (buttons 32: Learn's Android app turns touches made with
 *            the button held into the eraser end), the barrel button (buttons 2: a desktop browser), or Android
 *            WebView's report of a held button, a move at buttons 1 with no pressure and no contact (hovering or
 *            touching: it can't tell them apart)
 *   contact  the tip touches without the button (it draws)
 */
export function readPen(e, touching = false) {
  if (e.pointerType !== 'pen') return null;
  const b = e.buttons | 0;
  if (b & 34) return { held: true, contact: false };
  if (e.type === 'pointerdown' || touching) return { held: false, contact: e.type === 'pointerdown' || e.type === 'pointermove' };
  if (b & 1) return e.pressure ? null : { held: true, contact: false };
  return { held: false, contact: false };
}

/**
 * Presses of the side button from readPen's samples, for holding it and double (or triple) clicking it:
 *   const w = buttonWatch({ gap, flicker, triple })
 *   w.feed({ t, held, contact }) → 'press' | 'double' | 'second' | 'triple' | 'release' | null
 *     press    the button went down (a press before it, if any, is over)
 *     double   the same, starting at most `gap` ms after the last press started, with no contact between (a third
 *              quick press starts over: a press)
 *     release  the button is up: `flicker` ms of samples without it, or the tip drawing
 *   With w.triple (an option, or set any time; a function is asked at each click's first press, and a click keeps
 *   what it was then) the second quick press is
 *   'second' instead of 'double': a double waiting `gap` ms for a third. A third press within `gap` of the second,
 *   with no contact between, is 'triple'; otherwise w.settle(t) gives the 'double' once t is past w.due.
 *   w.settle(t, force) → 'double' | null   the waiting double, at or after w.due (force: now, say when the tip
 *              touches or the pen leaves); call it before each feed and when w.due comes
 *   w.due      when the waiting double is decided (Infinity when none waits)
 *   w.down     the button is held
 *   w.reset()  forgets the button (the pen left the paper; settle first)
 * Samples without the button that are followed by one with it within `flicker` ms are the report flickering: the
 * press goes on. A held button is one press however long it lasts: presses count from where they start. Times are
 * ms on one clock (event timeStamps).
 */
export function buttonWatch({ gap = DOUBLE_MS, flicker = FLICKER_MS, triple = false } = {}) {
  let down = false;
  let upAt = -Infinity; // the first sample without the button since it was last seen held
  let pressAt = -Infinity; // when the last press started (a double's second press clears it)
  let secondAt = -Infinity; // when a double waiting for a third press started its second press
  let touched = false; // the tip drew since the last press
  let tripleOn = triple; // for the click begun by the last press
  return {
    triple,
    get down() {
      return down;
    },
    get due() {
      return secondAt === -Infinity ? Infinity : secondAt + gap;
    },
    settle(t, force = false) {
      if (secondAt === -Infinity || (!force && t < secondAt + gap)) return null;
      secondAt = -Infinity;
      return 'double';
    },
    reset() {
      down = false;
      upAt = -Infinity;
      pressAt = -Infinity;
      secondAt = -Infinity;
    },
    feed({ t, held, contact }) {
      if (contact) touched = true;
      if (held) {
        if (down && upAt === -Infinity) return null;
        if (down && t - upAt < flicker) {
          upAt = -Infinity;
          return null;
        }
        down = true;
        upAt = -Infinity;
        const quick = !touched;
        touched = false;
        if (secondAt !== -Infinity && quick && t - secondAt <= gap) {
          secondAt = -Infinity;
          return 'triple';
        }
        secondAt = -Infinity;
        if (quick && t - pressAt <= gap) {
          pressAt = -Infinity;
          if (!tripleOn) return 'double';
          secondAt = t;
          return 'second';
        }
        pressAt = t;
        tripleOn = typeof this.triple === 'function' ? this.triple() : this.triple;
        return 'press';
      }
      if (!down) return null;
      if (upAt === -Infinity) upAt = t;
      if (!contact && t - upAt < flicker) return null;
      down = false;
      upAt = -Infinity;
      return 'release';
    },
  };
}

/**
 * A point on screen (client px) in page units. `rect` is where the page's canvas shows now (getBoundingClientRect:
 * it already holds the zoom, the scroll, a pinch's transform and the border), `h` the page's height in units: the
 * canvas is stretched over that box, so this is exactly where ink drawn at the result appears. A widened page's
 * canvas spans [left, left + span] units across (model.js spanOf).
 */
export function toUnits(x, y, rect, h, span = WIDTH, left = 0) {
  return [left + ((x - rect.left) * span) / rect.width, ((y - rect.top) * h) / rect.height];
}

// ---------------------------------------------------------------- the pad

const isTouchDevice = () => typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const snapshot = (s) => ({ p: s.p.slice(), w: s.w, c: s.c });
const HL_DEFAULT = 4; // yellow

/** Whether a stylus has drawn on any pad of this device (stored under `prefsKey`). */
export function penSeen(prefsKey = 'ink.prefs') {
  try {
    return JSON.parse(localStorage.getItem(prefsKey) ?? '{}')?.pen === true;
  } catch {
    return false;
  }
}

export function createPad({ pages: initial = null, label = 'Paper', header = null, prefsKey = 'ink.prefs', buttonKey = 'ink.button', onFull = null, history: useHistory = true, sheet: ownSheet = null, fullHost = null, hoverButton = false, chrome = 'full', room: materialRoom = 480, shapes = true } = {}) {
  const compact = chrome === 'compact';
  const readPrefs = () => {
    try {
      return JSON.parse(localStorage.getItem(prefsKey) ?? '{}') ?? {};
    } catch {
      return {};
    }
  };
  const writePrefs = (patch) => {
    const next = { ...readPrefs(), ...patch };
    try {
      localStorage.setItem(prefsKey, JSON.stringify(next));
    } catch {}
    return next;
  };
  let prefs = readPrefs();
  // the side button's choices: this device's, one record for every pad (prefsKey differs between a host's pads)
  const readButton = () => {
    try {
      return JSON.parse(localStorage.getItem(buttonKey) ?? 'null');
    } catch {
      return null;
    }
  };
  const writeButton = (next) => {
    try {
      localStorage.setItem(buttonKey, JSON.stringify(next));
    } catch {}
  };
  // the paper: this pad's own when the host gave one (it is the document's, so a change is a change), else the
  // device's choice
  let padSheet = SHEETS[ownSheet] ? ownSheet : null;
  const sheetOf = () => padSheet ?? (SHEETS[prefs.sheet] ? prefs.sheet : 'grid');
  let pages = initial?.length ? initial : parse('');
  const undos = [];
  const redos = [];
  const listeners = new Set();
  let version = 0;
  let tool = 'pen'; // pen | hl | eraser | lasso
  let destroyed = false;
  let full = false;
  let zoom = 1; // full screen only
  let fullZoom = 1; // kept between visits to full screen
  let scale = 0; // css px per unit
  let left = 0; // the pages' extent across (model.js spanOf): the canvases span [left, right] units
  let right = WIDTH;
  let edge = 0; // a page's top and bottom borders, px
  let penAt = -Infinity; // last time the stylus was near the paper
  /**
   * The stroke, erasing, lasso, move or resize in progress:
   * { kind: 'ink'|'erase'|'lasso'|'move'|'scale', id, type, page, view, at, … }
   */
  let active = null;
  const drafts = new Set(); // onDraft listeners
  let draftTimer = 0;
  /** The selection: { page, strokes, box } (units) */
  let sel = null;
  /** Full screen: fingers on the paper (id → { x, y }) and the pan or pinch they make */
  const fingers = new Map();
  let gesture = null;
  let flingId = 0;
  /** page object → { node, canvas, g, ratio, tag, remove, page } */
  const views = new Map();
  const viewOfNode = new WeakMap();
  const dirty = new Set(); // pages whose canvas needs a full redraw

  const fingerDraws = () => prefs.finger ?? !prefs.pen;
  const palm = () => performance.now() - penAt < PALM_MS;
  const colorIndex = () => (tool === 'hl' ? prefs.hlColor ?? HL_DEFAULT : prefs.color ?? 0);

  // ---- toolbar ----
  const tb = (name, labelText, onclick, { cls, attrs } = {}) =>
    el('button', { type: 'button', class: ['ink-btn', 'ink-icon', 'ink-tool', cls], 'aria-label': labelText, title: labelText, onclick, ...attrs }, icon(name));
  const pressed = { attrs: { 'aria-pressed': 'false' } };
  const penBtn = tb('pen', 'Pen (P)', () => setTool('pen'), pressed);
  const hlBtn = tb('highlighter', 'Highlighter (H)', () => setTool('hl'), { cls: 'ink-fullonly', ...pressed });
  const eraserBtn = tb('eraser', 'Eraser (E, or hold the pen\u2019s side button)', () => setTool(tool === 'eraser' ? 'pen' : 'eraser'), pressed);
  const lassoBtn = tb('lasso', 'Lasso: select to move, resize or delete (L)', () => setTool(tool === 'lasso' ? 'pen' : 'lasso'), { cls: 'ink-fullonly', ...pressed });
  const swatches = PALETTE.map((c, i) =>
    el('button', { type: 'button', class: 'ink-swatch', style: { '--ink-swatch': `var(${c.css})` }, 'aria-label': `${c.name}`, title: c.name, 'aria-pressed': 'false', onclick: () => setColor(i) }));
  // the size: a slider in a popover, with a dot as wide as the line it draws
  const sizeBtn = el('button', { type: 'button', class: 'ink-btn ink-icon ink-tool ink-size' }, el('i', { class: 'ink-size-dot' }));
  const sizeDot = el('i', { class: 'ink-size-dot' });
  const sizeRange = el('input', { type: 'range', class: 'ink-range', oninput: () => setWidth(sizeRange.valueAsNumber, false), onchange: () => setWidth(sizeRange.valueAsNumber, true) });
  const sizeValue = el('span', { class: 'ink-size-value', 'aria-hidden': 'true' });
  const sizePop = el('div', { class: 'ink-popover', role: 'dialog' }, el('span', { class: 'ink-size-preview' }, sizeDot), sizeRange, sizeValue);
  const undoBtn = tb('undo', 'Undo (Ctrl+Z; two fingers tapped)', () => undo());
  const redoBtn = tb('redo', 'Redo (Ctrl+Shift+Z; three fingers tapped)', () => redo());
  const zoomOutBtn = tb('minus', 'Zoom out (\u2212)', () => zoomBy(1 / 1.25));
  const zoomLabel = el('button', { type: 'button', class: 'ink-btn ink-quiet ink-zoom', title: 'Back to 100 % (0)', onclick: () => zoomTo(1) }, el('span', { text: '100%' }));
  const zoomInBtn = tb('plus', 'Zoom in (+)', () => zoomBy(1.25));
  // the paper: a menu of the four in a popover
  const sheetBtn = tb('grid', 'Paper', null);
  const sheetItems = SHEET_ORDER.map((s) =>
    el('button', { type: 'button', class: 'ink-btn ink-popitem', role: 'menuitemradio', 'aria-checked': 'false', onclick: () => { setSheet(s); closePop(true); } }, icon(s), el('span', { text: SHEETS[s] })));
  // arrows, Home and End move through a menu's items (those not disabled)
  const menuKeys = (e) => {
    const items = [...e.currentTarget.querySelectorAll('[role^="menuitem"]:not(:disabled)')];
    const n = items.length;
    const i = items.indexOf(e.target);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: n - 1 }[e.key];
    if (to === undefined || !n) return;
    e.preventDefault();
    e.stopPropagation();
    items[(to + n) % n].focus();
  };
  const sheetPop = el('div', { class: 'ink-popover ink-menu', role: 'menu', 'aria-label': 'Paper', onkeydown: menuKeys }, sheetItems);
  // whether a finger draws or scrolls: said plainly, and the hand is struck through while it scrolls
  const fingerBtn = isTouchDevice() ? tb('hand', 'Finger draws', () => setFinger(!fingerDraws())) : null;
  fingerBtn?.firstChild.append(svg('path', { class: 'ink-slash', d: PATHS.slash }));
  const clearBtn = tb('trash', 'Clear the paper', () => clearAll());
  // ⋯: the pen's side button. A double click cycles colors, cycles tools or does nothing; the cycle's colors or
  // tools fold out under the choice (at least two stay checked)
  const moreBtn = tb('more', 'Pen button', null);
  const DOUBLE_CHOICES = [['colors', 'Cycle colors'], ['tools', 'Cycle tools'], ['off', 'Off']];
  const doubleItems = DOUBLE_CHOICES.map(([v, text]) =>
    el('button', { type: 'button', class: 'ink-btn ink-popitem', role: 'menuitemradio', 'aria-checked': 'false', 'data-v': v, onclick: () => setButton({ double: v }) },
      el('span', { text }), v === 'off' ? null : icon('chevron')));
  const checkItem = (key, value, text, mark) =>
    el('button', { type: 'button', class: 'ink-btn ink-popitem ink-check', role: 'menuitemcheckbox', 'aria-checked': 'false', 'data-key': key, 'data-v': String(value), onclick: (e) => toggleCycle(key, value, e.currentTarget) },
      mark, el('span', { text }));
  const colorChecks = PALETTE.map((c, i) => checkItem('colors', i, c.name, el('i', { class: 'ink-dot', style: { '--ink-swatch': `var(${c.css})` } })));
  const toolChecks = TOOLS.map((t) => checkItem('tools', t, TOOL_NAMES[t], icon(t === 'hl' ? 'highlighter' : t)));
  const colorFold = el('div', { class: 'ink-fold', role: 'group', 'aria-label': 'Colors in the cycle' }, colorChecks);
  const toolFold = el('div', { class: 'ink-fold', role: 'group', 'aria-label': 'Tools in the cycle' }, toolChecks);
  const tripleItem = el('button', { type: 'button', class: 'ink-btn ink-popitem ink-check ink-triple', role: 'menuitemcheckbox', 'aria-checked': 'false',
    onclick: () => setButton({ triple: !buttonPrefs(readButton()).triple }) }, icon('swap'), el('span', { text: 'Triple click: colors \u2194 tools' }));
  const morePop = el('div', { class: 'ink-popover ink-menu', role: 'menu', 'aria-label': 'Pen button', onkeydown: menuKeys },
    el('div', { class: 'ink-menu-head', role: 'presentation', text: 'Double click' }),
    doubleItems[0], colorFold, doubleItems[1], toolFold, doubleItems[2],
    el('div', { class: 'ink-menu-rule', role: 'separator' }), tripleItem);
  function setButton(patch) {
    writeButton({ ...buttonPrefs(readButton()), ...patch });
    paintButton();
  }
  function toggleCycle(key, value, item) {
    const bp = buttonPrefs(readButton());
    const on = bp[key].includes(value);
    if (on && bp[key].length <= 2) return;
    setButton({ [key]: on ? bp[key].filter((x) => x !== value) : [...bp[key], value] });
    item.focus({ preventScroll: true });
  }
  function paintButton() {
    const bp = buttonPrefs(readButton());
    for (const b of doubleItems) {
      const on = b.dataset.v === bp.double;
      b.setAttribute('aria-checked', String(on));
      if (b.dataset.v !== 'off') b.setAttribute('aria-expanded', String(on));
    }
    colorFold.hidden = bp.double !== 'colors';
    toolFold.hidden = bp.double !== 'tools';
    for (const b of [...colorChecks, ...toolChecks]) {
      const list = bp[b.dataset.key];
      const v = b.dataset.key === 'colors' ? Number(b.dataset.v) : b.dataset.v;
      const on = list.includes(v);
      b.setAttribute('aria-checked', String(on));
      b.disabled = on && list.length <= 2; // the last two stay
      b.title = b.disabled ? 'At least two stay in the cycle' : '';
    }
    tripleItem.setAttribute('aria-checked', String(bp.triple));
    tripleItem.disabled = bp.double === 'off'; // it switches the double click's cycle: none to switch
    tripleItem.title = tripleItem.disabled ? 'The double click is off' : 'Three quick presses: the double click cycles the other one, and moves on once';
    moreBtn.title = `Pen button: double click ${bp.double === 'off' ? 'does nothing' : bp.double === 'colors' ? 'cycles colors' : 'cycles tools'}`;
    moreBtn.setAttribute('aria-label', moreBtn.title);
  }
  const fullBtn = tb('expand', 'Full screen: zoom, lasso, highlighter', () => setFull(true), { cls: 'ink-inlineonly' });

  // ---- popovers: a small panel next to its button; a tap outside it, Escape or a choice closes it ----
  let pop = null; // the open one: { btn, panel, anchor, focus }
  function popover(btn, panel, focus) {
    panel.id = `ink-pop-${uid()}`;
    panel.hidden = true;
    panel.tabIndex = -1; // a tap on its background keeps the focus inside (see focusout)
    btn.setAttribute('aria-haspopup', panel.getAttribute('role'));
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', panel.id);
    const anchor = el('span', { class: 'ink-anchor' }, btn, panel);
    const p = { btn, panel, anchor, focus };
    btn.addEventListener('click', () => (pop === p ? closePop(false) : openPop(p)));
    // Tab past it closes it (a click elsewhere is onOutside's: a button that takes no focus gives no relatedTarget)
    anchor.addEventListener('focusout', (e) => {
      if (pop === p && e.relatedTarget && !anchor.contains(e.relatedTarget)) closePop(false);
    });
    return anchor;
  }
  function openPop(p) {
    closePop(false);
    pop = p;
    p.panel.classList.remove('is-end');
    p.panel.hidden = false;
    p.btn.setAttribute('aria-expanded', 'true');
    paintTools();
    // from the button's left edge, or from its right one when it would run past the pad
    if (p.panel.getBoundingClientRect().right > node.getBoundingClientRect().right - 4) p.panel.classList.add('is-end');
    p.focus()?.focus({ preventScroll: true });
    node.ownerDocument.addEventListener('pointerdown', onOutside, true);
  }
  function closePop(refocus) {
    const p = pop;
    if (!p) return;
    pop = null;
    p.panel.hidden = true;
    p.btn.setAttribute('aria-expanded', 'false');
    node.ownerDocument.removeEventListener('pointerdown', onOutside, true);
    if (refocus) p.btn.focus({ preventScroll: true });
  }
  const onOutside = (e) => {
    if (pop && !pop.anchor.contains(e.target)) closePop(false);
  };
  const sizeAnchor = popover(sizeBtn, sizePop, () => sizeRange);
  const sheetAnchor = popover(sheetBtn, sheetPop, () => sheetItems[SHEET_ORDER.indexOf(sheetOf())]);
  // opened: the choices as stored now (another pad, or a triple click, may have changed them)
  const moreAnchor = popover(moreBtn, morePop, () => (paintButton(), morePop.querySelector('[aria-checked="true"]')));
  paintButton();

  const prompt = (cls) => el('div', { class: cls, html: typeof header === 'string' ? header : null }, typeof header === 'string' ? null : header);
  const doneBtn = el('button', { type: 'button', class: ['ink-btn ink-primary ink-done', compact && 'ink-fullonly'], onclick: () => setFull(false) }, el('span', { text: 'Done' }));
  // chrome 'compact': the header as one line at the toolbar's start; a tap opens the whole of it in a panel below
  const brief = compact && header
    ? el('div', { class: 'ink-brief ink-fullonly', role: 'button', tabindex: '0', 'aria-expanded': 'false', title: 'Show the whole header', onclick: (e) => {
        // a tap on the open panel itself (to select, follow a link) leaves it open
        if (!(briefOpen && e.target.closest('.ink-brief-text')) && !e.target.closest('a[href]')) setBrief(!briefOpen);
      }, onkeydown: (e) => {
        if (e.target === brief && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          setBrief(!briefOpen);
        }
      } }, prompt('ink-brief-text'), icon('chevron'))
    : null;
  let briefOpen = false;
  function setBrief(on) {
    if (!brief || on === briefOpen) return;
    briefOpen = on;
    brief.classList.toggle('is-open', on);
    brief.setAttribute('aria-expanded', String(on));
    if (on) {
      closePop(false);
      node.ownerDocument.addEventListener('pointerdown', onOutsideBrief, true);
    } else node.ownerDocument.removeEventListener('pointerdown', onOutsideBrief, true);
  }
  const onOutsideBrief = (e) => {
    if (!brief.contains(e.target)) setBrief(false);
  };

  const bar = el('div', { class: 'ink-bar', role: 'toolbar', 'aria-label': `${label} tools` },
    brief,
    el('div', { class: 'ink-group' }, penBtn, hlBtn, eraserBtn, lassoBtn),
    el('div', { class: 'ink-group ink-fullonly' }, el('div', { class: 'ink-swatches' }, swatches), sizeAnchor),
    el('div', { class: 'ink-group' }, undoBtn, redoBtn),
    el('div', { class: 'ink-group ink-fullonly ink-zoomgroup' }, zoomOutBtn, zoomLabel, zoomInBtn),
    el('div', { class: 'ink-group ink-end' }, el('span', { class: 'ink-fullonly ink-group' }, sheetAnchor, fingerBtn, clearBtn, moreAnchor), fullBtn, compact ? doneBtn : null));

  const head = compact ? null : el('div', { class: 'ink-head', hidden: true }, header ? prompt('ink-prompt') : el('div', { class: 'ink-prompt-empty' }), doneBtn);

  // the selection: a dashed box over its page with a bar of actions and a resize handle
  const selBar = el('div', { class: 'ink-selbar', role: 'toolbar', 'aria-label': 'Selection' },
    tb('trash', 'Delete (Delete)', () => deleteSelection()),
    tb('copy', 'Duplicate', () => duplicateSelection()),
    el('span', { class: 'ink-selcolors' }, PALETTE.map((c, i) => el('button', { type: 'button', class: 'ink-swatch', style: { '--ink-swatch': `var(${c.css})` }, 'aria-label': `Make it ${c.name.toLowerCase()}`, title: c.name, onclick: () => recolorSelection(i) }))));
  const selHandle = el('div', { class: 'ink-sel-handle', 'aria-hidden': 'true' });
  const selBox = el('div', { class: 'ink-sel', hidden: true }, selBar, selHandle);

  // a word near the pen of what a double click chose (the color, the tool), gone after a moment
  const flashNode = el('div', { class: 'ink-flash', role: 'status', hidden: true });
  let flashTimer = 0;
  let penXY = null; // the pen's last place on screen
  function flash(text, { color = null, icon: name = null } = {}) {
    const mark = color !== null ? el('i', { class: 'ink-dot', style: { '--ink-swatch': `var(${PALETTE[color].css})` } }) : icon(name);
    flashNode.replaceChildren(mark, el('span', { text }));
    flashNode.hidden = false;
    const r = scroller.getBoundingClientRect();
    // above the pen, inside the paper's visible part (or at its top without a pen)
    const vis = { top: Math.max(r.top, 0), bottom: Math.min(r.bottom, innerHeight) };
    const [px, py] = penXY ?? [r.left + r.width / 2, vis.top + 60];
    const w = flashNode.offsetWidth;
    const x = clamp(px - r.left - w / 2, 4, Math.max(4, r.width - w - 4));
    const y = clamp(py - 56, vis.top + 4, Math.max(vis.top + 4, vis.bottom - 44)) - r.top + scroller.scrollTop;
    flashNode.style.transform = `translate(${Math.round(x + scroller.scrollLeft)}px, ${Math.round(y)}px)`;
    flashNode.classList.remove('is-on');
    void flashNode.offsetWidth; // restart the fade
    flashNode.classList.add('is-on');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      flashNode.hidden = true;
      flashNode.classList.remove('is-on');
    }, 1100);
  }

  const live = el('canvas', { class: 'ink-live', 'aria-hidden': 'true' });
  const liveG = live.getContext('2d', { desynchronized: true }) ?? live.getContext('2d');
  const sheets = el('div', { class: 'ink-sheets' });
  const addBtn = el('button', { type: 'button', class: 'ink-btn ink-quiet ink-add', onclick: () => addPage() }, icon('plus'), el('span', { text: 'Add a page' }));
  const widenBtn = (side) => el('button', { type: 'button', class: `ink-btn ink-quiet ink-widen ink-fullonly is-${side}`, title: `More paper on the ${side}`, onclick: () => widen(side) }, icon(side === 'left' ? 'wideLeft' : 'wideRight'), el('span', { text: `Wider on the ${side}` }));
  const addRow = el('div', { class: 'ink-addrow' }, widenBtn('left'), addBtn, widenBtn('right'));
  const scroller = el('div', { class: 'ink-scroll' }, sheets, addRow, flashNode);
  const node = el('section', { class: ['ink', compact && 'ink-compact'], 'aria-label': label, tabindex: '-1' }, head, bar, scroller);
  const marker = document.createComment('paper');

  // ---- state painting ----
  function paintTools() {
    for (const [btn, t] of [[penBtn, 'pen'], [hlBtn, 'hl'], [eraserBtn, 'eraser'], [lassoBtn, 'lasso']]) btn.setAttribute('aria-pressed', String(tool === t));
    const inking = tool === 'pen' || tool === 'hl';
    swatches.forEach((s, i) => s.setAttribute('aria-pressed', String(inking && i === colorIndex())));
    sizeBtn.disabled = !inking;
    if (!inking && pop?.btn === sizeBtn) closePop(false);
    paintSize();
    undoBtn.disabled = !undos.length;
    redoBtn.disabled = !redos.length;
    clearBtn.disabled = !hasInk() && pages.length < 2;
    moreAnchor.hidden = !prefs.pen; // the pen's button: once a pen has been seen here
    if (fingerBtn) {
      const draws = fingerDraws();
      const text = draws ? 'Finger draws' : 'Finger scrolls';
      fingerBtn.classList.toggle('is-on', draws);
      fingerBtn.setAttribute('aria-label', text);
      fingerBtn.title = `${text} (tap to switch)`;
    }
    const sheet = sheetOf();
    if (node.dataset.sheet !== sheet) {
      sheetBtn.replaceChildren(icon(sheet));
      sheetBtn.title = `Paper: ${SHEETS[sheet]}`;
      sheetBtn.setAttribute('aria-label', sheetBtn.title);
      sheetItems.forEach((b, i) => b.setAttribute('aria-checked', String(SHEET_ORDER[i] === sheet)));
    }
    node.dataset.sheet = sheet;
    node.dataset.tool = tool;
    node.classList.toggle('finger-draws', fingerDraws());
    zoomLabel.querySelector('span').textContent = `${Math.round(zoom * 100)}%`;
    zoomOutBtn.disabled = zoom <= ZOOM_MIN + 1e-3;
    zoomInBtn.disabled = zoom >= ZOOM_MAX - 1e-3;
  }
  function setTool(t) {
    if (!full && (t === 'hl' || t === 'lasso')) t = 'pen';
    if (t !== 'lasso') clearSelection();
    tool = t;
    paintTools();
  }
  function setColor(i) {
    prefs = writePrefs(tool === 'hl' ? { hlColor: i } : { color: i });
    if (tool !== 'hl') tool = 'pen';
    clearSelection();
    paintTools();
  }
  /** The size button's dot, the slider and its preview: a dot as wide as the line at this zoom, in its color. */
  function paintSize() {
    const hl = tool === 'hl';
    const { min, max, step } = SIZE_RANGE[hl ? 'hl' : 'pen'];
    const w = widthOf(prefs, hl);
    const name = hl ? 'Highlighter size' : 'Pen size';
    sizeBtn.style.setProperty('--ink-dot', `${Math.round(4 + (12 * (w - min)) / (max - min))}px`);
    sizeBtn.setAttribute('aria-label', `${name}: ${w}`);
    sizeBtn.title = sizeBtn.getAttribute('aria-label');
    sizePop.setAttribute('aria-label', name);
    sizeRange.setAttribute('aria-label', name);
    // bounds first: a value outside the old ones would be clamped
    sizeRange.min = String(min);
    sizeRange.max = String(max);
    sizeRange.step = String(step);
    if (sizeRange.valueAsNumber !== w) sizeRange.value = String(w);
    sizeValue.textContent = String(w);
    if (!pop || pop.panel !== sizePop) return;
    const px = clamp((hl ? w : widthAt(w, 0.5)) * (scale || 1), 2, 44);
    sizeDot.style.setProperty('--ink-dot', `${px}px`);
    sizeDot.style.color = colorOf(colorIndex());
    sizeDot.style.opacity = hl ? String(HL_ALPHA) : '';
  }
  /** A size from the slider: shown at once, kept (keep) when the slider lets go. */
  function setWidth(w, keep) {
    if (!(w > 0)) return;
    const patch = tool === 'hl' ? { hlW: w } : { penW: w };
    prefs = keep ? writePrefs(patch) : { ...prefs, ...patch };
    paintSize();
  }
  const setFinger = (on) => {
    prefs = writePrefs({ finger: on });
    paintTools();
  };
  const setSheet = (s) => {
    if (s === sheetOf()) return;
    if (padSheet) {
      padSheet = s;
      changed();
      return;
    }
    prefs = writePrefs({ sheet: s });
    paintTools();
  };
  /** The stylus is near: touches on the pages neither scroll nor draw until it has been gone PALM_MS. */
  let nearTimer = 0;
  function notePen() {
    const now = performance.now();
    if (now - penAt > 100 || !nearTimer) {
      node.classList.add('pen-near');
      clearTimeout(nearTimer);
      nearTimer = setTimeout(() => {
        nearTimer = 0;
        node.classList.remove('pen-near');
      }, PALM_MS);
    }
    penAt = now;
    dropGesture();
    if (!prefs.pen) {
      // the first stylus on this device: from now on a finger scrolls (unless chosen otherwise)
      prefs = writePrefs({ pen: true });
      paintTools();
    }
  }

  // ---- pages ----
  function hasInk() {
    return pages.some((pg) => pg.strokes.length > 0);
  }

  function renderPages() {
    const keep = new Set(pages);
    for (const [pg, v] of views) {
      if (!keep.has(pg)) {
        v.node.remove();
        views.delete(pg);
      }
    }
    pages.forEach((pg, i) => {
      let v = views.get(pg);
      if (!v) {
        const canvas = el('canvas', { class: 'ink-ink', 'aria-hidden': 'true' });
        const remove = el('button', { type: 'button', class: 'ink-btn ink-icon ink-remove', 'aria-label': 'Remove this page', title: 'Remove this page' }, icon('cross'));
        const tag = el('span', { class: 'ink-tag' });
        const bgImg = el('img', { class: 'ink-bg', alt: '', 'aria-hidden': 'true', draggable: 'false', hidden: true });
        const pageNode = el('div', { class: 'ink-page' }, bgImg, canvas, tag, remove);
        v = { node: pageNode, canvas, g: canvas.getContext('2d'), ratio: 1, tag, remove, page: pg, bgImg };
        remove.addEventListener('click', () => removePage(v.page));
        viewOfNode.set(pageNode, v);
        views.set(pg, v);
        dirty.add(pg);
      }
      v.tag.textContent = pages.length > 1 ? `${i + 1} / ${pages.length}` : '';
      v.remove.hidden = pages.length < 2;
      sheets.append(v.node); // in order
    });
    if (sel && !keep.has(sel.page)) clearSelection();
    layout();
    paintTools();
  }

  function sizePage(pg) {
    const v = views.get(pg);
    if (!v || !scale) return;
    const cssW = (right - left) * scale;
    const cssH = pg.h * scale;
    v.node.style.height = `${cssH + edge}px`; // border-box: the canvas gets cssH
    paintBg(v);
    const dpr = window.devicePixelRatio || 1;
    const ratio = Math.min(dpr, Math.sqrt(MAX_PX / Math.max(1, cssW * cssH)));
    const w = Math.max(1, Math.round(cssW * ratio));
    const h = Math.max(1, Math.round(cssH * ratio));
    if (v.canvas.width !== w || v.canvas.height !== h) {
      v.canvas.width = w;
      v.canvas.height = h;
      v.ratio = ratio;
      dirty.add(pg);
    }
  }

  /** A page's picture: the same image at the same units on every device, under the canvas. */
  function paintBg(v) {
    const bg = v.page.bg;
    v.bgImg.hidden = !bg;
    if (!bg) {
      v.bgImg.removeAttribute('src');
      return;
    }
    if (v.bgImg.getAttribute('src') !== bg.src) v.bgImg.src = bg.src;
    v.bgImg.style.left = `${-left * scale}px`;
    v.bgImg.style.width = `${bg.w * scale}px`;
    v.bgImg.style.height = `${bg.h * scale}px`;
  }

  /** In full screen WIDTH units fill the screen's width at 100 %, times the zoom; a widened page pans across. */
  function applyWidth() {
    if (!full) {
      sheets.style.width = '';
      addRow.style.width = '';
      return;
    }
    const cs = getComputedStyle(scroller);
    const inner = scroller.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    sheets.style.width = `${(Math.max(200, inner) * zoom * (right - left)) / WIDTH}px`;
    // the row under the pages stays on screen as they pan across (sticky, as wide as the view)
    addRow.style.width = `${Math.max(200, inner)}px`;
  }

  /** The scale comes from a page's inside (its canvas), borders aside, so ink, input and selection agree. */
  function layout() {
    const was = left;
    [left, right] = spanOf(pages);
    applyWidth();
    const first = views.get(pages[0])?.node;
    const width = first ? first.clientWidth : sheets.clientWidth;
    if (!width) return;
    edge = first ? first.offsetHeight - first.clientHeight : 0;
    const next = width / (right - left);
    const changed = Math.abs(next - scale) > 1e-4 || was !== left;
    scale = next;
    // widened on the left (here or on another device): what was in view stays in view
    if (full && was !== left) scroller.scrollLeft += (was - left) * scale;
    node.style.setProperty('--ink-unit', `${scale}px`);
    node.style.setProperty('--ink-ox', `${-left * scale}px`);
    for (const pg of pages) {
      if (changed) dirty.add(pg);
      sizePage(pg);
    }
    flushDirty();
    placeSelection();
  }

  let colorCache = null;
  function colorOf(c) {
    if (!colorCache) {
      const cs = getComputedStyle(node);
      colorCache = PALETTE.map((col) => cs.getPropertyValue(col.css).trim() || col.print);
    }
    return typeof c === 'string' ? c : colorCache[c] ?? colorCache[0];
  }

  /** Redraws a page; strokes in `skip` (a selection being moved) are left to the live layer. */
  function drawPage(pg) {
    const v = views.get(pg);
    if (!v || !scale) return;
    paintBg(v);
    const { g, canvas, ratio } = v;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    const s = scale * ratio;
    g.setTransform(1, 0, 0, 1, -left * s, 0);
    const skip = active && (active.kind === 'move' || active.kind === 'scale') && active.page === pg ? new Set(sel.strokes) : null;
    for (const stroke of byLayer(pg.strokes)) if (!skip?.has(stroke)) traceStroke(g, stroke, { scale: s, color: colorOf(stroke.c) });
  }

  function flushDirty() {
    for (const pg of dirty) drawPage(pg);
    dirty.clear();
  }

  // ---- selection ----
  function placeSelection() {
    if (!sel || !scale) {
      selBox.hidden = true;
      return;
    }
    const v = views.get(sel.page);
    if (!v) return;
    if (selBox.parentNode !== v.node) v.node.append(selBox);
    let [x0, y0, x1, y1] = sel.box;
    if (active?.kind === 'move') {
      x0 += active.dx;
      x1 += active.dx;
      y0 += active.dy;
      y1 += active.dy;
    } else if (active?.kind === 'scale') {
      x1 = x0 + (x1 - x0) * active.s;
      y1 = y0 + (y1 - y0) * active.s;
    }
    Object.assign(selBox.style, {
      left: `${(x0 - SEL_PAD - left) * scale}px`,
      top: `${(y0 - SEL_PAD) * scale}px`,
      width: `${(x1 - x0 + 2 * SEL_PAD) * scale}px`,
      height: `${(y1 - y0 + 2 * SEL_PAD) * scale}px`,
    });
    // the bar goes under the box when there is no room above it
    selBox.classList.toggle('bar-below', (y0 - SEL_PAD) * scale < 52);
    selBox.hidden = false;
  }

  function select(page, strokes) {
    sel = strokes.length ? { page, strokes, box: unionBox(strokes) } : null;
    placeSelection();
  }

  function clearSelection() {
    if (!sel) return;
    sel = null;
    selBox.hidden = true;
  }

  function inSelection(pg, x, y) {
    if (!sel || sel.page !== pg) return false;
    const [x0, y0, x1, y1] = sel.box;
    return x >= x0 - SEL_PAD && x <= x1 + SEL_PAD && y >= y0 - SEL_PAD && y <= y1 + SEL_PAD;
  }

  function deleteSelection() {
    if (!sel) return;
    const strokes = sel.page.strokes;
    const items = sel.strokes.map((s) => strokes.indexOf(s)).filter((i) => i >= 0).sort((a, b) => b - a).map((i) => [i, strokes[i]]);
    const op = { t: 'erase', page: sel.page, items };
    clearSelection();
    apply(op, false);
    record(op);
  }

  function duplicateSelection() {
    if (!sel) return;
    const page = sel.page;
    const [, , x1, y1] = sel.box;
    const dx = x1 + 24 < right ? 24 : -24;
    const dy = y1 + 24 < page.h ? 24 : -24;
    const copies = sel.strokes.map((s) => ({ id: uid(), c: s.c, w: s.w, ...(s.k === 1 ? { k: 1 } : {}), p: moved(s, { dx, dy }).p }));
    const op = { t: 'add', page, strokes: copies };
    apply(op, false);
    record(op);
    select(page, copies);
  }

  function recolorSelection(c) {
    if (!sel) return;
    const items = sel.strokes.filter((s) => s.c !== c).map((s) => ({ stroke: s, before: snapshot(s), after: { ...snapshot(s), c } }));
    if (!items.length) return;
    const op = { t: 'edit', page: sel.page, items };
    apply(op, false);
    record(op);
  }

  // ---- zoom (full screen) ----
  /** Zooms so the point `local` (px inside the sheets at the current zoom) shows at `at` (px in the scroller). */
  function setZoom(z, local, at) {
    z = clamp(z, ZOOM_MIN, ZOOM_MAX);
    if (!full || Math.abs(z - zoom) < 1e-3) return;
    const r = z / zoom;
    zoom = z;
    fullZoom = z;
    layout();
    scroller.scrollLeft = sheets.offsetLeft + local.x * r - at.x;
    scroller.scrollTop = sheets.offsetTop + local.y * r - at.y;
    paintTools();
  }
  function zoomAround(z, at) {
    setZoom(z, { x: scroller.scrollLeft + at.x - sheets.offsetLeft, y: scroller.scrollTop + at.y - sheets.offsetTop }, at);
  }
  const viewCenter = () => ({ x: scroller.clientWidth / 2, y: scroller.clientHeight / 2 });
  const zoomBy = (f) => zoomAround(zoom * f, viewCenter());
  const zoomTo = (z) => zoomAround(z, viewCenter());

  // ---- full-screen finger gestures: pan with a fling, pinch to zoom, tap two / three fingers to undo / redo ----
  const local = (e) => {
    const r = scroller.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  function stopFling() {
    cancelAnimationFrame(flingId);
    flingId = 0;
  }
  function startPan(e) {
    gesture = { kind: 'pan', id: e.pointerId, last: local(e), t: performance.now(), vx: 0, vy: 0 };
  }
  function movePan(e) {
    const p = local(e);
    const now = performance.now();
    const dt = Math.max(1, now - gesture.t);
    const dx = p.x - gesture.last.x;
    const dy = p.y - gesture.last.y;
    scroller.scrollLeft -= dx;
    scroller.scrollTop -= dy;
    gesture.vx = gesture.vx * 0.7 + (dx / dt) * 0.3;
    gesture.vy = gesture.vy * 0.7 + (dy / dt) * 0.3;
    gesture.last = p;
    gesture.t = now;
  }
  function endPan() {
    let { vx, vy } = gesture;
    if (performance.now() - gesture.t > 80 || Math.hypot(vx, vy) < 0.08) return;
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min(32, now - last);
      last = now;
      scroller.scrollLeft -= vx * dt;
      scroller.scrollTop -= vy * dt;
      const decay = Math.pow(0.996, dt);
      vx *= decay;
      vy *= decay;
      flingId = Math.hypot(vx, vy) > 0.02 ? requestAnimationFrame(step) : 0;
    };
    flingId = requestAnimationFrame(step);
  }
  function startPinch() {
    const two = [...fingers].filter(([, f]) => !f.palm).slice(0, 2);
    const [a, b] = two.map(([, f]) => f);
    const c0 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    gesture = {
      kind: 'pinch',
      ids: two.map(([id]) => id),
      c0,
      d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      z0: zoom,
      k: 1,
      c: c0,
      local: { x: scroller.scrollLeft + c0.x - sheets.offsetLeft, y: scroller.scrollTop + c0.y - sheets.offsetTop },
      off: { x: sheets.offsetLeft - scroller.scrollLeft, y: sheets.offsetTop - scroller.scrollTop },
      t0: performance.now(),
      moved: 0,
      most: fingers.size,
    };
    sheets.style.transformOrigin = '0 0';
  }
  function movePinch() {
    const g = gesture;
    g.most = Math.max(g.most, fingers.size);
    const a = fingers.get(g.ids[0]);
    const b = fingers.get(g.ids[1]);
    if (!a || !b) return;
    const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
    g.k = clamp(g.z0 * (d / g.d0), ZOOM_MIN, ZOOM_MAX) / g.z0;
    g.c = c;
    g.moved = Math.max(g.moved, Math.hypot(c.x - g.c0.x, c.y - g.c0.y), Math.abs(d - g.d0));
    // the content under the first center follows the fingers: a transform until the pinch ends
    const tx = c.x - g.off.x - g.local.x * g.k;
    const ty = c.y - g.off.y - g.local.y * g.k;
    sheets.style.transform = `translate(${tx}px, ${ty}px) scale(${g.k})`;
  }
  function endPinch() {
    const g = gesture;
    sheets.style.transform = '';
    const tap = performance.now() - g.t0 < 300 && g.moved < 14;
    if (tap) {
      haptic(8);
      if (g.most >= 3) redo();
      else undo();
      return;
    }
    if (Math.abs(g.k - 1) < 0.02) {
      // a two-finger pan
      scroller.scrollLeft -= g.c.x - g.c0.x;
      scroller.scrollTop -= g.c.y - g.c0.y;
      return;
    }
    setZoom(g.z0 * g.k, g.local, g.c);
  }
  /**
   * The stylus came near: fingers already on the paper were the palm after all. Their pan or pinch stops where it
   * is (a pinch's transform undone, no zoom), or it would move the paper under the pen while it writes.
   */
  function dropGesture() {
    if (flingId) stopFling();
    if (!gesture) return;
    if (gesture.kind === 'pinch') sheets.style.transform = '';
    gesture = null;
    for (const f of fingers.values()) f.palm = true;
  }

  // ---- input ----
  const pressureOf = (e) => (e.pointerType === 'pen' ? Math.max(0.05, e.pressure || 0.5) : 0.5);
  const isEraseButton = (e) => e.button === 2 || e.button === 5 || (e.buttons & 2) !== 0 || (e.buttons & 32) !== 0;
  // ---- the side button: held, it erases; a double click does what this device chose (the ⋯ menu) ----
  // Learn's app and desktop browsers report it on contact (the eraser end, buttons 32 or 2: isEraseButton). Android
  // WebView without such an app (Obsidian) reports it only as moves at buttons 1 with no pressure and no contact,
  // touching or hovering alike; with hoverButton such moves erase while the button is held (the eraser shows on),
  // which is as close to "erase while held" as the page can see.
  // the triple click waits for a third press only where it can do something
  const watch = buttonWatch({
    triple: () => {
      const bp = buttonPrefs(readButton());
      return bp.triple && bp.double !== 'off';
    },
  });
  /** the button's hold: { before: the tool to go back to, quiet: a double's second press (it does nothing more) } */
  let hold = null;
  /** the erase made with the button's last press, if it let go soon enough to be half a double: { op } */
  let buttonErase = null;
  let pressAt = -Infinity;
  // with the triple click on, a double waits DOUBLE_MS after its second press for a third (watch.settle)
  let settleTimer = 0;
  const settle = (t, force) => {
    if (watch.settle(t, force)) doubleClick();
  };
  const noteButton = (e) => {
    const s = readPen(e, !!active && active.id === e.pointerId && !active.air);
    if (!s) return;
    settle(e.timeStamp, s.contact); // the tip writing: a waiting double is a double
    const ev = watch.feed({ t: e.timeStamp, ...s });
    if (ev === 'release') letGo();
    else if (ev) {
      if (hold) letGo();
      if (ev === 'press') {
        pressAt = e.timeStamp;
        buttonErase = null;
        hold = { before: tool, quiet: false };
        if (hoverButton) setTool('eraser');
      } else {
        // the first press was half of a click: what it erased comes back, and this press (and a third) erases nothing
        if (buttonErase) takeBack(buttonErase.op);
        buttonErase = null;
        if (active?.button) cancelActive();
        hold = { before: tool, quiet: true };
        clearTimeout(settleTimer);
        if (ev === 'double') doubleClick();
        else if (ev === 'triple') tripleClick();
        else settleTimer = setTimeout(() => settle(0, true), DOUBLE_MS);
      }
    }
    if (hoverButton && s.held && hold && !hold.quiet && !(active && !active.air)) airMove(e);
  };
  /** The button let go (or the pen left the paper): its erasing ends, the tool before it comes back. */
  function letGo() {
    const h = hold;
    hold = null;
    if (active?.air) commit();
    if (h && hoverButton && !h.quiet && tool === 'eraser') setTool(h.before);
  }
  /** A move with the button held (hoverButton): erasing along it, on the page under the pen. */
  function airMove(e) {
    const pageNode = e.target.closest?.('.ink-page');
    const v = pageNode ? viewOfNode.get(pageNode) : null;
    if (active?.air && active.page !== v?.page) commit();
    if (!v) return;
    if (active) {
      take(e);
    } else {
      const [x, y] = unitsAt(e, v);
      active = { id: e.pointerId, type: 'pen', page: v.page, view: v, at: [x, y], start: [x, y], kind: 'erase', erased: [], air: true, button: true };
      prepLive(v);
      eraseAt(x, y);
    }
    schedule();
  }
  /** An erase undone without a trace (no redo): the first press of a double click. */
  function takeBack(op) {
    const i = undos.lastIndexOf(op);
    if (i < 0) return;
    undos.splice(i, 1);
    apply(op, true);
    changed();
  }
  /**
   * Two quick presses: the next color or tool of this device's cycle (`mode`: the one chosen), and a word of it near
   * the pen (`named`: the cycle's name before it, after a triple click).
   */
  function doubleClick(mode = buttonPrefs(readButton()).double, named = false) {
    const bp = buttonPrefs(readButton());
    if (mode === 'colors') {
      if (tool !== 'pen' && tool !== 'hl') setTool('pen');
      const c = nextInCycle(bp.colors, colorIndex());
      setColor(c);
      flash(named ? `Colors \u00b7 ${PALETTE[c].name}` : PALETTE[c].name, { color: c });
    } else if (mode === 'tools') {
      const list = bp.tools.filter((t) => full || t === 'pen' || t === 'eraser');
      if (!list.length) return;
      const t = nextInCycle(list, tool);
      setTool(t);
      flash(named ? `Tools \u00b7 ${TOOL_NAMES[t]}` : TOOL_NAMES[t], { icon: t === 'hl' ? 'highlighter' : t });
    }
  }
  /** Three quick presses (the triple click on): the double click cycles the other of colors and tools, from now on. */
  function tripleClick() {
    const bp = buttonPrefs(readButton());
    if (!bp.triple || bp.double === 'off') return;
    const mode = bp.double === 'colors' ? 'tools' : 'colors';
    setButton({ double: mode });
    doubleClick(mode, true);
  }
  // where the canvas shows now, not at pointerdown: the paper may scroll or zoom under a stroke
  const unitsAt = (ev, v, rect = v.canvas.getBoundingClientRect()) => toUnits(ev.clientX, ev.clientY, rect, v.page.h, right - left, left);

  function onDown(e) {
    if (destroyed || e.target.closest(CONTROLS)) return;
    stopFling();
    const type = e.pointerType;
    const pageNode = e.target.closest('.ink-page');
    const v = pageNode ? viewOfNode.get(pageNode) : null;
    if (type === 'pen') {
      notePen();
      penXY = [e.clientX, e.clientY];
      if (active?.air) commit(); // a real contact: the button is up
      noteButton(e);
      // a double click's second press, made touching: it neither erases nor draws
      if (hold?.quiet && isEraseButton(e)) return;
    }
    if (type === 'touch') {
      fingers.set(e.pointerId, local(e));
      if (full) {
        e.preventDefault();
        try {
          scroller.setPointerCapture(e.pointerId);
        } catch {}
        if (palm() || active?.type === 'pen') {
          fingers.get(e.pointerId).palm = true;
          return;
        }
        const real = [...fingers.values()].filter((f) => !f.palm).length;
        if (real >= 2) {
          if (active?.type === 'touch') cancelActive();
          if (gesture?.kind !== 'pinch') startPinch();
          else gesture.most = Math.max(gesture.most, real);
          return;
        }
        if (gesture) return;
        if (!fingerDraws() || !v) {
          startPan(e);
          return;
        }
      } else {
        if (active) {
          // a second finger while a finger draws: it was a gesture, not writing
          if (active.type === 'touch') cancelActive();
          return;
        }
        if (!fingerDraws() || palm() || !v) return;
      }
    }
    if (active || !v) return;
    if (type === 'mouse' && e.button !== 0 && e.button !== 2) return;
    e.preventDefault();
    // keys (undo, Escape) go to the paper; a text box loses focus, so the keyboard steps aside
    node.focus({ preventScroll: true });
    try {
      scroller.setPointerCapture(e.pointerId);
    } catch {}
    const [x, y] = unitsAt(e, v);
    const byButton = isEraseButton(e);
    const erase = tool === 'eraser' || byButton;
    const base = { id: e.pointerId, type, page: v.page, view: v, at: [x, y], start: [x, y], button: byButton && type === 'pen' };
    if (!erase && sel) {
      if (e.target.closest('.ink-sel-handle') && sel.page === v.page) {
        active = { ...base, kind: 'scale', s: 1 };
        dirty.add(v.page);
        prepLive(v);
        schedule();
        return;
      }
      if (inSelection(v.page, x, y)) {
        active = { ...base, kind: 'move', dx: 0, dy: 0 };
        dirty.add(v.page);
        prepLive(v);
        schedule();
        return;
      }
      // outside it: let go, and the tool starts at once (a new lasso, ink)
      clearSelection();
    }
    if (!erase && tool === 'lasso') {
      active = { ...base, kind: 'lasso', poly: [[x, y]] };
    } else if (erase) {
      active = { ...base, kind: 'erase', erased: [] };
      eraseAt(x, y);
    } else {
      const hl = tool === 'hl';
      // its id is final: drafts (onDraft) and the finished stroke are the same stroke to other devices
      const stroke = { id: uid(), c: colorIndex(), w: widthOf(prefs, hl), p: [], ...(hl ? { k: 1 } : {}) };
      const a = { ...base, kind: 'ink', stroke, predicted: [], pressure: pressureOf(e), shape: null };
      a.hold = holdWatch({ onHold: () => snap(a) });
      a.hold.move(e.clientX, e.clientY);
      active = a;
      addPoint(stroke, x, y, a.pressure);
    }
    prepLive(v);
    schedule();
  }

  function prepLive(v) {
    if (live.parentNode !== v.node) v.node.append(live);
    if (live.width !== v.canvas.width || live.height !== v.canvas.height) {
      live.width = v.canvas.width;
      live.height = v.canvas.height;
    }
  }

  /** The pen held still at the end of a stroke: the stroke becomes its shape, if it is one (shapes.js). */
  function snap(a) {
    if (active !== a || a.shape) return;
    const shape = recognize(a.stroke.p, { shapes, near: a.page.strokes });
    if (!shape) return;
    const p = a.stroke.p;
    let sum = 0;
    for (let i = 2; i < p.length; i += 3) sum += p[i];
    a.shapePr = Math.round((sum / (p.length / 3)) * 100) / 100;
    a.freehand = snapshot(a.stroke);
    a.shape = shape;
    a.anchor = a.at; // from here the shape turns and scales so that this point stays under the pen
    a.stroke.p = strokePoints(shape.xy, a.shapePr);
    a.stroke.box = null;
    a.predicted = [];
    a.cue = { at: performance.now(), still: matchMedia('(prefers-reduced-motion: reduce)').matches };
    haptic(10);
    draftSoon();
    schedule();
  }

  // ---- drafts: the stroke being drawn, for other devices (onDraft) ----
  function draftSoon() {
    if (drafts.size && !draftTimer) draftTimer = setTimeout(sendDraft, DRAFT_MS);
  }
  function sendDraft() {
    draftTimer = 0;
    const a = active;
    if (a?.kind !== 'ink' || !a.stroke.p.length) return;
    a.drafted = true;
    for (const fn of drafts) fn({ page: a.page.id, stroke: a.stroke });
  }
  /** The stroke is done (kept: onChange tells of it) or abandoned (its drafts are taken back). */
  function endDraft(a, kept) {
    clearTimeout(draftTimer);
    draftTimer = 0;
    if (!kept && a.drafted) for (const fn of drafts) fn({ cancel: a.stroke.id });
  }

  function take(e) {
    const a = active;
    const rect = a.view.canvas.getBoundingClientRect();
    const list = (typeof e.getCoalescedEvents === 'function' && e.getCoalescedEvents()) || [];
    for (const ev of list.length ? list : [e]) {
      const [x, y] = unitsAt(ev, a.view, rect);
      a.at = [x, y];
      if (a.kind === 'erase') eraseAt(x, y);
      else if (a.kind === 'lasso') {
        const last = a.poly[a.poly.length - 1];
        if (Math.hypot(x - last[0], y - last[1]) * scale > 3) a.poly.push([x, y]);
      } else if (a.kind === 'ink' && !a.shape) {
        // a light low-pass on pressure: the line swells and thins smoothly
        a.pressure += (pressureOf(ev) - a.pressure) * 0.6;
        addPoint(a.stroke, x, y, a.pressure);
      }
    }
    if (a.kind === 'ink' && a.shape) {
      a.stroke.p = strokePoints(follow(a.shape, a.anchor, a.at).xy, a.shapePr);
      a.stroke.box = null;
    } else if (a.kind === 'ink') {
      a.hold.move(e.clientX, e.clientY);
      const predicted = (typeof e.getPredictedEvents === 'function' && e.getPredictedEvents()) || [];
      a.predicted = predicted.slice(0, 3).map((ev) => unitsAt(ev, a.view, rect));
    }
    if (a.kind === 'ink') {
      draftSoon();
    } else if (a.kind === 'move') {
      const [x0, y0, x1, y1] = sel.box;
      a.dx = clamp(a.at[0] - a.start[0], left - x0, right - x1);
      a.dy = clamp(a.at[1] - a.start[1], -y0, MAX_H - y1);
      placeSelection();
    } else if (a.kind === 'scale') {
      const [x0, y0, x1, y1] = sel.box;
      const w = Math.max(1, x1 - x0);
      const h = Math.max(1, y1 - y0);
      const s = Math.max((a.at[0] - x0) / w, (a.at[1] - y0) / h);
      a.s = clamp(s, 0.2, Math.min((right - x0) / w, (MAX_H - y0) / h, 5));
      placeSelection();
    }
  }

  function eraseAt(x, y) {
    const a = active;
    const strokes = a.page.strokes;
    const r = ERASER_PX / scale;
    for (let i = strokes.length - 1; i >= 0; i--) {
      if (hitStroke(strokes[i], x, y, r)) {
        a.erased.push([i, strokes[i]]);
        strokes.splice(i, 1);
        dirty.add(a.page);
      }
    }
  }

  function onMove(e) {
    if (e.pointerType === 'pen') {
      notePen();
      penXY = [e.clientX, e.clientY];
      noteButton(e);
      if (active?.air) return;
    }
    const f = fingers.get(e.pointerId);
    if (f) {
      const p = local(e);
      f.x = p.x;
      f.y = p.y;
    }
    if (gesture && f && !f.palm) {
      if (gesture.kind === 'pinch') movePinch();
      else if (gesture.kind === 'pan' && gesture.id === e.pointerId) movePan(e);
      return;
    }
    if (!active || e.pointerId !== active.id) return;
    take(e);
    schedule();
  }

  function onUp(e) {
    const f = fingers.get(e.pointerId);
    fingers.delete(e.pointerId);
    if (gesture && f) {
      if (gesture.kind === 'pinch' && gesture.ids.includes(e.pointerId)) {
        endPinch();
        gesture = { kind: 'done' };
      } else if (gesture.kind === 'pan' && gesture.id === e.pointerId) {
        endPan();
        gesture = null;
      }
      if (![...fingers.values()].some((x) => !x.palm)) gesture = null;
      return;
    }
    if (e.pointerType === 'pen') noteButton(e);
    if (!active || e.pointerId !== active.id || active.air) return;
    if (e.type === 'pointerup') take(e);
    commit();
  }
  /** The pen left the paper: the button's hold ends with it (it may come back without the button). */
  function onLeave(e) {
    if (e.pointerType !== 'pen' || (active && !active.air)) return;
    settle(0, true);
    watch.reset();
    if (hold) letGo();
  }

  function cancelActive() {
    const a = active;
    if (!a) return;
    active = null;
    a.hold?.stop();
    if (a.kind === 'ink') endDraft(a, false);
    // put back anything erased by the abandoned gesture
    if (a.kind === 'erase') for (const [i, s] of a.erased.reverse()) a.page.strokes.splice(i, 0, s);
    dirty.add(a.page);
    placeSelection();
    clearLive();
    schedule();
  }

  /** The first page's picture (setBackground): the page grows to leave `materialRoom` under it. A change. */
  function setBackground(bg) {
    const first = pages[0];
    if (!first) return;
    const next = readBg(bg);
    if (next) first.bg = next;
    else delete first.bg;
    if (next) first.h = Math.max(first.h, roomFor(next.h, materialRoom));
    dirty.add(first);
    renderPages();
    changed();
  }

  /** Each page's picture as a loaded image (images({ material })), or none where it can't be read. */
  async function bgImages() {
    const out = new Map();
    await Promise.all(pages.map(async (pg, i) => {
      if (!pg.bg) return;
      try {
        const img = new Image();
        img.src = pg.bg.src;
        await img.decode();
        out.set(i, { img, w: pg.bg.w, h: pg.bg.h });
      } catch {}
    }));
    return out;
  }

  function growFor(page, bottom) {
    if (bottom > page.h - GROW_AT && page.h < MAX_H) {
      page.h = Math.min(MAX_H, Math.max(page.h + GROW_H, Math.ceil((bottom + GROW_AT) / 40) * 40));
      sizePage(page);
    }
  }

  function commit() {
    const a = active;
    active = null;
    if (!a) return;
    a.hold?.stop();
    if (a.kind === 'erase') {
      if (a.erased.length) {
        const op = { t: 'erase', page: a.page, items: a.erased };
        record(op);
        if (a.button && performance.now() - pressAt < DOUBLE_MS) buttonErase = { op };
      }
    } else if (a.kind === 'ink') {
      endDraft(a, a.stroke.p.length > 0);
      if (a.stroke.p.length) {
        // a draft of this stroke may have come back (a whole document adopted mid-stroke): this one replaces it
        const n = a.page.strokes.length;
        if (a.drafted) a.page.strokes = a.page.strokes.filter((s) => s.id !== a.stroke.id);
        if (a.page.strokes.length !== n) dirty.add(a.page);
        a.page.strokes.push(a.stroke);
        if (a.stroke.k === 1) dirty.add(a.page); // under the ink: redraw the page
        else drawStrokeOn(a.page, a.stroke);
        if (a.freehand) {
          // a shape is two steps: drawn, then snapped; one undo brings back the stroke as drawn, the next removes it
          undos.push({ t: 'add', page: a.page, strokes: [a.stroke] });
          record({ t: 'edit', page: a.page, items: [{ stroke: a.stroke, before: a.freehand, after: snapshot(a.stroke) }] });
        } else record({ t: 'add', page: a.page, strokes: [a.stroke] });
        growFor(a.page, strokeBox(a.stroke)[3]);
      }
    } else if (a.kind === 'lasso') {
      select(a.page, inLasso(a.page.strokes, a.poly));
    } else if (a.kind === 'move' || a.kind === 'scale') {
      const t = a.kind === 'move' ? { dx: a.dx, dy: a.dy } : { s: a.s, ox: sel.box[0], oy: sel.box[1] };
      dirty.add(a.page);
      if (a.kind === 'move' ? a.dx || a.dy : Math.abs(a.s - 1) > 1e-3) {
        const items = sel.strokes.map((s) => ({ stroke: s, before: snapshot(s), after: { ...snapshot(s), ...moved(s, t) } }));
        const op = { t: 'edit', page: a.page, items };
        apply(op, false);
        record(op);
        sel.box = unionBox(sel.strokes);
        growFor(a.page, sel.box[3]);
      }
      placeSelection();
    }
    if (a.type === 'pen') notePen();
    clearLive();
    schedule();
  }

  function drawStrokeOn(pg, stroke) {
    const v = views.get(pg);
    if (!v || dirty.has(pg)) return;
    v.g.setTransform(1, 0, 0, 1, -left * scale * v.ratio, 0);
    traceStroke(v.g, stroke, { scale: scale * v.ratio, color: colorOf(stroke.c) });
  }

  function clearLive() {
    liveG.setTransform(1, 0, 0, 1, 0, 0);
    liveG.clearRect(0, 0, live.width, live.height);
  }

  let frameId = 0;
  function schedule() {
    if (!frameId) frameId = requestAnimationFrame(frame);
  }

  function frame() {
    frameId = 0;
    flushDirty();
    const a = active;
    if (!a) return;
    clearLive();
    const s = scale * a.view.ratio;
    liveG.setTransform(1, 0, 0, 1, -left * s, 0);
    const accent = getComputedStyle(node).getPropertyValue('--ink-accent').trim() || '#1f6c9f';
    if (a.kind === 'erase') {
      liveG.strokeStyle = colorOf(0);
      liveG.globalAlpha = 0.45;
      liveG.lineWidth = 1.5;
      liveG.beginPath();
      liveG.arc(a.at[0] * s, a.at[1] * s, ERASER_PX * a.view.ratio, 0, Math.PI * 2);
      liveG.stroke();
      liveG.globalAlpha = 1;
    } else if (a.kind === 'lasso') {
      liveG.strokeStyle = accent;
      liveG.lineWidth = 1.5 * a.view.ratio;
      liveG.setLineDash([6 * a.view.ratio, 5 * a.view.ratio]);
      liveG.fillStyle = accent;
      liveG.beginPath();
      a.poly.forEach(([x, y], i) => (i ? liveG.lineTo(x * s, y * s) : liveG.moveTo(x * s, y * s)));
      liveG.closePath();
      liveG.globalAlpha = 0.06;
      liveG.fill();
      liveG.globalAlpha = 1;
      liveG.stroke();
      liveG.setLineDash([]);
    } else if (a.kind === 'move' || a.kind === 'scale') {
      const t = a.kind === 'move' ? { dx: a.dx, dy: a.dy } : { s: a.s, ox: sel.box[0], oy: sel.box[1] };
      for (const stroke of byLayer(sel.strokes)) traceStroke(liveG, { ...stroke, ...moved(stroke, t) }, { scale: s, color: colorOf(stroke.c) });
    } else {
      const color = colorOf(a.stroke.c);
      if (a.cue) {
        // the snap's glow: a wider line in the accent under the shape, fading (held, with reduced motion)
        const t = (performance.now() - a.cue.at) / CUE_MS;
        if (t < 1) {
          // 8 px wider than the line (the glow is drawn as ink: its width is w × the pressure's share, widthAt)
          const k = widthAt(1, a.shapePr);
          const line = a.stroke.k === 1 ? a.stroke.w : a.stroke.w * k;
          liveG.globalAlpha = 0.3 * (a.cue.still ? 1 : 1 - t);
          traceStroke(liveG, { p: a.stroke.p, w: (line + 8 / scale) / k }, { scale: s, color: accent });
          liveG.globalAlpha = 1;
          schedule();
        } else a.cue = null;
      }
      traceStroke(liveG, a.stroke, { scale: s, color });
      const p = a.stroke.p;
      if (a.predicted.length && p.length && !a.shape) {
        const tail = { w: a.stroke.w, k: a.stroke.k, p: [p[p.length - 3], p[p.length - 2], p[p.length - 1]] };
        for (const [x, y] of a.predicted) tail.p.push(x, y, p[p.length - 1]);
        traceStroke(liveG, tail, { scale: s, color });
      }
    }
  }

  // ---- history ----
  function record(op) {
    undos.push(op);
    while (undos.length > 300) undos.shift();
    redos.length = 0;
    changed();
  }

  function apply(op, back) {
    switch (op.t) {
      case 'add':
        // (a stroke another device removed meanwhile is simply not there any more)
        if (back) op.page.strokes = op.page.strokes.filter((s) => !op.strokes.includes(s));
        else op.page.strokes.push(...op.strokes);
        dirty.add(op.page);
        break;
      case 'erase':
        if (back) for (const [i, s] of [...op.items].reverse()) op.page.strokes.splice(Math.min(i, op.page.strokes.length), 0, s);
        else op.page.strokes = op.page.strokes.filter((s) => !op.items.some(([, x]) => x === s));
        dirty.add(op.page);
        break;
      case 'edit':
        for (const it of op.items) {
          Object.assign(it.stroke, back ? it.before : it.after);
          it.stroke.p = (back ? it.before : it.after).p.slice();
          it.stroke.box = null;
        }
        dirty.add(op.page);
        break;
      case 'clear':
        pages = back ? op.before : op.after;
        pages.forEach((pg) => dirty.add(pg));
        renderPages();
        break;
      case 'addPage':
        if (back) pages.splice(op.index, 1);
        else pages.splice(op.index, 0, op.page);
        renderPages();
        break;
      case 'removePage':
        if (back) pages.splice(op.index, 0, op.page);
        else pages.splice(op.index, 1);
        renderPages();
        break;
      case 'extent':
        op.pages.forEach((pg, i) => {
          delete pg.x;
          delete pg.w;
          Object.assign(pg, back ? op.before[i] : op.after[i]);
          dirty.add(pg);
        });
        renderPages();
        break;
    }
  }

  function undo() {
    if (active) return;
    const op = undos.pop();
    if (!op) return;
    clearSelection();
    apply(op, true);
    redos.push(op);
    changed();
  }

  function redo() {
    if (active) return;
    const op = redos.pop();
    if (!op) return;
    clearSelection();
    apply(op, false);
    undos.push(op);
    changed();
  }

  function clearAll() {
    if (active || (!hasInk() && pages.length < 2)) return;
    clearSelection();
    // the first page's picture stays: it is the problem, not the writing
    const bg = pages[0]?.bg;
    const op = { t: 'clear', before: pages, after: [{ ...(bg ? { ...blankPage(roomFor(bg.h, materialRoom)), bg } : blankPage()), ...across() }] };
    apply(op, false);
    record(op);
  }

  /** The pages' extent across as a page's x / w: what a new page gets, so every page stays as wide. */
  const across = () => {
    const [l, r] = spanOf(pages);
    return readExtent({ x: l, w: r - l });
  };

  /** The pages grow sideways by WIDEN units on one side (all of them, so they stay as wide); undoable. */
  function widen(side) {
    if (active) return;
    const [l, r] = spanOf(pages);
    if (r - l + WIDEN > MAX_W) {
      flash('As wide as a page gets');
      return;
    }
    const after = readExtent({ x: side === 'left' ? l - WIDEN : l, w: r - l + WIDEN });
    const op = { t: 'extent', pages: pages.slice(), before: pages.map((pg) => readExtent(pg)), after: pages.map(() => after) };
    clearSelection();
    apply(op, false);
    record(op);
    // the new paper comes into view (widening on the left already kept the old view where it was)
    requestAnimationFrame(() => scroller.scrollTo({ left: side === 'left' ? 0 : scroller.scrollWidth, behavior: 'smooth' }));
  }

  function addPage() {
    const op = { t: 'addPage', index: pages.length, page: { ...blankPage(), ...across() } };
    apply(op, false);
    record(op);
    requestAnimationFrame(() => views.get(op.page)?.node.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  }

  function removePage(pg) {
    const index = pages.indexOf(pg);
    if (index < 0 || pages.length < 2 || active) return;
    const op = { t: 'removePage', index, page: pg };
    apply(op, false);
    record(op);
  }

  // ---- telling the host ----
  function changed(remote = false) {
    version++;
    paintTools();
    schedule();
    for (const fn of listeners) fn({ remote });
  }

  // ---- full screen ----
  const onPop = () => {
    if (full) setFull(false, { fromHistory: true });
  };
  let overflowBefore = '';
  function setFull(on, { fromHistory = false } = {}) {
    if (on === full) return;
    closePop(false);
    setBrief(false);
    if (active) cancelActive();
    stopFling();
    gesture = null;
    fingers.clear();
    full = on;
    if (on) {
      node.replaceWith(marker);
      if (fullHost) fullHost.append(node);
      else {
        document.body.append(node);
        overflowBefore = document.documentElement.style.overflow;
        document.documentElement.style.overflow = 'hidden';
      }
      // Back (a phone's, a browser's) leaves full screen instead of the page
      if (useHistory) {
        history.pushState({ inkPad: true }, '');
        addEventListener('popstate', onPop);
      }
      zoom = fullZoom;
    } else {
      removeEventListener('popstate', onPop);
      if (useHistory && !fromHistory && history.state?.inkPad) history.back();
      if (!fullHost) document.documentElement.style.overflow = overflowBefore;
      if (marker.parentNode) marker.replaceWith(node);
      else node.remove();
      zoom = 1;
      if (tool === 'hl' || tool === 'lasso') tool = 'pen';
      clearSelection();
    }
    node.classList.toggle('is-full', on);
    if (head) head.hidden = !on;
    layout();
    paintTools();
    requestAnimationFrame(() => {
      layout();
      (on ? doneBtn : fullBtn).focus({ preventScroll: true });
    });
    onFull?.(on);
  }

  // ---- events ----
  // inline, the stylus never scrolls the page, nor does a finger that draws or a palm beside the stylus; in full
  // screen the paper handles every touch itself (pan, pinch)
  // A touch the paper takes doesn't reach the host either: an app's own touch gestures (Obsidian opens its side
  // panels on a sideways swipe) would otherwise act on every stroke.
  // Touches on controls (the selection's bar, a page's remove button) are left alone: cancelling them cancels the
  // click a tap makes.
  const claimed = new Set();
  const onTouchStart = (e) => {
    if (e.target.closest?.(CONTROLS)) return;
    let claim = full;
    if (!full && e.target.closest?.('.ink-page')) {
      const stylus = [...e.changedTouches].some((t) => t.touchType === 'stylus') || active?.type === 'pen';
      claim = stylus || fingerDraws() || palm();
    }
    if (!claim) return;
    e.preventDefault();
    e.stopPropagation();
    for (const t of e.changedTouches) claimed.add(t.identifier);
  };
  const onTouchRest = (e) => {
    const mine = [...e.changedTouches].some((t) => claimed.has(t.identifier)) || (full && !e.target.closest?.(CONTROLS));
    if (e.type !== 'touchmove') for (const t of e.changedTouches) claimed.delete(t.identifier);
    if (!mine) return;
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
  };
  const onWheel = (e) => {
    if (!full || !(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    stopFling();
    zoomAround(zoom * Math.exp(-e.deltaY * 0.0025), local(e));
  };
  const onHover = (e) => {
    if (e.pointerType === 'pen') notePen();
  };
  const TOOL_KEYS = { p: 'pen', h: 'hl', e: 'eraser', l: 'lasso' };
  const onKey = (e) => {
    // typing in a field of the header (a host's answer box): the letters and digits are the field's, not shortcuts
    if (e.target.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) {
      if (full) e.stopPropagation();
      return;
    }
    const wasFull = full;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    let used = true;
    if (k === 'Escape' && pop) closePop(true);
    else if (k === 'Escape' && briefOpen) {
      setBrief(false);
      brief.focus({ preventScroll: true });
    } else if (mod && (k === 'z' || k === 'Z')) {
      if (e.shiftKey) redo();
      else undo();
    } else if (mod && (k === 'y' || k === 'Y')) redo();
    else if ((k === 'Delete' || k === 'Backspace') && sel) deleteSelection();
    else if (k === 'Escape' && sel) clearSelection();
    else if (k === 'Escape' && full) setFull(false);
    else if (full && !mod && !e.altKey && TOOL_KEYS[k.toLowerCase()]) setTool(TOOL_KEYS[k.toLowerCase()]);
    else if (full && !mod && (k === '+' || k === '=')) zoomBy(1.25);
    else if (full && !mod && (k === '-' || k === '_')) zoomBy(1 / 1.25);
    else if (full && !mod && k === '0') zoomTo(1);
    else used = false;
    if (used) e.preventDefault();
    // full screen covers the page: its shortcuts (arrows, space) stay out
    if (wasFull || used) e.stopPropagation();
  };
  const onScheme = () => {
    colorCache = null;
    pages.forEach((pg) => dirty.add(pg));
    schedule();
  };
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  scroller.addEventListener('touchstart', onTouchStart, { passive: false });
  for (const type of ['touchmove', 'touchend', 'touchcancel']) scroller.addEventListener(type, onTouchRest, { passive: false });
  scroller.addEventListener('wheel', onWheel, { passive: false });
  scroller.addEventListener('pointerdown', onDown);
  scroller.addEventListener('pointermove', onMove);
  scroller.addEventListener('pointerover', onHover);
  scroller.addEventListener('pointerup', onUp);
  scroller.addEventListener('pointercancel', onUp);
  scroller.addEventListener('pointerleave', onLeave);
  scroller.addEventListener('contextmenu', (e) => e.target.closest('.ink-page') && e.preventDefault());
  // the side button held a while fires a contextmenu, aimed anywhere (even at 0, 0): near the pen it means nothing
  const onContextMenu = (e) => {
    if (node.classList.contains('pen-near')) e.preventDefault();
  };
  document.addEventListener('contextmenu', onContextMenu, true);
  node.addEventListener('keydown', onKey);
  scheme.addEventListener('change', onScheme);
  const watcher = new ResizeObserver(() => layout());
  watcher.observe(scroller);

  renderPages();

  /** After pages changed under the pad (loaded, or from another device): views, selection and history follow. */
  function replaced({ keepActive = false } = {}) {
    if (active && !keepActive) cancelActive();
    if (sel && (!pages.includes(sel.page) || sel.strokes.some((s) => !sel.page.strokes.includes(s)))) clearSelection();
    pages.forEach((pg) => dirty.add(pg));
    renderPages();
  }

  return {
    node,
    get pages() {
      return pages;
    },
    get hasInk() {
      return hasInk();
    },
    get version() {
      return version;
    },
    async images({ max = 6, material: withMaterial = false } = {}) {
      let mats = withMaterial ? await bgImages() : new Map();
      const plan = imagePlan(pages, { maxImages: max, extra: [...mats].map(([page, m]) => ({ page, box: [0, 0, m.w, m.h] })) });
      const blobs = [];
      for (const tile of plan.tiles) {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.ceil(tile.w * plan.scale));
        canvas.height = Math.max(1, Math.ceil(tile.h * plan.scale));
        const g = canvas.getContext('2d');
        const paint = (withMat) => {
          g.fillStyle = '#ffffff';
          g.fillRect(0, 0, canvas.width, canvas.height);
          const mat = withMat && mats.get(tile.page);
          if (mat && tile.y < mat.h) g.drawImage(mat.img, -tile.x * plan.scale, -tile.y * plan.scale, mat.w * plan.scale, mat.h * plan.scale);
          for (const stroke of byLayer(pages[tile.page].strokes)) {
            const b = strokeBox(stroke);
            if (b[3] < tile.y || b[1] > tile.y + tile.h) continue;
            traceStroke(g, stroke, { scale: plan.scale, x: tile.x, y: tile.y, color: printColor(stroke.c) });
          }
        };
        const png = () => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        paint(mats.size > 0);
        let blob;
        try {
          blob = await png();
        } catch {
          // the browser wouldn't let a picture out (a tainted canvas, an http picture): ink alone, from here on
          mats = new Map();
          paint(false);
          blob = await png();
        }
        if (blob) blobs.push(blob);
      }
      return { blobs, dropped: plan.dropped };
    },
    svg: () => toSVG(pages),
    setFull: (on) => setFull(!!on),
    setPages(next) {
      pages = next?.length ? next : parse('');
      undos.length = 0;
      redos.length = 0;
      replaced();
      changed(true);
    },
    applyRemote(ops) {
      if (!ops?.length) return;
      // the stroke being drawn stays; it lands after the remote change
      const drawing = active;
      active = null;
      applyOps(pages, ops);
      active = drawing;
      if (active && !pages.includes(active.page)) cancelActive();
      replaced({ keepActive: true });
      changed(true);
    },
    clear() {
      if (active) cancelActive();
      clearSelection();
      // the picture stays: it is the problem, not the writing
      const bg = pages[0]?.bg;
      pages = [bg ? { ...blankPage(roomFor(bg.h, materialRoom)), bg } : blankPage()];
      undos.length = 0;
      redos.length = 0;
      renderPages();
      changed();
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    onDraft(fn) {
      drafts.add(fn);
      return () => drafts.delete(fn);
    },
    /** Reads the ink colors again (the host's theme changed without the system's color scheme changing). */
    restyle: onScheme,
    get sheet() {
      return sheetOf();
    },
    get background() {
      return pages[0]?.bg ?? null;
    },
    setBackground,
    destroy() {
      if (destroyed) return;
      if (full) setFull(false);
      destroyed = true;
      closePop(false);
      setBrief(false);
      cancelAnimationFrame(frameId);
      stopFling();
      clearTimeout(nearTimer);
      clearTimeout(draftTimer);
      clearTimeout(flashTimer);
      clearTimeout(settleTimer);
      active?.hold?.stop();
      watcher.disconnect();
      scheme.removeEventListener('change', onScheme);
      document.removeEventListener('contextmenu', onContextMenu, true);
      listeners.clear();
      drafts.clear();
    },
  };
}
