import { beforeEach, describe, expect, it } from 'vitest';
import levelsJson from './levels/levels.json';
import { introFor } from './intro.ts';
import type { Level } from './core/types.ts';

const levels = levelsJson as unknown as Level[];

// Contexto de desenho falso: aceita tudo, mas como o navegador recusa gradiente com raio negativo
// (IndexSizeError), que matava o loop de quadros.
function fakeCtx(): CanvasRenderingContext2D {
  const grad = { addColorStop: (): void => {} };
  return new Proxy({} as Record<string, unknown>, {
    get: (t, k) => {
      if (k in t) return t[k as string];
      if (k === 'createRadialGradient')
        return (_x0: number, _y0: number, r0: number, _x1: number, _y1: number, r1: number) => {
          if (r0 < 0 || r1 < 0) throw new Error('IndexSizeError: negative radius');
          return grad;
        };
      if (k === 'createLinearGradient') return () => grad;
      return () => {};
    },
    set: (t, k, v) => {
      t[k as string] = v;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

beforeEach(() => {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
});

// Fases que abrem com a apresentação de uma peça que o toque fantasma gira ou desliza.
const tapIntros = levels.map((_, i) => i + 1).filter((n) => {
  const it = introFor(n);
  return it && it.intro.demo !== 'look';
});

describe('apresentação de peça com o jogo pausado', async () => {
  const { Game } = await import('./game.ts');
  it.each(tapIntros)('fase %i: menu aberto por 60 s não quebra o desenho', (n) => {
    const game = new Game(levels);
    game.load(n - 1);
    game.resize(412, 915);
    expect(game.introActive).toBe(true);
    game.paused = true; // tela inicial ou menu por cima
    for (let t = 0; t < 60_000; t += 16) game.update(16);
    const ctx = fakeCtx();
    expect(() => (game as unknown as { drawIntro(c: CanvasRenderingContext2D): void }).drawIntro(ctx)).not.toThrow();
    // A apresentação continua de onde estava quando a pausa acaba.
    game.paused = false;
    for (let t = 0; t < 10_000; t += 16) {
      game.update(16);
      (game as unknown as { drawIntro(c: CanvasRenderingContext2D): void }).drawIntro(ctx);
    }
  });
});
