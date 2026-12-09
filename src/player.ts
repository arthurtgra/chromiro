// Nome do jogador (opcional): pedido uma vez no primeiro Play, pode ser trocado no menu. Guardado no
// aparelho com um id aleatório; o PostHog identifica a pessoa por esse id e mostra o nome.
const NAME = 'chromira.player.name';
const ASKED = 'chromira.player.asked';
const ID = 'chromira.player.id';

function get(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}

function set(k: string, v: string): void {
  try {
    localStorage.setItem(k, v);
  } catch {
    // armazenamento bloqueado: o nome vale só nesta sessão
  }
}

export const playerName = (): string | null => get(NAME);
export const nameAsked = (): boolean => get(ASKED) !== null || get(NAME) !== null;

export function playerId(): string {
  let id = get(ID);
  if (!id) {
    id = `player-${crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)}`;
    set(ID, id);
  }
  return id;
}

let onName: (name: string) => void = () => {};
export const whenNamed = (f: (name: string) => void): void => {
  onName = f;
};

export function savePlayerName(name: string | null): void {
  set(ASKED, '1');
  const n = name?.trim().slice(0, 24);
  if (!n) return;
  set(NAME, n);
  onName(n);
}
