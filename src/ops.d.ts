import type { FileStroke, Page, Stroke } from './model.js';

export type Op =
  | { t: 'pages'; pages: { id: string; h: number; x?: number; w?: number }[] }
  | { t: 'add'; page: string; strokes: FileStroke[] }
  | { t: 'set'; strokes: FileStroke[] }
  | { t: 'del'; ids: string[] }
  | { t: 'bg'; page: string; bg: import('./model').Background | null };

export interface Snapshot {
  pages: { id: string; h: number }[];
  strokes: Map<string, { page: string; p: number[]; c: Stroke['c']; w: number }>;
}

export function snapshot(pages: Page[]): Snapshot;
export function diff(snap: Snapshot, pages: Page[]): Op[];
export function apply<S = Stroke>(
  pages: { id: string; h: number; strokes: S[] }[],
  ops: Op[],
  opts?: { read?: (s: FileStroke) => S },
): { id: string; h: number; strokes: S[] }[];
