import type { Level } from './core/types.ts';
import { Game } from './game.ts';
import { onPointer } from './input.ts';
import { CONFIG, runtime } from './config.ts';
import levelsJson from './levels/levels.json';
import { Feedback, feedbackEnabled, setupDev, setupFeedback } from './feedback.ts';
import { setupMenu } from './menu.ts';
import { applyEdits, EDIT_ICON, setupEditor } from './editor.ts';
import { pieceIcon } from './render/icon.ts';
import { loadSave } from './save.ts';
import { reportError, setupAnalytics, trackAction } from './analytics.ts';
import { Governor, pacer, recordInterval } from './perf.ts';
import '@fontsource-variable/outfit';
import './style.css';

const levels = levelsJson as unknown as Level[];
const original = structuredClone(levels); // versão gerada, para "Revert" no editor
applyEdits(levels); // edits.json + fases editadas guardadas neste aparelho
const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const muteBtn = document.querySelector<HTMLButtonElement>('#mute')!;
const ctx = canvas.getContext('2d')!;

const params = new URLSearchParams(location.search);
// Restos de versões antigas (?feedback=1) saem da barra de endereço.
if (params.has('feedback')) {
  params.delete('feedback');
  const q = params.toString();
  history.replaceState(null, '', location.pathname + (q ? `?${q}` : '') + location.hash);
}
const save = loadSave();
const game = new Game(levels);
game.debug = params.get('debug') === '1';
game.synth.muted = save.muted;
for (const d of save.done) game.done.add(d);
const urlLevel = Number(params.get('level'));
const fromUrl = Number.isInteger(urlLevel) && urlLevel > 0;
const fb = feedbackEnabled() ? new Feedback() : null;
game.unlockAll = fb !== null;
if (fb) (CONFIG.layout as { bottom: number }).bottom = 80; // espaço para a barra de feedback no canto inferior
const introEl = document.querySelector<HTMLElement>('#intro')!;
// Cartão por cima do jogo (a grade fica do mesmo tamanho), com o desenho da peça apresentada.
game.onIntro = (it) => {
  introEl.hidden = it === null;
  document.body.classList.toggle('intro-on', it !== null);
  if (!it) return;
  introEl.classList.toggle('top', game.introLow);
  introEl.querySelector('.intro-icon')!.replaceChildren(pieceIcon(it.cell, 54));
  introEl.querySelector('.intro-title')!.textContent = it.intro.title;
  introEl.querySelector('.intro-text')!.textContent = it.intro.text;
  introEl.style.animation = 'none';
  void introEl.offsetWidth; // reinicia a animação de entrada
  introEl.style.animation = '';
};
game.load(fromUrl ? urlLevel - 1 : save.level);
const menu = setupMenu(game, !fromUrl, fb ? (i) => fb.vote(i) : undefined);
setupDev(game);
const ed = fb
  ? setupEditor(game, original, (on) => {
      // A barra do editor ocupa mais espaço embaixo: a grade encolhe enquanto ele está aberto.
      (CONFIG.layout as { bottom: number }).bottom = on ? 205 : 80;
      game.relayout();
    })
  : null;
if (fb && ed) {
  const { refresh } = setupFeedback(game, fb);
  game.onLoad = refresh;
  // Lápis na barra do desenvolvedor: entra no modo de edição da fase atual.
  const edit = document.createElement('button');
  edit.setAttribute('aria-label', 'Edit level');
  edit.innerHTML = EDIT_ICON;
  edit.addEventListener('pointerdown', (e) => e.stopPropagation());
  edit.addEventListener('click', () => {
    game.synth.uiTap();
    ed.toggle();
  });
  document.querySelector('#fb')!.prepend(edit);
}

setupAnalytics(game, fb !== null);

// Barra de status, recorte da câmera e barra de navegação: o Android com o app instalado (e o iPhone)
// desenha a página por baixo delas (viewport-fit=cover). Medidas pelo CSS, que é quem conhece env().
const safeProbe = document.createElement('div');
safeProbe.style.cssText =
  'position:fixed;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)';
