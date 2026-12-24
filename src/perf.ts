import { CONFIG, runtime } from './config.ts';

// Qualidade de desenho. Alta = valores do config; média e baixa desenham menos pixels e curvas mais
// grossas. Desce sozinha quando o aparelho não acompanha; nunca sobe sozinha na mesma sessão.
export type Quality = 'high' | 'medium' | 'low';
const ORDER: Quality[] = ['high', 'medium', 'low'];
const LEVELS: Record<Quality, { dpr: number; step: number; softSteps: number }> = {
  high: { dpr: CONFIG.maxDpr, step: CONFIG.beam.waves.step, softSteps: CONFIG.beam.softSteps },
  medium: { dpr: 1.5, step: 0.08, softSteps: CONFIG.beam.softSteps },
  low: { dpr: 1.25, step: 0.1, softSteps: 1 },
};
const KEY = 'chromira.quality.v1';

function stored(): Quality {
  try {
    const q = localStorage.getItem(KEY) as Quality | null;
    return q && ORDER.includes(q) ? q : 'high';
  } catch {
    return 'high';
  }
}

export let quality: Quality = stored();

function apply(q: Quality): void {
  quality = q;
  Object.assign(runtime, LEVELS[q]);
}
apply(quality);

function lower(): boolean {
  const i = ORDER.indexOf(quality);
  if (i >= ORDER.length - 1) return false;
  apply(ORDER[i + 1]!);
  try {
    localStorage.setItem(KEY, quality);
  } catch {
    /* sem armazenamento: vale só nesta sessão */
  }
  return true;
}

const median = (xs: number[]): number => quantile(xs, 0.5);
function quantile(xs: number[], q: number): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
}

// Ritmo: mede a frequência da tela (mediana dos intervalos entre quadros do navegador) e desenha a cada
// `divisor` quadros. 60 Hz e 90 Hz desenham em todos; 120 Hz em um sim, um não (60); 144 Hz a 72.
// Antes, o limite por tempo derrubava 90 Hz para 45 e 144 Hz para 48.
export class Pacer {
  hz = 60;
  divisor = 1;
  private deltas: number[] = [];
  private lastRaf = 0;
  private tick = 0;
  private sinceCalc = 0;

  shouldDraw(t: number): boolean {
    const d = this.lastRaf ? t - this.lastRaf : 0;
    this.lastRaf = t;
    if (d > 3 && d < 60) {
      this.deltas.push(d);
      if (this.deltas.length > 32) this.deltas.shift();
    }
    if (this.deltas.length >= 30 && ++this.sinceCalc >= 60) {
      this.sinceCalc = 0;
      this.hz = Math.round(1000 / median(this.deltas));
      const div = Math.max(1, Math.floor(this.hz / CONFIG.maxFps + 0.1));
      if (div !== this.divisor) {
        this.divisor = div;
        this.tick = 0;
      }
    }
    this.tick++;
    return this.tick % this.divisor === 0;
  }

  // Intervalo esperado entre dois quadros desenhados.
  get expectedMs(): number {
    return (1000 / this.hz) * this.divisor;
  }
}

export const pacer = new Pacer();

// Vigia o tempo entre quadros desenhados: se o p75 passa de 1,4× o esperado por 2 s, desce a qualidade.
export class Governor {
  private samples: number[] = [];
  private windowAt = 0;
  private graceUntil = 0;

  private readonly onChange: () => void;

  constructor(onChange: () => void) {
    this.onChange = onChange;
  }

  // Depois de abrir, voltar do segundo plano ou trocar a qualidade: o aparelho ainda está se ajustando.
  grace(t: number, ms = 2000): void {
    this.graceUntil = t + ms;
    this.samples = [];
    this.windowAt = 0;
  }

  sample(t: number, interval: number, expected: number): void {
    if (t < this.graceUntil) return;
    if (interval > 250) return this.grace(t); // aba escondida, alerta do sistema: não é lentidão
    if (!this.windowAt) this.windowAt = t;
    this.samples.push(interval);
    if (t - this.windowAt < 2000) return;
    const slow = quantile(this.samples, 0.75) > expected * 1.4;
    this.samples = [];
    this.windowAt = t;
    if (slow && lower()) {
      this.onChange();
      this.grace(t, 3000);
    }
  }
}

// Medidas por fase, para o PostHog: intervalos entre quadros desenhados desde que a fase abriu.
const intervals: number[] = [];
export function recordInterval(ms: number): void {
  if (ms > 250) return;
  intervals.push(ms);
  if (intervals.length > 20000) intervals.splice(0, 10000);
}
export function resetStats(): void {
  intervals.length = 0;
}
export function perfStats(): Record<string, number | string> {
  const p50 = median(intervals);
  return {
    fps_p50: p50 ? Math.round(1000 / p50) : 0,
    frame_ms_p95: Math.round(quantile(intervals, 0.95) * 10) / 10,
    quality,
    refresh_hz: pacer.hz,
    dpr: Math.min(runtime.dpr, window.devicePixelRatio || 1),
  };
}
