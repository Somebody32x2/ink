/** A palette index (PALETTE) or a CSS color string ('#1f6c9f'). */
export type Color = number | string;

/** A stroke in memory: page units, pressure 0..1. */
export interface Stroke {
  id: string;
  c: Color;
  /** pen size in units (a highlighter: its width) */
  w: number;
  /** flat [x, y, pressure, …] */
  p: number[];
  /** 1 = highlighter */
  k?: 1;
  /** cached bounds (strokeBox) */
  box?: Box | null;
}

/** A stroke in the file: x and y in tenths of a unit, pressure in hundredths, all integers. */
export interface FileStroke {
  id: string;
  c: Color;
  w: number;
  p: number[];
  k?: 1;
}

/** A page's picture at its top left, under the ink: w × h units; src a data: URL. */
export interface Background {
  src: string;
  w: number;
  h: number;
}

export interface Page {
  id: string;
  h: number;
  strokes: Stroke[];
  bg?: Background;
  /** left edge (≤ 0) and width of a page widened sideways; left out: 0 and WIDTH */
  x?: number;
  w?: number;
}

export interface FilePage {
  id: string;
  h: number;
  bg?: Background;
  strokes: FileStroke[];
}

export interface FileDoc {
  ink: 1;
  width?: number;
  pages: FilePage[];
  title?: string;
}

export type Box = [number, number, number, number];

export interface PaletteEntry {
  name: string;
  css: string;
  print: string;
}

export const WIDTH: number;
export const PAGE_H: number;
export const GROW_H: number;
export const MAX_H: number;
/** the widest a page gets; what one widening adds */
export const MAX_W: number;
export const WIDEN: number;
/** A page's extent across as read (clamped; defaults left out). */
export function readExtent(raw: unknown): { x?: number; w?: number };
/** Where a page spans across, [left, right] in units. */
export function extentOf(page: { x?: number; w?: number }): [number, number];
/** Every page's extent joined. */
export function spanOf(pages: { x?: number; w?: number }[]): [number, number];
export const SIZES: number[];
export const HL_SIZES: number[];
export const HL_ALPHA: number;
export const PALETTE: PaletteEntry[];

export function uid(): string;
export function blankPage(h?: number, id?: string): Page;
export function parse(input: string | object | null | undefined): Page[];
/** A page's picture as read from a file or an operation (null: none or malformed). */
export function readBg(raw: unknown): Background | null;
export function readStroke(s: FileStroke): Stroke;
export function writeStroke(s: Stroke): FileStroke;
export function toJSON(pages: Page[]): FileDoc;
export function stringify(pages: Page[]): string;

export function widthAt(w: number, pressure: number): number;
export function addPoint(stroke: Stroke, x: number, y: number, pressure: number): boolean;
export function strokeBox(stroke: Stroke): Box;
export function hitStroke(stroke: Stroke, x: number, y: number, r: number): boolean;
export function unionBox(strokes: Stroke[]): Box | null;
export function inkBounds(page: Page | null | undefined): Box | null;
export function inLasso(strokes: Stroke[], poly: [number, number][]): Stroke[];
export function moved(stroke: Stroke, t?: { dx?: number; dy?: number; s?: number; ox?: number; oy?: number }): { p: number[]; w: number };
export function byLayer(strokes: Stroke[]): Stroke[];
export function traceStroke(
  g: CanvasRenderingContext2D,
  stroke: Pick<Stroke, 'w' | 'p' | 'k'>,
  opts?: { scale?: number; x?: number; y?: number; color?: string },
): void;
export function printColor(c: Color): string;

export function cutBands(boxes: Box[], y0: number, y1: number, maxH: number): [number, number][];
export interface Tile {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
}
export function imagePlan(
  pages: Page[],
  opts?: { maxEdge?: number; maxImages?: number; scale?: number; minScale?: number; margin?: number; extra?: { page: number; box: Box }[] },
): { scale: number; tiles: Tile[]; dropped: number };
export function toSVG(pages: Page[], opts?: { colors?: (c: Color) => string; margin?: number }): string;