document.body.append(safeProbe);

let drewPaused = false; // com o jogo pausado, o último quadro já está na tela
function resize(): void {
  // Densidade limitada: iPhone tem 3x; 2x é quase igual na tela e desenha ~55% menos pixels.
  const dpr = Math.min(runtime.dpr, window.devicePixelRatio || 1);
  const w = document.documentElement.clientWidth || window.innerWidth;
  // iPhone com o app na tela inicial: ao abrir, innerHeight vem sem a altura da barra de status e
  // sobrava uma faixa vazia embaixo. Em retrato, a tela inteira é screen.height.
  const iosApp = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const portrait = window.innerHeight >= w;
  const h = iosApp && portrait ? Math.max(window.innerHeight, screen.height) : window.innerHeight;
  const cs = getComputedStyle(safeProbe);
  const inset = { top: parseFloat(cs.paddingTop) || 0, bottom: parseFloat(cs.paddingBottom) || 0 };
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  document.documentElement.style.setProperty('--hud-y', `${CONFIG.hud.y + inset.top}px`);
  game.resize(w, h, inset);
  introEl.classList.toggle('top', game.introLow);
  drewPaused = false; // canvas redimensionado fica em branco: desenha de novo mesmo pausado
}
// O app instalado no Android às vezes informa o tamanho final só depois de abrir: mede de novo.
window.addEventListener('resize', resize);
window.visualViewport?.addEventListener('resize', resize);
screen.orientation?.addEventListener('change', () => setTimeout(resize, 120));
window.addEventListener('pageshow', resize);
resize();
setTimeout(resize, 300);

function renderMute(): void {
  muteBtn.classList.toggle('muted', game.synth.muted);
  muteBtn.setAttribute('aria-pressed', String(game.synth.muted));
}
muteBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
muteBtn.addEventListener('click', () => {
  game.synth.unlock();
  game.setMuted(!game.synth.muted);
  renderMute();
});
renderMute();

onPointer(canvas, {
  down: (x, y) => (game.editing && ed ? ed.editor.press(x, y) : game.press(x, y)),
  move: (x, y) => (game.editing && ed ? ed.editor.dragTo(x, y) : game.dragTo(x, y)),
  up: () => (game.editing && ed ? ed.editor.release() : game.release()),
});

// Em tela de toque, pointerdown não conta como gesto para liberar áudio; pointerup/touchend contam.
// Android (tela cheia / app instalado) aceita travar em retrato; nos outros a tela #rotate cobre o jogo.
const lockPortrait = (): void => {
  const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
  o.lock?.('portrait').catch(() => {});
};
window.addEventListener('pointerup', lockPortrait, { once: true });

// Setas ao lado do número: anterior sempre que houver; seguinte só se já estiver liberada (no modo
// desenvolvedor todas estão). Escondidas durante a edição.
const prev = document.querySelector<HTMLButtonElement>('#prev')!;
const next = document.querySelector<HTMLButtonElement>('#next')!;
const undoBtn = document.querySelector<HTMLButtonElement>('#undo')!;
const resetBtn = document.querySelector<HTMLButtonElement>('#reset')!;
const hintBtn = document.querySelector<HTMLButtonElement>('#hint')!;
document.documentElement.style.setProperty('--step-dx', `${CONFIG.hud.stepDx}px`);
for (const [btn, d] of [
  [prev, -1],
  [next, 1],
] as const) {
  btn.addEventListener('pointerdown', (e) => e.stopPropagation());
  btn.addEventListener('click', () => {
    const i = game.current + d;
    if (i < 0 || i > game.unlocked) return;
    game.synth.uiTap();
    game.load(i);
  });
}
const undo = (): void => void (game.undo() && trackAction('undo'));
const reset = (): void => void (game.reset() && trackAction('reset'));
const hint = (): void => void game.requestHint().then((ok) => ok && trackAction('hint'));
for (const [btn, action] of [
  [undoBtn, undo],
  [resetBtn, reset],
  [hintBtn, hint],
] as const) {
  btn.addEventListener('pointerdown', (e) => e.stopPropagation());
  btn.addEventListener('click', () => {
    game.synth.unlock();
    action();
  });
}
function updateControls(): void {
  const busy = game.editing || game.won;
  prev.hidden = busy || game.current <= 0;
  next.hidden = busy || game.current >= game.unlocked;
  undoBtn.disabled = !game.canUndo;
  resetBtn.disabled = !game.canReset;
  hintBtn.disabled = game.editing || game.won;
}
game.onState = updateControls;
updateControls();

