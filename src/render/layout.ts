import { CONFIG } from '../config.ts';

export interface Layout {
  cell: number;
  ox: number;
  oy: number;
  w: number;
  h: number;
  safeTop?: number; // área ocupada pela barra de status / recorte da câmera (env(safe-area-inset-top))
}

export interface Insets {
  top: number;
  bottom: number;
}

export function computeLayout(w: number, h: number, cols: number, rows: number, inset: Insets = { top: 0, bottom: 0 }): Layout {
  const { pad } = CONFIG.layout;
  const top = CONFIG.layout.top + inset.top;
  const bottom = CONFIG.layout.bottom + inset.bottom;
  const cell = Math.max(1, Math.floor(Math.min((w - pad * 2) / cols, (h - top - bottom) / rows)));
  const ox = Math.round((w - cell * cols) / 2);
  const oy = Math.round(top + (h - top - bottom - cell * rows) / 2);
  return { cell, ox, oy, w, h, safeTop: inset.top };
}

export const cx = (l: Layout, x: number): number => l.ox + (x + 0.5) * l.cell;
export const cy = (l: Layout, y: number): number => l.oy + (y + 0.5) * l.cell;
