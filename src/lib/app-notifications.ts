import { pt } from "../pt/texto.ts";
import { gameUrl } from "./partilha.ts";
/** Notificações locais do browser (sem push server). */

export const NOTIFY_PREF_KEY = "marb0ro-bets:notify-enabled:v1";
export const NOTIFY_CATEGORIES_KEY = "marb0ro-bets:notify-categories:v1";
export const NOTIFY_DEDUP_KEY = "marb0ro-bets:notify-dedup:v1";

export type NotifyCategory = "tips" | "consensus" | "live" | "kickoff" | "settlement";

export type NotifyCategoryPrefs = Record<NotifyCategory, boolean>;

export const DEFAULT_NOTIFY_CATEGORIES: NotifyCategoryPrefs = {
  tips: true,
  consensus: true,
  live: true,
  kickoff: true,
  settlement: true,
};

const DEDUP_TTL_MS = 6 * 60 * 60 * 1000; // 6h
const DEDUP_MAX = 80;

export type NotifyPermission = "unsupported" | "default" | "granted" | "denied";

export function notificationSupport(): boolean {
  return typeof window !== "undefined" && typeof Notification !== "undefined";
}

export function getNotifyPermission(): NotifyPermission {
  if (!notificationSupport()) return "unsupported";
  return Notification.permission as NotifyPermission;
}

export function isNotifyEnabled(storage?: Storage | null): boolean {
  if (!notificationSupport()) return false;
  if (Notification.permission !== "granted") return false;
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    if (!store) return false;
    return store.getItem(NOTIFY_PREF_KEY) === "1";
  } catch {
    return false;
  }
}

export function setNotifyEnabled(enabled: boolean, storage?: Storage | null): void {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    if (!store) return;
    store.setItem(NOTIFY_PREF_KEY, enabled ? "1" : "0");
  } catch {
    /* storage */
  }
}

export function getNotifyCategoryPrefs(storage?: Storage | null): NotifyCategoryPrefs {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    if (!store) return { ...DEFAULT_NOTIFY_CATEGORIES };
    const raw = store.getItem(NOTIFY_CATEGORIES_KEY);
    if (!raw) return { ...DEFAULT_NOTIFY_CATEGORIES };
    const parsed = JSON.parse(raw) as Partial<NotifyCategoryPrefs>;
    return {
      tips: typeof parsed?.tips === "boolean" ? parsed.tips : true,
      consensus: typeof parsed?.consensus === "boolean" ? parsed.consensus : true,
      live: typeof parsed?.live === "boolean" ? parsed.live : true,
      kickoff: typeof parsed?.kickoff === "boolean" ? parsed.kickoff : true,
      settlement: typeof parsed?.settlement === "boolean" ? parsed.settlement : true,
    };
  } catch {
    return { ...DEFAULT_NOTIFY_CATEGORIES };
  }
}

export function setNotifyCategoryEnabled(
  category: NotifyCategory,
  enabled: boolean,
  storage?: Storage | null,
): NotifyCategoryPrefs {
  const next: NotifyCategoryPrefs = { ...getNotifyCategoryPrefs(storage), [category]: enabled };
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    if (store) store.setItem(NOTIFY_CATEGORIES_KEY, JSON.stringify(next));
  } catch {
    /* storage */
  }
  return next;
}

export async function requestNotifyPermission(): Promise<NotifyPermission> {
  if (!notificationSupport()) return "unsupported";
  if (Notification.permission === "granted") {
    setNotifyEnabled(true);
    return "granted";
  }
  if (Notification.permission === "denied") return "denied";
  try {
    const result = await Notification.requestPermission();
    if (result === "granted") setNotifyEnabled(true);
    return result as NotifyPermission;
  } catch {
    return "denied";
  }
}

type DedupMap = Record<string, number>;

