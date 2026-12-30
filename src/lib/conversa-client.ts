/** A conversa das apostas ao vivo no aparelho: uma só leitura para o menu, para a página e para os resultados. */
import type { Feed } from "./conversa.ts";
import type { OwnerMessage } from "./mensagens.ts";
import { timeoutSignal } from "./timeout-signal.ts";

const EVERY = 30_000, BACKGROUND = 60_000, FRESH = 20_000;
let feed: Feed | null = null, failed = false, at = 0, task: Promise<Feed | null> | null = null, timer = 0, open = 0;
const listeners = new Set<() => void>();
const tellAll = () => { for (const tell of listeners) tell(); };

async function read(): Promise<Feed | null> {
  try {
    const response = await fetch("/api/conversa", { signal: timeoutSignal(25_000) });
    const next = response.ok ? ((await response.json()) as { conversa?: Feed }).conversa : null;
    // Uma cópia mais velha, vinda de uma cache pelo caminho, não substitui a que já se vê.
    if (next && Array.isArray(next.apostas) && (!feed || next.em >= feed.em)) feed = withOwn(next);
    failed = !next;
  } catch { failed = true; }
  at = Date.now();
  tellAll();
  return feed;
}
// A resposta pode vir de uma cópia com uns segundos: o que se acabou de escrever ou apagar aqui manda.
let written: OwnerMessage[] = [];
const erased = new Set<string>(), cancelled = new Set<string>();
function withOwn(next: Feed): Feed {
  const list = next.mensagens ?? [], known = new Set(list.map((m) => m.id));
  written = written.filter((m) => !known.has(m.id) && Date.now() - Date.parse(m.em) < 120_000);
  return { ...next, ...(cancelled.size || next.canceladas ? { canceladas: [...new Set([...(next.canceladas ?? []), ...cancelled])] } : {}), mensagens: [...list, ...written].filter((m) => !erased.has(m.id)) };
}
const refresh = () => { if (feed) feed = withOwn(feed); tellAll(); };
/** Só com a conta de administrador: o servidor recusa qualquer outra. Devolve a quantas conversas do Telegram chegou. */
export async function writeMessage(id: string, texto: string): Promise<{ telegram: number } | { erro: string }> {
  try {
    const response = await fetch("/api/conversa", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, texto }), signal: timeoutSignal(40_000) });
    const data = (await response.json().catch(() => ({}))) as { mensagem?: OwnerMessage; telegram?: number };
    if (response.ok && data.mensagem) { written = [...written, data.mensagem]; refresh(); return { telegram: data.telegram ?? 0 }; }
    return { erro: response.status === 401 || response.status === 403 ? "Só a conta de administrador pode escrever. Volta a entrar." : response.status === 429 ? "Muitas mensagens seguidas. Espera um minuto." : "Não consegui publicar. Tenta outra vez." };
  } catch { return { erro: "Sem resposta do servidor. Podes tentar outra vez: não sai repetida." }; }
}
export async function eraseMessage(id: string): Promise<boolean> {
  try {
    const response = await fetch(`/api/conversa?mensagem=${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin", signal: timeoutSignal(40_000) });
    if (!response.ok && response.status !== 404) return false;
    erased.add(id); written = written.filter((m) => m.id !== id); refresh();
    return true;
  } catch { return false; }
}
/** Tira uma linha da conversa e do Telegram. Só o administrador: o servidor confirma quem é. */
export async function cancelLine(id: string): Promise<{ telegram: number; falhou: number } | null> {
  try {
    const response = await fetch(`/api/conversa?linha=${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin", signal: timeoutSignal(40_000) });
    if (!response.ok) return null;
    const done = (await response.json().catch(() => ({}))) as { telegram?: number; falhou?: number };
    cancelled.add(id);
    // Deixa ler o que aconteceu no Telegram antes de a mensagem sair do ecrã.
    window.setTimeout(refresh, done.falhou ? 4000 : 0);
    return { telegram: done.telegram ?? 0, falhou: done.falhou ?? 0 };
  } catch { return null; }
}
export function readConversa(): Promise<Feed | null> {
  if (feed && Date.now() - at < FRESH) return Promise.resolve(feed);
  task ??= read().finally(() => { task = null; });
  return task;
}
const loop = () => {
  window.clearTimeout(timer);
  if (!document.hidden) void readConversa();
  if (listeners.size) timer = window.setTimeout(loop, open ? EVERY : BACKGROUND);
};
const back = () => { if (!document.hidden) loop(); };
/** `front`: a página da conversa está aberta e quer novidades mais depressa. */
export function subscribeConversa(tell: () => void, front = false): () => void {
  listeners.add(tell);
  if (front) open += 1;
  if (listeners.size === 1) document.addEventListener("visibilitychange", back);
  if (listeners.size === 1 || front) loop();
  return () => {
    listeners.delete(tell);
    if (front) open -= 1;
    if (!listeners.size) { window.clearTimeout(timer); document.removeEventListener("visibilitychange", back); }
  };
}
export const currentFeed = (): Feed | null => feed;
export const feedFailed = (): boolean => failed;

const SEEN_KEY = "marb0ro-bets:conversa-vista:v1";
export const seenAt = (): string => { try { return window.localStorage.getItem(SEEN_KEY) ?? ""; } catch { return ""; } };
export function markSeen(em: string): void { try { if (em > seenAt()) window.localStorage.setItem(SEEN_KEY, em); } catch { /* sem espaço: volta a mostrar o número */ } tellAll(); }
/** Apostas que chegaram desde a última visita. Na primeira vez não há nada por ler. */
export function unread(): number {
  const seen = seenAt();
  return seen && feed ? [...feed.apostas, ...(feed.multiplas ?? []), ...(feed.mensagens ?? [])].filter((t) => t.em > seen).length : 0;
}
