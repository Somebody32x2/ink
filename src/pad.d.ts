import type { Page } from './model.js';
import type { Op } from './ops.js';

export interface Pad {
  /** toolbar + pages + 'Add a page' */
  readonly node: HTMLElement;
  /** the live pages (read; change them only through the pad) */
  readonly pages: Page[];
  readonly hasInk: boolean;
  /** bumped on every change */
  readonly version: number;
  onChange(fn: (e: { remote: boolean }) => void): () => void;
  setPages(pages: Page[]): void;
  applyRemote(ops: Op[]): void;
  images(opts?: { max?: number }): Promise<{ blobs: Blob[]; dropped: number }>;
  svg(): string;
  setFull(on: boolean): void;
  clear(): void;
  destroy(): void;
}

export interface PadOptions {
  pages?: Page[] | null;
  /** accessible name */
  label?: string;
  /** shown above the pages in full screen */
  header?: string | Node | null;
  /** localStorage key for this device's choices */
  prefsKey?: string;
  onFull?: ((on: boolean) => void) | null;
  /** full screen adds a history entry so Back leaves it (default true) */
  history?: boolean;
}

export function createPad(opts?: PadOptions): Pad;
export function penSeen(prefsKey?: string): boolean;
