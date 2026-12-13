import type { Background } from './model';

/** HTML rendered once into a page picture (model.js bg): the same pixels on every device. */
export function renderMaterial(
  content: string | Node,
  opts?: { width?: number; units?: number; scale?: number; className?: string; type?: string; quality?: number; settle?: number },
): Promise<Background>;
