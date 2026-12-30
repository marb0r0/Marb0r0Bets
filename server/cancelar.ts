/** O administrador tira uma mensagem da página Ao vivo e do Telegram. Uma aposta cancelada continua a contar nos resultados. */
import { DAY, sharedStore, type Store } from "./memoria.ts";
import type { Bot } from "./telegram-cartoes.ts";

const KEEP = 10 * DAY, MOST = 300;
type Saved = { id: string; em: number };
const ownStore = (): Store => sharedStore("canceladas-v1");
const readAll = async (store: Store): Promise<Saved[]> => { const list = await store.get<Saved[]>("lista"); return Array.isArray(list) ? list : []; };
export const cancelledLines = async (store: Store = ownStore()): Promise<string[]> => (await readAll(store).catch(() => [])).map((c) => c.id);
/** Apostas, resultados, múltiplas, acontecimentos e resumos. As mensagens escritas têm o seu próprio apagar. */
const LINE = /^(?!w:)[^\s\u0000-\u001f][^\u0000-\u001f]{1,239}$/;
/** `null` se a linha não serve. Primeiro esconde-se na app; no Telegram apaga-se onde ainda deixar. */
export async function cancelLine(id: string, options: { store?: Store; cards?: Store; send?: Bot; now?: number } = {}): Promise<{ telegram: number; falhou: number } | null> {
  if (!LINE.test(id)) return null;
  const store = options.store ?? ownStore(), now = options.now ?? Date.now(), list = await readAll(store);
  if (!list.some((c) => c.id === id)) await store.set("lista", [...list.filter((c) => now - c.em < KEEP * 1000), { id, em: now }].slice(-MOST), KEEP);
  // Só se carrega quando é preciso: puxa os desenhos dos cartões.
  return (await import("./telegram-cartoes.ts")).takeBack(id, { store: options.cards, send: options.send });
}
