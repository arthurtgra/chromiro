import type { PostHog } from 'posthog-js';
import type { Game } from './game.ts';
import { minMoves } from './core/solver.ts';
import type { Level } from './core/types.ts';
import { cachedHints } from './hints.ts';
import { perfStats, resetStats } from './perf.ts';
import { playerId, playerName, whenNamed } from './player.ts';

// Chave pública do projeto PostHog (phc_...), vinda do build. Sem chave (dev local) nada é enviado.
const KEY = import.meta.env.VITE_POSTHOG_KEY as string | undefined;
const HOST = (import.meta.env.VITE_POSTHOG_HOST as string | undefined) || 'https://us.i.posthog.com';

const BUILD = (import.meta.env.VITE_BUILD as string | undefined) ?? 'dev';

// Aparelhos do dono: abrir o jogo uma vez com ?internal=1 marca o aparelho (?internal=0 desmarca).
const INTERNAL_KEY = 'chromira.internal';
const internal = ((): boolean => {
  try {
    const q = new URLSearchParams(location.search).get('internal');
    if (q === '1') localStorage.setItem(INTERNAL_KEY, '1');
    if (q === '0') localStorage.removeItem(INTERNAL_KEY);
    return localStorage.getItem(INTERNAL_KEY) === '1';
  } catch {
    return false;
  }
})();

// Onde o jogo roda: app Android (TWA abre com ?source=twa e referrer android-app://), app instalado
// pela tela inicial (PWA) ou navegador. A marca do app fica salva: a navegação interna perde a query.
const PLATFORM_KEY = 'chromira.platform';
const platform = ((): 'android_app' | 'pwa' | 'web' => {
  try {
    const twa = new URLSearchParams(location.search).get('source') === 'twa' || document.referrer.startsWith('android-app://');
    if (twa) localStorage.setItem(PLATFORM_KEY, 'android_app');
    if (localStorage.getItem(PLATFORM_KEY) === 'android_app') return 'android_app';
  } catch {
    // sem localStorage: segue para as outras checagens
  }
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  return standalone ? 'pwa' : 'web';
})();

