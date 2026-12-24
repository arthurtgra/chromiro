// Fases chefe: as múltiplas de 10 (10, 20 … 100) ficam bem mais difíceis que as 9 anteriores, para fechar
// cada bloco antes do próximo. Endurece a fase que já está na posição (mesmos elementos, solução única),
// com meta = maior nota de busca das 9 anteriores + BOSS_GAP. Fases que já passam da meta ficam como estão.
//
// node scripts/boss.ts            → mostra notas e metas
// node scripts/boss.ts run 20,30  → endurece e grava em node_modules/.levelgen/boss.json
// node scripts/boss.ts apply      → grava em levels.json (tira de edits.json) e refaz os marcadores
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { difficulty, features, pips } from '../src/core/difficulty.ts';
import { followSolve, searchScore } from '../src/core/human.ts';
import { solve } from '../src/core/solver.ts';
import { pieces } from '../src/core/trace.ts';
import type { Color, Level } from '../src/core/types.ts';
import { harden, type Kind } from './harden.ts';
import { counts, scramble } from './levelgen.ts';
import { ascii } from './ascii.ts';

const GAP = Number(process.env.BOSS_GAP ?? 1.5);
const ITERS = Number(process.env.ITERS ?? 6000);
const RUNS = Number(process.env.RUNS ?? 4);
const dir = new URL('../src/levels/', import.meta.url);
const outFile = new URL('../node_modules/.levelgen/boss.json', import.meta.url);
const levels = JSON.parse(readFileSync(new URL('levels.json', dir), 'utf8')) as Level[];
const edits = JSON.parse(readFileSync(new URL('edits.json', dir), 'utf8')) as Record<string, Level>;
const eff = (n: number): Level => edits[n] ?? levels[n - 1]!;
const BOSSES = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

const score = (n: number): number => searchScore(eff(n));
function goal(n: number): number {
  let m = 0;
  for (let k = n - 9; k < n; k++) m = Math.max(m, score(k));
  return m + GAP;
}

const KINDS: Kind[] = ['mirror', 'splitter', 'dichroic', 'filter', 'prism'];
function boss(n: number): Level | null {
  const start = eff(n);
  const target = goal(n);
  const now = score(n);
  if (now >= target - 0.2) {
    console.log(`fase ${n}: já é chefe (${now.toFixed(1)} ≥ meta ${target.toFixed(1)})`);
    return null;
  }
  const has = (t: string): number => start.cells.filter((c) => c.t === t).length;
  const kinds = KINDS.filter((k) => has(k) > 0);
  const colors = [...new Set(start.cells.flatMap((c) => (c.t === 'emitter' ? [c.color] : [])))] as Color[];
  let best: { level: Level; h: number } | null = null;
  for (let run = 0; run < RUNS; run++) {
    const sol0 = followSolve(start, 1).sol ?? solve(start);
    const h = harden(start, n * 977 + run * 31, {
      kinds,
      need: sol0 ? Object.fromEntries(Object.entries(counts(start, sol0)).filter(([, v]) => v > 0)) : {},
      target,
      iters: ITERS,
      maxPieces: pieces(start).length + 4,
      maxWalls: Math.max(3, has('wall')),
      maxTargets: Math.max(5, has('target')),
      maxPrisms: has('prism'),
      maxEmitters: has('emitter'),
      caps: Object.fromEntries(kinds.map((k) => [k, has(k) + (k === 'mirror' ? 4 : 1)])),
      colors: colors.length ? colors : [7],
    });
    if (!h) continue;
    const lv = scramble({ level: h.level, sol: h.sol }, n * 7 + run, 5 + Math.round(n / 20));
    if (!lv) continue;
    const s = searchScore(lv);
    console.log(`  fase ${n} run ${run}: ${s.toFixed(2)}`);
    if (!best || Math.abs(s - target) < Math.abs(best.h - target)) best = { level: lv, h: s };
  }
  if (!best) {
    console.log(`fase ${n}: endurecer falhou`);
    return null;
  }
  const f = features(best.level)!;
  console.log(`fase ${n}: ${now.toFixed(1)} → ${best.h.toFixed(1)} (meta ${target.toFixed(1)}), peças ${pieces(best.level).length} (antes ${pieces(start).length})`);
  console.log(ascii(best.level, solve(best.level)!));
  return { ...best.level, id: start.id, difficulty: pips(difficulty(f)) };
}

const [cmd, arg] = process.argv.slice(2);
if (!cmd) {
  for (const n of BOSSES) console.log(`fase ${n}: nota ${score(n).toFixed(1)}, meta ${goal(n).toFixed(1)}${edits[n] ? ' (editada no celular)' : ''}`);
} else if (cmd === 'run') {
  const list = arg ? arg.split(',').map(Number) : BOSSES;
  let out: Record<string, Level> = {};
  try {
    out = JSON.parse(readFileSync(outFile, 'utf8')) as Record<string, Level>;
  } catch {
    /* primeira vez */
  }
  for (const n of list) {
    const lv = boss(n);
    if (lv) out[n] = lv;
  }
  mkdirSync(new URL('.', outFile), { recursive: true });
  writeFileSync(outFile, JSON.stringify(out));
} else if (cmd === 'apply') {
  const out = JSON.parse(readFileSync(outFile, 'utf8')) as Record<string, Level>;
  for (const [k, lv] of Object.entries(out)) {
    levels[Number(k) - 1] = lv;
    delete edits[k];
  }
  writeFileSync(new URL('levels.json', dir), JSON.stringify(levels) + '\n');
  writeFileSync(new URL('edits.json', dir), JSON.stringify(edits, null, 2) + '\n');
  console.log(`aplicadas: ${Object.keys(out).join(', ')}`);
}
