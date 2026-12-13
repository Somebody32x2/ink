export type ShapeKind = 'line' | 'circle' | 'ellipse' | 'rect' | 'triangle' | 'quad';

export interface Shape {
  kind: ShapeKind;
  /** the outline, flat [x, y, …] in page units (a closed one ends where it starts; corners doubled to draw sharp) */
  xy: number[];
  /** what the shape turns and scales about after the snap: a line's start, a closed shape's center */
  pivot: [number, number];
  /** a rectangle's or an ellipse's orientation, radians */
  ang?: number;
}

export const HOLD_MS: number;
/** screen px the pen may wander while held */
export const HOLD_PX: number;
/** the shortest stroke that becomes a line, in units */
export const MIN_LINE: number;
/** the least size of a closed shape, in units (smaller loops are letters) */
export const MIN_SHAPE: number;
/** with writing near, a closed shape is at least this many times its letters' height */
export const LETTER_K: number;

/**
 * The shape a stroke (its flat [x, y, pressure, …]) was drawn as, or null when it fits none well. Loops lean to
 * circles; only a big, clearly skewed one is an ellipse.
 * near: the page's strokes; the writing among them raises the least size of a closed shape (letterHeight).
 * shapes: false → only a straight line, from any stroke at least MIN_LINE between its ends.
 */
export function recognize(p: number[], opts?: { shapes?: boolean; near?: ReadonlyArray<{ p: number[]; k?: 1 }> | null }): Shape | null;
/** The median height of the last strokes of writing among `strokes` (units), or 0 with too few to tell. */
export function letterHeight(strokes: ReadonlyArray<{ p: number[]; k?: 1 }> | null | undefined): number;
/** The shape turned and scaled about its pivot so that `from` lands on `to` (rectangles and ellipses keep square to the page within a few degrees). */
export function follow(shape: Shape, from: [number, number], to: [number, number]): Shape;
/** An outline as a stroke's points, at one pressure. */
export function strokePoints(xy: number[], pressure: number): number[];
/** onHold() once move() has stayed within `px` of one spot for `ms`; stop() ends it. */
export function holdWatch<T = unknown>(opts: {
  ms?: number;
  px?: number;
  onHold: () => void;
  clock?: { setTimeout(fn: () => void, ms: number): T; clearTimeout(id: T | undefined): void };
}): { move(x: number, y: number): void; stop(): void };
/** `m` points evenly spaced along a path, its ends included. */
export function resample(pts: [number, number][], m?: number): [number, number][];
