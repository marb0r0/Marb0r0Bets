/** A conversa das apostas ao vivo no aparelho: uma só leitura para o menu, para a página e para os resultados. */
import type { Feed } from "./conversa.ts";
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
    if (next && Array.isArray(next.apostas) && (!feed || next.em >= feed.em)) feed = next;
    failed = !next;
  } catch { failed = true; }
  at = Date.now();
  tellAll();
  return feed;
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
  return seen && feed ? [...feed.apostas, ...(feed.multiplas ?? [])].filter((t) => t.em > seen).length : 0;
}
