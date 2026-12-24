import { hintSolutions, type HintSolution } from './core/solver.ts';
import type { Level } from './core/types.ts';

type Sols = HintSolution[] | null;

// Soluções da dica por fase (chave = conteúdo da fase: uma fase editada busca de novo).
const done = new Map<string, Sols>();
const waiting = new Map<string, ((s: Sols) => void)[]>();
let worker: Worker | null | undefined;

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./hint.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ key: string; sols: Sols }>) => settle(e.data.key, e.data.sols);
    worker.onerror = () => {
      // Sem worker (navegador antigo, erro ao carregar): calcula aqui mesmo o que estava esperando.
      worker = null;
      for (const k of [...waiting.keys()]) settle(k, hintSolutions(JSON.parse(k) as Level));
    };
  } catch {
    worker = null;
  }
  return worker;
}

function settle(key: string, sols: Sols): void {
  done.set(key, sols);
  for (const f of waiting.get(key) ?? []) f(sols);
  waiting.delete(key);
}

const keyOf = (level: Level): string => JSON.stringify(level);

// Já calculadas? (sem esperar)
export function cachedHints(level: Level): Sols | undefined {
  return done.get(keyOf(level));
}

// Pede as soluções; resolve quando o worker terminar (ou na hora, se já estavam prontas).
export function loadHints(level: Level): Promise<Sols> {
  const key = keyOf(level);
  if (done.has(key)) return Promise.resolve(done.get(key)!);
  return new Promise((resolve) => {
    const list = waiting.get(key);
    if (list) return void list.push(resolve);
    waiting.set(key, [resolve]);
    const w = getWorker();
    if (w) w.postMessage({ key, level });
    else settle(key, hintSolutions(level));
  });
}
