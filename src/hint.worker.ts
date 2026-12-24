// Busca das soluções da dica fora da thread principal: a tela não trava enquanto ela roda.
import { hintSolutions } from './core/solver.ts';
import type { Level } from './core/types.ts';

self.onmessage = (e: MessageEvent<{ key: string; level: Level }>) => {
  postMessage({ key: e.data.key, sols: hintSolutions(e.data.level) });
};
