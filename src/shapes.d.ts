export type ShapeKind =
  | 'line'
  | 'arrow'
  | 'arrowhead'
  | 'chevron'
  | 'circle'
  | 'ellipse'
  | 'square'
  | 'rect'
  | 'rhombus'
  | 'iso-trapezoid'
  | 'parallelogram'
  | 'trapezoid'
  | 'quad'
  | 'equilateral'
  | 'right-isosceles'
  | 'isosceles'
  | 'right-triangle'
  | 'triangle';

export interface Shape {
  kind: ShapeKind;
  /** the outline, flat [x, y, …] in page units (a closed one ends where it starts; corners doubled to draw sharp) */
  xy: number[];
  /** what the shape turns and scales about after the snap: a line's or arrow's start, a closed shape's center */
  pivot: [number, number];
  /** an ellipse's or a figure's orientation (a figure's: its side or diagonal nearest the page's axes), radians */
  ang?: number;
}

export const HOLD_MS: number;
/** screen px the pen may wander while held */
export const HOLD_PX: number;
/**
 * Every threshold recognition decides by (shapes.js documents each): lengths in units, angles in degrees, the rest
 * shares. MIN_LINE: the shortest line; MIN_SHAPE: the least closed shape; MIN_ARROW: the least arrow, arrowhead's line
 * or chevron; LETTER_K: with writing near, either is at least this many times its letters' height; TOL_*: each clean
 * figure's tolerance.
 */
export type Thresholds = Readonly<Record<
  | 'MIN_LINE' | 'MIN_SHAPE' | 'MIN_ARROW' | 'LETTER_K' | 'WRITING' | 'LETTER_DOT' | 'LETTER_COUNT'
  | 'LINE_DEV' | 'LINE_SLACK' | 'LINE_PATH'
  | 'MIN_TURNS' | 'MAX_TURNS' | 'GAP' | 'ELL_ERR' | 'ELL_MAX' | 'ELL_THIN' | 'OVAL_LONG' | 'OVAL_SKEW' | 'SMALL' | 'SMALL_ROUND'
  | 'CORNER_WIN' | 'CORNER_GAIN' | 'POLY_ERR' | 'POLY_MAX' | 'POLY_BETTER' | 'STRAIGHT' | 'SPIKE'
  | 'TOL_SQUARE' | 'TOL_RECT' | 'TOL_RHOMBUS' | 'TOL_ISO_TRAPEZOID' | 'TOL_PARALLELOGRAM' | 'TOL_TRAPEZOID'
  | 'TOL_EQUILATERAL' | 'TOL_RIGHT_ISOSCELES' | 'TOL_ISOSCELES' | 'TOL_RIGHT_TRIANGLE'
  | 'ARROW_WIN' | 'ARROW_OPEN' | 'SHAFT_CHORD' | 'SHAFT_TURN' | 'BARB_BACK' | 'BARB_ONE' | 'BARB_LEAST' | 'HEAD_MAX' | 'HEAD_ONE' | 'HEAD_MIN' | 'HEAD_LEAST'
  | 'V_EPS' | 'V_EVEN' | 'V_MIN_OPEN' | 'V_MAX_OPEN' | 'V_ALONE' | 'V_OPEN' | 'ATTACH' | 'ATTACH_LEAST' | 'ATTACH_ANGLE',
  number
>>;
export const DEFAULTS: Thresholds;

/**
 * The shape a stroke (its flat [x, y, pressure, …]) was drawn as, or null when it fits none well. Loops lean to
 * circles; only a big, clearly skewed one is an ellipse. Four or three corners become the cleanest figure that fits
 * (square, rect, rhombus, iso-trapezoid, parallelogram, trapezoid; equilateral, right-isosceles, isosceles,
 * right-triangle), else the corners as drawn. A shaft with a head at one end or both, however drawn, is an arrow.
 * near: the page's strokes; the writing among them raises the least size of a closed shape or an arrow
 * (letterHeight), and a "V" held at the end of a line among them becomes that line's arrowhead.
 * shapes: false → only a straight line, from any stroke at least MIN_LINE between its ends.
 * thresholds: some of DEFAULTS changed, the rest kept.
 */
export function recognize(p: number[], opts?: { shapes?: boolean; near?: ReadonlyArray<{ p: number[]; k?: 1 }> | null; thresholds?: Partial<Thresholds> | null }): Shape | null;
/** The median height of the last strokes of writing among `strokes` (units), or 0 with too few to tell. */
export function letterHeight(strokes: ReadonlyArray<{ p: number[]; k?: 1 }> | null | undefined, thresholds?: Thresholds): number;
/**
 * The shape turned and scaled about its pivot so that `from` lands on `to` (a shape with `ang` keeps square to the
 * page within a few degrees); an arrowhead or a chevron stays where it is.
 */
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