// Identifica o conteúdo da fase (FNV-1a): a mesma posição com outra fase vira outro hash.
function levelHash(level: Level): string {
  const text = JSON.stringify({ w: level.w, h: level.h, cells: level.cells, start: level.start });
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

// Menor número de toques do início até alguma solução (das que o worker da dica já achou).
function minMovesOf(level: Level): number | null {
  const sols = cachedHints(level);
  if (!sols || sols.length === 0) return null;
  return Math.min(...sols.map((s) => minMoves(level, s.rots)));
}

const ATTEMPTS_KEY = 'chromira.attempts.v1';
function bumpAttempt(id: number): number {
  try {
    const all = JSON.parse(localStorage.getItem(ATTEMPTS_KEY) ?? '{}') as Record<string, number>;
    all[id] = (all[id] ?? 0) + 1;
    localStorage.setItem(ATTEMPTS_KEY, JSON.stringify(all));
    return all[id];
  } catch {
    return 1;
  }
}

let ph: PostHog | null = null;
const queue: [string, Record<string, unknown> | undefined][] = [];
const errorsSeen = new Set<string>();
const pendingErrors: unknown[] = [];

// Erro no quadro: vai para o PostHog ($exception) uma vez por mensagem por sessão.
export function reportError(err: unknown): void {
  const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  if (errorsSeen.has(msg)) return;
  errorsSeen.add(msg);
  console.error(err);
  if (ph) ph.captureException(err instanceof Error ? err : new Error(msg));
  else if (KEY) pendingErrors.push(err);
}

// Modo desenvolvedor não entra nas métricas: são jogadas de teste.
export function setupAnalytics(game: Game, dev: boolean): void {
  if (!KEY || dev || import.meta.env.DEV) return;
  // Carregado à parte, depois do jogo: não atrasa a abertura.
  void import('posthog-js').then(({ default: posthog }) => {
    posthog.init(KEY, {
      api_host: HOST,
      person_profiles: 'identified_only',
      autocapture: false,
      capture_pageview: true,
      capture_pageleave: true,
      persistence: 'localStorage',
      // Só os eventos de fase: sem gravação de tela (capturar o canvas pesava no celular), mapa de
      // cliques, medidas da página, pesquisas ou flags, e sem baixar scripts extras.
      disable_session_recording: true,
      capture_heatmaps: false,
      capture_dead_clicks: false,
      capture_performance: false,
      rageclick: false,
      disable_surveys: true,
      disable_web_experiments: true,
      disable_product_tours: true,
      disable_conversations: true,
      advanced_disable_flags: true,
      disable_external_dependency_loading: true,
    });
    ph = posthog;
    posthog.register({ platform });
    if (internal) posthog.register({ is_internal: true });
    const name = playerName();
    if (name) posthog.identify(playerId(), { name });
    for (const [e, p] of queue.splice(0)) posthog.capture(e, p);
    for (const err of pendingErrors.splice(0)) posthog.captureException(err instanceof Error ? err : new Error(String(err)));
  });

  whenNamed((name) => ph?.identify(playerId(), { name }));

  // Eventos de fase (nomes fixos): level_start quando a fase fica visível e jogável, level_complete na
  // vitória, level_left ao sair (outra fase, menu de fases, app em segundo plano). Tempo = active_seconds,
  // que para com menu, apresentação de peça e página escondida.
  let started = false; // level_start enviado nesta abertura da fase
  let ended = false; // complete ou saída por troca de fase: nada mais desta abertura
  let hiddenLeft = false; // saída enviada ao esconder a página; se a pessoa voltar, a fase continua
  let attempt = 0;
  let replay = false;
  let hints = 0;
  let undos = 0;
  let resets = 0;
  // Antigo ("Level N complete"/"Level N left", seconds desde a abertura): mantido por uma versão.
  let legacyAt = performance.now();
  let legacyEnded = false;

  const props = (): Record<string, unknown> => {
    const level = game.levelData;
    return {
      level: game.current + 1,
      level_id: game.levelId,
      level_hash: levelHash(level),
      difficulty: game.difficulty(game.current),
      attempt,
      is_replay: replay,
      active_seconds: Math.round(game.activeMs / 100) / 10,
      first_move_seconds: game.firstMoveMs === null ? null : Math.round(game.firstMoveMs / 100) / 10,
      moves: game.moveCount,
      min_moves: minMovesOf(level),
      hints,
      undos,
      resets,
      build: BUILD,
      is_internal: internal,
      platform,
      ...perfStats(),
    };
  };

  const legacy = (outcome: 'complete' | 'left', beacon: boolean): void => {
    if (legacyEnded) return;
    const seconds = Math.round((performance.now() - legacyAt) / 1000);
    if (outcome === 'left' && game.moveCount === 0 && hints === 0 && seconds < 5) return;
    legacyEnded = true;
    const n = game.current + 1;
    track(
      `Level ${n} ${outcome}`,
      { level: n, level_id: game.levelId, outcome, difficulty: game.difficulty(game.current), seconds, moves: game.moveCount, hints, undos, resets },
      beacon,
    );
  };

  const left = (reason: 'navigate' | 'hidden', beacon = false): void => {
    if (!started || ended || hiddenLeft) return;
    if (reason === 'hidden') hiddenLeft = true;
    else ended = true;
    track('level_left', { ...props(), reason }, beacon);
    legacy('left', beacon);
  };

  game.onStart = () => {
    started = true;
    attempt = bumpAttempt(game.levelId);
    replay = game.done.has(game.current);
    track('level_start', props());
  };
  game.onLeave = () => left('navigate');
  const prevLoad = game.onLoad;
  game.onLoad = () => {
    prevLoad?.();
    resetStats();
    started = ended = hiddenLeft = false;
    hints = undos = resets = 0;
    legacyAt = performance.now();
    legacyEnded = false;
  };
  const prevWin = game.onWin;
  game.onWin = () => {
    prevWin?.();
    if (started && !ended) {
      ended = true;
      track('level_complete', props());
    }
    legacyEnded = false; // uma saída por esconder a página não apaga a vitória
    legacy('complete', false);
  };
  // No celular, esconder a página é o último aviso confiável (pagehide às vezes não chega).
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') left('hidden', true);
    else hiddenLeft = false;
  });

  countAction = (a) => {
    if (a === 'hint') hints++;
    else if (a === 'undo') undos++;
    else resets++;
  };
}

let countAction: (a: 'hint' | 'undo' | 'reset') => void = () => {};

export function trackAction(a: 'hint' | 'undo' | 'reset'): void {
  countAction(a);
}

export function track(event: string, props?: Record<string, unknown>, beacon = false): void {
  if (ph) ph.capture(event, props, beacon ? { transport: 'sendBeacon' } : undefined);
  else if (KEY) queue.push([event, props]);
}