function loadDedup(storage: Storage): DedupMap {
  try {
    const raw = storage.getItem(NOTIFY_DEDUP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as DedupMap;
    if (!parsed || typeof parsed !== "object") return {};
    const now = Date.now();
    const cleaned: DedupMap = {};
    for (const [k, ts] of Object.entries(parsed)) {
      if (typeof ts === "number" && now - ts < DEDUP_TTL_MS) cleaned[k] = ts;
    }
    return cleaned;
  } catch {
    return {};
  }
}

function saveDedup(storage: Storage, map: DedupMap): void {
  const entries = Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .slice(0, DEDUP_MAX);
  try {
    storage.setItem(NOTIFY_DEDUP_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // storage unavailable
  }
}

/** True se a chave ainda não foi notificada nesta janela TTL. */
export function claimNotifyKey(key: string, storage?: Storage | null): boolean {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    if (!store || !key) return false;
    const map = loadDedup(store);
    if (map[key]) return false;
    map[key] = Date.now();
    saveDedup(store, map);
    return true;
  } catch {
    return false;
  }
}

/** Pedido para abrir um endereço da app a partir de um aviso. */
export const OPEN_EVENT = "marb0ro:abrir";

export type LocalNotifyOptions = {
  title: string;
  body: string;
  tag?: string;
  /** Chave de deduplicação; se omitida usa tag ou title+body */
  dedupKey?: string;
  /** Emblema da equipa; sem ele aparece o símbolo da app. */
  icon?: string | null;
  /** O que abre ao tocar, dentro da app. */
  url?: string;
  storage?: Storage | null;
};

/**
 * Envia notificação local se permissão + preferência estiverem ativas.
 * Dedup evita spam da mesma tip nas próximas 6h.
 */
export function sendLocalNotification(opts: LocalNotifyOptions): boolean {
  if (!notificationSupport()) return false;
  if (Notification.permission !== "granted") return false;
  if (!isNotifyEnabled(opts.storage)) return false;

  const dedupKey = opts.dedupKey || opts.tag || `${opts.title}|${opts.body}`;
  if (!claimNotifyKey(dedupKey, opts.storage)) return false;

  const content = {
    body: pt(opts.body),
    tag: opts.tag || dedupKey.slice(0, 64),
    icon: opts.icon || "/pwa-192x192.png",
    badge: "/aviso-96.png",
    silent: false,
    // Um aviso que substitui outro volta a tocar.
    renotify: true,
    vibrate: [90, 50, 90],
    lang: "pt-PT",
    data: { url: opts.url ?? "/" },
  };
  // No iPhone e no Android só o service worker pode mostrar avisos.
  if (typeof navigator !== "undefined" && navigator.serviceWorker?.controller) {
    void navigator.serviceWorker.ready.then((worker) => worker.showNotification(pt(opts.title), content)).catch(() => undefined);
    return true;
  }
  try {
    const n = new Notification(pt(opts.title), content);
    n.onclick = () => {
      try {
        window.focus();
        if (opts.url) window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: opts.url }));
        n.close();
      } catch {
        /* */
      }
    };
    return true;
  } catch {
    return false;
  }
}

/** Avisa 15 minutos antes dos jogos das equipas seguidas. */
export function notifyKickoffs(
  matches: Array<{ id: string; home: string; away: string; league: string; kickoff: string; phase: string }>,
  storage?: Storage | null,
  now = Date.now(),
): number {
  if (!getNotifyCategoryPrefs(storage).kickoff) return 0;
  let sent = 0;
  for (const m of matches) {
    const minutes = Math.ceil((Date.parse(m.kickoff) - now) / 60_000);
    if (m.phase !== "pre" || !(minutes > 0 && minutes <= 15)) continue;
    if (sendLocalNotification({ title: `${m.home} – ${m.away}`, body: `Começa daqui a ${minutes} ${minutes === 1 ? "minuto" : "minutos"}. ${m.league}`, tag: `inicio-${m.id}`, url: gameUrl(m, ""), dedupKey: `inicio:${m.id}`, storage })) sent++;
  }
  return sent;
}

export function notifyActionableTips(
  tips: Array<{ match: string; selection: string; grade: string; odds: number; matchId: string; market: string }>,
  storage?: Storage | null
): number {
  if (!getNotifyCategoryPrefs(storage).tips) return 0;
  let sent = 0;
  for (const tip of tips) {
    if (tip.grade !== "A+" && tip.grade !== "A") continue;
    const ok = sendLocalNotification({
      title: `Tip ${tip.grade}: ${tip.selection}`,
      body: `${tip.match} · odd ${tip.odds.toFixed(2)}`,
      tag: `tip-${tip.matchId}-${tip.market}`,
      dedupKey: `tip:${tip.matchId}:${tip.market}`,
      storage,
    });
    if (ok) sent++;
  }
  return sent;
}

export function notifyStrongConsensus(
  items: Array<{ match: string; selection: string; probability: number; matchId: string }>,
  storage?: Storage | null
): number {
  if (!getNotifyCategoryPrefs(storage).consensus) return 0;
  let sent = 0;
  for (const item of items) {
    if (item.probability < 0.65) continue;
    const ok = sendLocalNotification({
      title: `${(item.probability * 100).toFixed(0)}% de probabilidade`,
      body: `${item.match} → ${item.selection}`,
      tag: `cons-${item.matchId}`,
      dedupKey: `cons:${item.matchId}`,
      storage,
    });
    if (ok) sent++;
  }
  return sent;
}
