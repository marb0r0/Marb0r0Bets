/** Registo deste aparelho para receber avisos com a app fechada. */
import { useEffect, useState } from "react";
import { ALERTS_EVENT, loadAlerts } from "./avisos-prefs";
import type { OwnBet } from "./aposta-agora";
import { isNotifyEnabled } from "./app-notifications";
import { getFavorites } from "./favoritos";
import { timeoutSignal } from "./timeout-signal";

export type PushState = {
  /** Este aparelho recebe avisos com a app fechada. */
  registado: boolean;
  /** O relógio que os envia está a funcionar. */
  relogio: boolean;
  /** Última vez que o relógio passou, em milissegundos. */
  passou?: number;
  /** Porque não deu para registar, ou como correu o aviso de teste. */
  nota?: string;
};
let state: PushState = { registado: false, relogio: false };
const listeners = new Set<(next: PushState) => void>();
const update = (change: Partial<PushState>) => { state = { ...state, ...change }; listeners.forEach((l) => l(state)); };
/** Quando o servidor trata dos avisos, a app aberta mostra só o cartão dela e não repete o do sistema. */
export const pushCovers = (): boolean => state.registado && state.relogio;
export function usePushState(): PushState {
  const [own, setOwn] = useState(state);
  useEffect(() => { listeners.add(setOwn); setOwn(state); return () => { listeners.delete(setOwn); }; }, []);
  return own;
}

export const pushSupported = (): boolean => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const worker = (): Promise<ServiceWorkerRegistration | null> =>
  Promise.race([navigator.serviceWorker.ready, new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 8000))]);
const bytes = (key: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(key.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
const sameKey = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((v, i) => v === b[i]);
const call = async <T,>(path: string, body?: unknown): Promise<T | null> => {
  try {
    const response = await fetch(`/api/avisos/${path}`, body === undefined ? { signal: timeoutSignal(10_000) } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: timeoutSignal(15_000) });
    return response.ok ? ((await response.json()) as T) : null;
  } catch { return null; }
};

const SENT_KEY = "marb0ro-bets:avisos-registo:v1";
const remember = (value: { marca: string; em: number } | null) => { try { if (value) window.localStorage.setItem(SENT_KEY, JSON.stringify(value)); else window.localStorage.removeItem(SENT_KEY); } catch { /* sem espaço */ } };
const last = (): { marca: string; em: number } | null => { try { return JSON.parse(window.localStorage.getItem(SENT_KEY) ?? "null"); } catch { return null; } };
let running: Promise<void> = Promise.resolve();
/** Põe o servidor a par do que esta pessoa quer. `teste` pede um aviso de exemplo. */
export function syncPush(jogos: string[], apostas: OwnBet[], teste = false): Promise<void> {
  running = running.then(() => sync(jogos, apostas, teste)).catch(() => undefined);
  return running;
}
async function sync(jogos: string[], apostas: OwnBet[], teste: boolean): Promise<void> {
  if (!pushSupported()) return;
  const registration = await worker();
  if (!registration) { update({ nota: "A app ainda está a preparar-se. Fecha-a, volta a abrir e tenta outra vez." }); return; }
  let sub = await registration.pushManager.getSubscription();
  if (!isNotifyEnabled(window.localStorage)) {
    if (sub) { await call("sair", { endpoint: sub.endpoint }); await sub.unsubscribe().catch(() => false); }
    remember(null);
    update({ registado: false });
    return;
  }
  const status = await call<{ chave: string | null; relogio: boolean; passou?: number }>("estado");
  if (!status?.chave) { update({ relogio: false, nota: "O servidor não respondeu. Tenta outra vez daqui a pouco." }); return; }
  const key = bytes(status.chave);
  if (sub && !sameKey(sub.options.applicationServerKey, key)) { await sub.unsubscribe().catch(() => false); sub = null; }
  try { sub ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); }
  catch { update({ registado: false, relogio: status.relogio, nota: "O telemóvel recusou o registo. Confirma nas definições dele que os avisos da app estão permitidos." }); return; }
  const { endpoint, keys } = sub.toJSON();
  const body = { sub: { endpoint, keys }, prefs: loadAlerts(), favoritos: getFavorites().map(({ name, slug, country, id, match }) => ({ name, slug, country, id, match })), jogos, apostas };
  const marca = JSON.stringify(body), before = last();
  // A cópia do servidor pode perder-se: volta a registar-se de seis em seis horas mesmo sem novidades.
  const fresh = before?.marca === marca && Date.now() - before.em < 6 * 3_600_000;
  const done = fresh && !teste ? { ok: true } : await call<{ ok: boolean; teste?: boolean }>("registar", { ...body, teste });
  if (done && (!fresh || teste)) remember({ marca, em: Date.now() });
  const sent = done && "teste" in done ? (done as { teste?: boolean }).teste : undefined;
  update({ registado: Boolean(done), relogio: status.relogio, passou: status.passou, nota: !done ? "Não consegui registar este aparelho. Tenta outra vez daqui a pouco." : !teste ? undefined : sent ? "Aviso de teste enviado. Deve aparecer dentro de segundos." : "O registo ficou feito, mas o aviso de teste não saiu." });
}

export const PUSH_CHANGED = "marb0ro:avisos-ligados";
/** Mantém o registo a par das equipas, do boletim e das escolhas, e vê de vez em quando se o relógio anda. */
export function usePushSync(ready: boolean, jogos: string[], apostas: OwnBet[], favorites: unknown): void {
  const key = jogos.join("|");
  useEffect(() => {
    if (!ready || !pushSupported()) return;
    let timer = 0;
    const soon = () => { window.clearTimeout(timer); timer = window.setTimeout(() => void syncPush(key ? key.split("|") : [], apostas), 2500); };
    const changed = (event: Event) => { window.clearTimeout(timer); void syncPush(key ? key.split("|") : [], apostas, (event as CustomEvent<boolean>).detail === true); };
    soon();
    const every = window.setInterval(() => { if (!document.hidden) soon(); }, 5 * 60_000);
    window.addEventListener(ALERTS_EVENT, soon);
    window.addEventListener(PUSH_CHANGED, changed);
    return () => { window.clearTimeout(timer); window.clearInterval(every); window.removeEventListener(ALERTS_EVENT, soon); window.removeEventListener(PUSH_CHANGED, changed); };
  }, [ready, key, apostas, favorites]);
}