// Desktop: cursor de clique apenas sobre peças interativas.
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  const r = canvas.getBoundingClientRect();
  canvas.classList.toggle('interactive', game.isInteractiveAt(e.clientX - r.left, e.clientY - r.top));
});
canvas.addEventListener('pointerleave', () => canvas.classList.remove('interactive'));

// Atalhos de teclado (desktop).
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  const k = e.key.toLowerCase();
  if (k === 'escape') {
    menu.toggleMini();
    return;
  }
  if (menu.isOverlayOpen()) return;
  if (k === 'm') {
    game.synth.unlock();
    game.setMuted(!game.synth.muted);
    renderMute();
  } else if (k === 'z' && !e.shiftKey) {
    game.synth.unlock();
    undo();
  } else if (k === 'r' && !e.ctrlKey && !e.metaKey) {
    game.synth.unlock();
    reset();
  } else if (k === 'h') {
    game.synth.unlock();
    hint();
  } else if (e.key === 'ArrowLeft' && !game.editing && !game.won && game.current > 0) {
    game.synth.uiTap();
    game.load(game.current - 1);
  } else if (e.key === 'ArrowRight' && !game.editing && !game.won && game.current < game.unlocked) {
    game.synth.uiTap();
    game.load(game.current + 1);
  }
});

// Pausa áudio ao trocar de aba/app no celular.
document.addEventListener('visibilitychange', () => {
  game.synth.setSuspended(document.hidden);
});

void document.fonts.load(`${CONFIG.hud.numberWeight} ${CONFIG.hud.numberPx}px "Outfit Variable"`);

for (const ev of ['pointerup', 'touchend', 'click', 'keydown'] as const) {
  window.addEventListener(ev, () => game.synth.unlock(), { capture: true, passive: true });
}

let last = performance.now();
// Qualidade caiu: canvas na nova densidade (o resto lê `runtime` a cada quadro).
const governor = new Governor(() => resize());
governor.grace(performance.now(), 3000);
document.addEventListener('visibilitychange', () => governor.grace(performance.now()));
let lastDraw = 0;
function frame(t: number): void {
  // Próximo quadro agendado antes de tudo: um erro ao desenhar perde um quadro, não congela o jogo.
  requestAnimationFrame(frame);
  if (!pacer.shouldDraw(t)) return;
  const dt = Math.min(100, t - last);
  last = t;
  // Menu, tela inicial ou fim de fase por cima: desenha um quadro e para (volta ao mudar o tamanho).
  if (game.paused && drewPaused) return;
  drewPaused = game.paused;
  try {
    game.update(dt);
    game.render(ctx);
  } catch (err) {
    reportError(err);
  }
  if (!game.paused && lastDraw) {
    const interval = t - lastDraw;
    recordInterval(interval);
    governor.sample(t, interval, pacer.expectedMs);
  }
  lastDraw = game.paused ? 0 : t;
}
// Benchmark local (scripts de medida): só no servidor de desenvolvimento.
if (import.meta.env.DEV) Object.assign(window, { __game: game, __ctx: ctx, __runtime: runtime, __resize: resize });
requestAnimationFrame(frame);
