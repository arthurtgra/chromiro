import { railOf } from '../core/trace.ts';
import type { Cell } from '../core/types.ts';
import { drawPieces, drawRails, type PieceView } from './draw.ts';

const ICON_VIEW: PieceView = {
  mirrorAngle: () => -Math.PI / 4,
  filterColor: () => ({ from: 0, to: 0, k: 1 }),
  targetFill: () => 0,
  targetReceived: () => 0,
  prismAngle: () => -Math.PI / 2,
  gateOpen: () => false,
  bender: () => ({ from: 0, to: 0, k: 1 }),
  charge: () => 0,
  autoPhase: 0,
  darkHit: () => false,
  time: 0,
};

// Desenho de uma peça só, com o mesmo render do jogo (paleta do editor, cartão de apresentação).
export function pieceIcon(cell: Cell, size: number): HTMLCanvasElement {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const one = { ...cell, x: 0, y: 0 };
  const rail = railOf(one);
  const n = rail?.len ?? 1;
  const cellPx = size / (n === 1 ? 1.15 : n + 0.3);
  const along = (size - cellPx * n) / 2;
  const across = (size - cellPx) / 2;
  const vertical = rail?.axis === 'y';
  const l = { cell: cellPx, ox: vertical ? across : along, oy: vertical ? along : across, w: size, h: size };
  drawRails(ctx, l, [one]);
  drawPieces(ctx, l, [one], ICON_VIEW);
  return canvas;
}
