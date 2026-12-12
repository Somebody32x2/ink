import type { FileDoc } from './model.js';
import type { Pad } from './pad.js';

export interface CacheRecord {
  doc: FileDoc;
  base: FileDoc;
  version: number;
}

/** The part of fetch() the link uses. */
export type FetchLike = (
  url: string,
  init: { method: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal; cache?: string },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export type LinkState = 'connecting' | 'live' | 'offline';

export interface LiveLink {
  /** resolves once the pad holds the cached or server ink */
  ready: Promise<void>;
  readonly status: LinkState | '';
  close(): void;
}

export function liveLink(
  pad: Pad,
  opts: {
    url: string;
    fetch?: FetchLike;
    cache?: { load(): CacheRecord | null | Promise<CacheRecord | null>; save(record: CacheRecord): void } | null;
    onStatus?: ((state: LinkState) => void) | null;
  },
): LiveLink;
