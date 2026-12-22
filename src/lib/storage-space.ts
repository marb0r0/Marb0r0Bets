/**
 * O navegador dá cerca de 5 MB a toda a aplicação. As cópias de dados da internet cabem num limite próprio
 * e são as primeiras a sair quando falta espaço: apostas, banca e histórico nunca podem perder o lugar para elas.
 */
export const DISPOSABLE_PREFIXES = [
  "marb0ro-bets:espn-cache:v1:",
  "marb0ro-bets:board-snapshot:v1:",
  "marb0ro-bets:ms-board:v1:",
];
/** Caracteres para todas as cópias temporárias em conjunto. */
export const DISPOSABLE_BUDGET = 1_500_000;

type Area = Pick<Storage, "length" | "key" | "getItem" | "removeItem">;
const isDisposable = (key: string) => DISPOSABLE_PREFIXES.some((prefix) => key.startsWith(prefix));

/** Apaga as cópias mais antigas até caberem em `budget`. Devolve quantas apagou. */
export function trimDisposable(area: Area, budget: number, keep = ""): number {
  const items: Array<{ key: string; size: number; savedAt: number }> = [];
  for (let i = 0; i < area.length; i++) {
    const key = area.key(i);
    if (!key || key === keep || !isDisposable(key)) continue;
    const raw = area.getItem(key) ?? "";
    items.push({ key, size: key.length + raw.length, savedAt: Number(/"savedAt":(\d+)/.exec(raw)?.[1] ?? 0) });
  }
  let used = items.reduce((sum, item) => sum + item.size, 0);
  let removed = 0;
  for (const item of items.sort((a, b) => a.savedAt - b.savedAt)) {
    if (used <= budget) break;
    area.removeItem(item.key);
    used -= item.size;
    removed++;
  }
  return removed;
}

/** Envolve a gravação: sem espaço, liberta cópias temporárias e volta a tentar uma vez. */
export function guardedSetItem(area: Area, write: (key: string, value: string) => void, key: string, value: string): void {
  if (isDisposable(key)) {
    const size = key.length + value.length;
    if (size > DISPOSABLE_BUDGET / 2) return;
    trimDisposable(area, DISPOSABLE_BUDGET - size, key);
    write(key, value);
    return;
  }
  try {
    write(key, value);
  } catch (error) {
    if (trimDisposable(area, 0) === 0) throw error;
    write(key, value);
  }
}

/** Aplica a regra a todas as gravações da aplicação e arruma o que versões anteriores deixaram. */
export function installStorageGuard(): void {
  try {
    const area = window.localStorage;
    const native = Storage.prototype.setItem;
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if (this !== area) return native.call(this, key, value);
      guardedSetItem(this, (k, v) => native.call(this, k, v), String(key), String(value));
    };
    trimDisposable(area, DISPOSABLE_BUDGET);
  } catch {
    // Armazenamento bloqueado pelo navegador: a aplicação continua só em memória.
  }
}
