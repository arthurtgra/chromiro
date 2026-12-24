import { CONFIG, difficultyHue } from '../config.ts';
import type { Layout } from './layout.ts';

export interface HudState {
  level: number;
  difficulty: number; // 1..5
  appear: number; // ms desde que a fase abriu
  win: number; // 0..1, cresce na vitória
  rainbow: number; // 0..1
  time: number; // segundos
  accent: string; // cor dominante da fase
}

const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;
const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));

// Brilho do número: a forma do texto desfocada de verdade (box blur no canvas, igual em todos os
// navegadores; sem shadowBlur nem ctx.filter, que no Safari do iPhone falham), feita uma vez por número
// e pintada em camadas somadas: a cor da fase respirando e três cópias R, G e B que orbitam defasadas.
const glowCache = new Map<string, { mask: HTMLCanvasElement; tints: Map<string, HTMLCanvasElement>; w: number; h: number }>();
if (typeof document !== 'undefined') document.fonts?.addEventListener('loadingdone', () => glowCache.clear());

function blurAlpha(a: Uint8ClampedArray, w: number, h: number, r: number): void {
  const tmp = new Float32Array(Math.max(w, h));
  const pass = (n: number, len: number, stride: number, step: number): void => {
    for (let line = 0; line < n; line++) {
      const base = line * stride;
      for (let i = 0; i < len; i++) tmp[i] = a[base + i * step]!;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += tmp[Math.min(len - 1, Math.max(0, i))]!;
      for (let i = 0; i < len; i++) {
        a[base + i * step] = sum / (2 * r + 1);
        sum += tmp[Math.min(len - 1, i + r + 1)]! - tmp[Math.max(0, i - r)]!;
      }
    }
  };
  for (let k = 0; k < 3; k++) {
    pass(h, w, w * 4, 4); // linhas
    pass(w, h, 4, w * 4); // colunas
  }
}

function glowSprite(ctx: CanvasRenderingContext2D, text: string, scale: number) {
  const H = CONFIG.hud;
  const font = `${H.numberWeight} ${H.numberPx}px ${H.family}`;
  const id = `${text}|${scale}|${font}`;
  let g = glowCache.get(id);
  if (g) return g;
  ctx.save();
  ctx.font = font;
  const tw = ctx.measureText(text).width;
  ctx.restore();
  const pad = H.glow.radius * 3;
  const w = tw + pad * 2;
  const h = H.numberPx + pad * 2;
  const mask = document.createElement('canvas');
  mask.width = Math.ceil(w * scale);
  mask.height = Math.ceil(h * scale);
  const m = mask.getContext('2d', { willReadFrequently: true })!;
  m.scale(scale, scale);
  m.font = font;
  m.textAlign = 'center';
  m.textBaseline = 'middle';
  m.fillStyle = m.strokeStyle = '#fff';
  m.lineJoin = 'round';
  m.lineWidth = H.glow.body; // o traço fino do número engorda para o brilho ter corpo
  m.fillText(text, w / 2, h / 2);
  m.strokeText(text, w / 2, h / 2);
  const img = m.getImageData(0, 0, mask.width, mask.height);
  const d = img.data;
  const alpha = new Uint8ClampedArray(mask.width * mask.height * 4);
  for (let i = 3; i < d.length; i += 4) alpha[i - 3] = d[i]!;
  blurAlpha(alpha, mask.width, mask.height, Math.max(1, Math.round((H.glow.radius * scale) / 2)));
  for (let i = 0; i < d.length; i += 4) {
    d[i] = d[i + 1] = d[i + 2] = 255;
    d[i + 3] = alpha[i]!;
  }
  m.putImageData(img, 0, 0);
  g = { mask, tints: new Map(), w, h };
  if (glowCache.size > 8) glowCache.clear();
  glowCache.set(id, g);
  return g;
}

function tinted(g: ReturnType<typeof glowSprite>, color: string): HTMLCanvasElement {
  let c = g.tints.get(color);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = g.mask.width;
  c.height = g.mask.height;
  const t = c.getContext('2d')!;
  t.drawImage(g.mask, 0, 0);
  t.globalCompositeOperation = 'source-in';
  t.fillStyle = color;
  t.fillRect(0, 0, c.width, c.height);
  if (g.tints.size > 6) g.tints.clear();
  g.tints.set(color, c);
  return c;
}

