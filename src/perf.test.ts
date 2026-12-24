import { describe, expect, it } from 'vitest';
import { runtime } from './config.ts';
import { Governor, Pacer, quality } from './perf.ts';

// Quadros desenhados em 1 s, depois de 1 s para medir a tela.
function drawnPerSecond(hz: number): number {
  const p = new Pacer();
  const dt = 1000 / hz;
  let drawn = 0;
  for (let i = 0; i < hz * 3; i++) {
    const t = i * dt + (i % 3) * 0.3; // um pouco de variação, como no navegador
    if (p.shouldDraw(t) && t >= 2000) drawn++;
  }
  return drawn;
}

describe('ritmo dos quadros', () => {
  it.each([
    [60, 60],
    [90, 90],
    [120, 60],
    [144, 72],
  ])('tela de %i Hz desenha %i quadros por segundo', (hz, fps) => {
    expect(Math.abs(drawnPerSecond(hz) - fps)).toBeLessThanOrEqual(1);
  });
});

describe('qualidade adaptativa', () => {
  it('desce um nível quando o p75 passa de 1,4× o esperado por 2 s, e espera antes de descer de novo', () => {
    let changes = 0;
    const g = new Governor(() => changes++);
    expect(quality).toBe('high');
    let t = 0;
    for (; t < 2100; t += 16.7) g.sample(t, 16.7, 16.7); // fluido: nada muda
    expect(changes).toBe(0);
    for (const end = t + 2100; t < end; t += 33.4) g.sample(t, 33.4, 16.7); // metade dos quadros
    expect(changes).toBe(1);
    expect(runtime.dpr).toBe(1.5);
    for (const end = t + 2500; t < end; t += 33.4) g.sample(t, 33.4, 16.7); // ainda na carência de 3 s
    expect(changes).toBe(1);
  });

  it('pausas longas (aba escondida) não contam como lentidão', () => {
    let changes = 0;
    const g = new Governor(() => changes++);
    let t = 10_000;
    for (let i = 0; i < 20; i++, t += 400) g.sample(t, 400, 16.7);
    expect(changes).toBe(0);
  });
});
