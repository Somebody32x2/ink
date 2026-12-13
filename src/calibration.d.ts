import type { ShapeKind, Thresholds } from './shapes.js';

/** A stroke on a calibration sheet: the file form (model.js) with its timing. */
export interface CalibrationStroke {
  /** `b<box>.<id>` */
  id: string;
  c: number | string;
  w: number;
  p: number[];
  /** ms since the pen touched, one per point */
  t?: number[];
  /** ms since the pen touched when it lifted */
  up?: number;
  /** ms the pen stayed still (within HOLD_PX screen px) before it lifted */
  hold?: number;
}

export interface CalibrationSample {
  /** the prompt: `<expected>~<variant>` */
  page: string;
  box: number;
  id: string;
  /** the kind it should become; null: it should stay ink */
  expected: ShapeKind | null;
  /** the points the recognizer would have had (units) */
  p: number[];
  /** the strokes drawn before it in its box */
  near: { p: number[] }[];
}

export const INK: 'ink';
/** The kind a prompt's strokes should become, from its page id; null: they should stay ink. */
export function expectedOf(pageId: string): ShapeKind | null;
/** The box a stroke was drawn in, from its id; -1 when none. */
export function boxOf(strokeId: string): number;
/** The points the recognizer would have had: a stroke held HOLD_MS or longer only up to when the hold fired. */
export function asSeen(stroke: CalibrationStroke): number[];
/** A stroke under this many units both ways in a shape's prompt is a slip of the pen, not a sample. */
export const SLIP: number;
/** Kinds also right for a prompt: special cases of its figure (a rhombus drawn as a square standing on a corner). */
export const ALSO: Readonly<Partial<Record<ShapeKind, readonly ShapeKind[]>>>;
/** Every stroke of a sheet to judge, in order (but slips of the pen in a shape's prompt). */
export function samples(doc: { pages?: { id: string; strokes?: CalibrationStroke[] }[] } | null): CalibrationSample[];
/** What recognize() makes of a sample. */
export function judge(sample: CalibrationSample, thresholds?: Partial<Thresholds> | null): ShapeKind | null;
/** The kind expected, or one of ALSO's special cases of it; for writing (null), ink or a straight line. */
export function correct(kind: ShapeKind | null, expected: ShapeKind | null): boolean;
/** Per prompt: how many samples, how many right, and what they became ('ink': stayed as drawn). */
export function tally(
  samples: CalibrationSample[],
  thresholds?: Partial<Thresholds> | null,
): Map<string, { expected: ShapeKind | null; n: number; ok: number; got: Map<ShapeKind | 'ink', number> }>;
/** The misjudged samples: a stroke of writing that snaps counts `weight` (default 3), a missed shape 1. */
export function cost(samples: CalibrationSample[], thresholds?: Partial<Thresholds> | null, opts?: { weight?: number }): number;