const RGB = ['#ff3358', '#29f58a', '#4c7dff'] as const;

function drawGlow(ctx: CanvasRenderingContext2D, text: string, s: HudState, k: number): void {
  const G = CONFIG.hud.glow;
  // Escala arredondada: o número respira (escala muda a cada quadro) e cada valor novo refazia o
  // desfoque inteiro. O desenho estica o brilho pronto, que é macio de qualquer jeito.
  const scale = Math.round(Math.hypot(ctx.getTransform().a, ctx.getTransform().b) * 4) / 4;
  const g = glowSprite(ctx, text, scale);
  const t = s.time;
  const boost = 1 + G.win * s.win;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const breathe = 0.5 + 0.5 * Math.sin(t * G.breathe);
  ctx.globalAlpha = Math.min(1, k * (1 - s.rainbow) * G.accent * (0.75 + 0.25 * breathe) * boost);
  if (ctx.globalAlpha > 0) ctx.drawImage(tinted(g, s.accent), -g.w / 2, -g.h / 2, g.w, g.h);
  for (let i = 0; i < 3; i++) {
    const ph = t * G.orbitSpeed + (i * Math.PI * 2) / 3;
    const dx = Math.cos(ph) * G.orbit;
    const dy = Math.sin(ph * 0.8) * G.orbit * 0.6;
    ctx.globalAlpha = Math.min(1, k * G.rgb * (1 + s.rainbow) * boost * (0.8 + 0.2 * Math.sin(t * G.breathe + i * 2.1)));
    ctx.drawImage(tinted(g, RGB[i]!), dx - g.w / 2, dy - g.h / 2, g.w, g.h);
  }
  ctx.restore();
}

// Número fino grande com degradê branco → cor da fase e barrinhas de dificuldade.
export function drawHud(ctx: CanvasRenderingContext2D, l: Layout, s: HudState): void {
  const H = CONFIG.hud;
  const k = easeOutCubic(clamp01(s.appear / H.appearMs));
  const x = l.w / 2;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Número: sobe e aparece; pulso na vitória.
  const scale = (1 + H.winScale * s.win) * (1 + H.breathe * Math.sin(s.time * 2));
  const top = l.safeTop ?? 0;
  const y = top + H.y + 10 * (1 - k);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.font = `${H.numberWeight} ${H.numberPx}px ${H.family}`;
  const text = String(s.level);
  const half = H.numberPx / 2;
  let fill: CanvasGradient;
  if (s.rainbow > 0) {
    const w = ctx.measureText(text).width;
    fill = ctx.createLinearGradient(-w / 2, -half, w / 2, half);
    const shift = (s.time * 40) % 360;
    for (let i = 0; i <= 4; i++) {
      fill.addColorStop(i / 4, `hsl(${(shift + i * 70) % 360}, ${Math.round(85 * s.rainbow)}%, ${92 - 14 * s.rainbow}%)`);
    }
  } else {
    fill = ctx.createLinearGradient(0, -half, 0, half);
    fill.addColorStop(0, '#ffffff');
    fill.addColorStop(1, s.accent);
  }
  drawGlow(ctx, text, s, k);
  ctx.globalAlpha = k;
  ctx.fillStyle = fill;
  ctx.fillText(text, 0, 0);
  ctx.restore();

  // Dificuldade: só as barrinhas do nível (sem as apagadas), centralizadas, em tons do espectro.
  const n = Math.max(1, Math.min(5, s.difficulty));
  const total = n * H.barW + (n - 1) * H.barGap;
  for (let i = 0; i < n; i++) {
    const a = clamp01((s.appear - 200 - i * 60) / 220);
    const bx = x - total / 2 + i * (H.barW + H.barGap);
    const w = H.barW * a;
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = `hsl(${difficultyHue(i + 1)}, 90%, 64%)`;
    ctx.beginPath();
    ctx.roundRect(bx + (H.barW - w) / 2, top + H.barY - H.barH / 2, w, H.barH, H.barH / 2);
    ctx.fill();
  }
  ctx.restore();
}
