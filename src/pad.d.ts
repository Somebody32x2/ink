import type { Background } from './model';
import type { Page, Stroke } from './model.js';
import type { Op } from './ops.js';

export interface Pad {
  /** toolbar + pages + 'Add a page' */
  readonly node: HTMLElement;
  /** the live pages (read; change them only through the pad) */
  readonly pages: Page[];
  readonly hasInk: boolean;
  /** bumped on every change */
  readonly version: number;
  /** the paper shown */
  readonly sheet: Sheet;
  /** reads the ink colors again (a host's own theme switch; the system's light/dark is followed already) */
  /** the first page's picture, or null */
  readonly background: Background | null;
  /** the first page's picture under the ink (a change, synced; null removes it); the page grows to leave `room` */
  setBackground(bg: Background | null): void;
  restyle(): void;
  onChange(fn: (e: { remote: boolean }) => void): () => void;
  /**
   * While a stroke is drawn: the stroke so far every ~120 ms (its id is the finished stroke's; read it at once, don't
   * keep it), or a cancel when a stroke that had drafts is abandoned. The finished stroke comes through onChange.
   */
  onDraft(fn: (d: Draft) => void): () => void;
  setPages(pages: Page[]): void;
  applyRemote(ops: Op[]): void;
  /** material: true draws each page's picture under the ink too */
  images(opts?: { max?: number; material?: boolean }): Promise<{ blobs: Blob[]; dropped: number }>;
  svg(): string;
  setFull(on: boolean): void;
  clear(): void;
  destroy(): void;
}

export interface PadOptions {
  pages?: Page[] | null;
  /** accessible name */
  label?: string;
  /** shown above the pages in full screen (in the toolbar's row with chrome 'compact') */
  header?: string | Node | null;
  /** localStorage key for this device's choices */
  prefsKey?: string;
  /** localStorage key for this device's side button choices (ButtonPrefs), shared by the pads naming it (default 'ink.button') */
  buttonKey?: string;
  onFull?: ((on: boolean) => void) | null;
  /** full screen adds a history entry so Back leaves it (default true) */
  history?: boolean;
  /** the pad's own paper, kept with the document (a change of it is a change); default: the device's choice */
  sheet?: Sheet | null;
  /** an element full screen fills instead of the window (style `.ink.is-full` there with position: absolute) */
  fullHost?: HTMLElement | null;
  /**
   * The stylus side button held erases along the pen's moves, touching or hovering, and the eraser shows on until it
   * lets go: for Android WebView hosts without an app of their own, which report a held button only as moves at
   * buttons 1 with no pressure (touching and hovering alike).
   */
  hoverButton?: boolean;
  /**
   * Full screen's chrome. 'full' (default): a row with the header and Done above the toolbar. 'compact': one row,
   * the header as a slim line at the toolbar's start (a tap opens the whole of it) and Done at its end.
   */
  chrome?: 'full' | 'compact';
  /** units left to write under a page's picture (default 480) */
  room?: number;
  /**
   * A stroke held still at its end becomes the shape it was drawn as: a line, circle, ellipse, rectangle, triangle or
   * four-sided figure (shapes.js), following the pen until it lifts; one undo brings back the stroke as drawn.
   * Default true; false keeps only the straight line, from any stroke held still.
   */
  shapes?: boolean;
}

export type Sheet = 'grid' | 'lines' | 'dots' | 'plain';

/** The stroke being drawn (page: its page's id), or a stroke abandoned after drafts of it went out. */
export type Draft = { page: string; stroke: Stroke; cancel?: undefined } | { cancel: string; page?: undefined; stroke?: undefined };

/** This device's choices, stored as JSON under `prefsKey`. */
export interface PadPrefs {
  /** a stylus has drawn here */
  pen?: boolean;
  /** a finger draws (default: until a stylus is seen) */
  finger?: boolean;
  /** palette indices */
  color?: number;
  hlColor?: number;
  /** the pen's size and the highlighter's width, in units (SIZE_RANGE) */
  penW?: number;
  hlW?: number;
  /** older prefs: an index into model.js SIZES / HL_SIZES, read when penW / hlW are missing */
  size?: number;
  hlSize?: number;
  sheet?: Sheet;
}

/** This device's side button choices, stored as JSON under `buttonKey`. */
export interface ButtonPrefs {
  /** what a double click does */
  double: 'colors' | 'tools' | 'off';
  /** the colors cycled (palette indices, in toolbar order, at least two) */
  colors: number[];
  /** the tools cycled (in toolbar order, at least two; in place only pen and eraser) */
  tools: Tool[];
  /** a triple click switches `double` between 'colors' and 'tools' and moves on once (default false) */
  triple: boolean;
}
export type Tool = 'pen' | 'hl' | 'eraser' | 'lasso';
export const TOOLS: Tool[];
export const TOOL_NAMES: Record<Tool, string>;
/** two presses starting at most this many ms apart are a double click */
export const DOUBLE_MS: number;
/** a release shorter than this (ms) between reports of the button held is the report flickering */
export const FLICKER_MS: number;
/** The side button's choices from what was stored (missing or malformed parts: the defaults). */
export function buttonPrefs(raw: unknown): ButtonPrefs;
/** The item after `current` in a cycle (the first when `current` isn't in it). */
export function nextInCycle<T>(list: T[], current: T): T;
/**
 * A pen pointer event as the side button sees it (null: not a pen, or a contact the pad didn't see start). held: the
 * eraser end in contact, the barrel button, or Android WebView's move at buttons 1 with no pressure; contact: the tip
 * touches without the button. `touching`: a contact of this pen is in progress.
 */
export function readPen(e: { type: string; pointerType: string; buttons: number; pressure: number }, touching?: boolean): { held: boolean; contact: boolean } | null;
/**
 * Presses of the side button from readPen's samples (t: ms). With `triple` (counted from a click's first press) the
 * second quick press is 'second', a double waiting `gap` ms for a third ('triple'); settle(t) gives the 'double' at
 * or after `due` (force: at once). Call settle before each feed and when `due` comes.
 */
export function buttonWatch(opts?: { gap?: number; flicker?: number; triple?: boolean | (() => boolean) }): {
  feed(s: { t: number; held: boolean; contact: boolean }): 'press' | 'double' | 'second' | 'triple' | 'release' | null;
  settle(t: number, force?: boolean): 'double' | null;
  /** a function is asked at each click's first press */
  triple: boolean | (() => boolean);
  /** when the waiting double is decided (Infinity when none waits) */
  readonly due: number;
  readonly down: boolean;
  reset(): void;
};

/** The size sliders' bounds, in units. */
export const SIZE_RANGE: {
  pen: { min: number; max: number; step: number };
  hl: { min: number; max: number; step: number };
};

export function createPad(opts?: PadOptions): Pad;
export function penSeen(prefsKey?: string): boolean;
/** The pen's (hl: the highlighter's) size in a prefs record. */
export function widthOf(prefs: PadPrefs | null | undefined, hl: boolean): number;
/** A screen point (client px) in page units, from where the page's canvas shows (`rect`) and its height in units. */
/** A page's least height under a picture `units` tall. */
export function roomFor(units: number, room?: number): number;
/** span / left: a widened page's canvas spans [left, left + span] units (model spanOf). */
export function toUnits(x: number, y: number, rect: { left: number; top: number; width: number; height: number }, h: number, span?: number, left?: number): [number, number];
