/** Idade dos dados ao vivo, partilhada pelos cartões. Com os dados parados, as sugestões ao vivo param também. */
import { useSyncExternalStore } from "react";

export const LIVE_STALE_MS = 3 * 60_000;
let updatedAt = 0;
let timer: number | null = null;
const listeners = new Set<() => void>();
export const isLiveStale = (at: number, now: number): boolean => at > 0 && now - at > LIVE_STALE_MS;

export function setFeedTime(iso: string | undefined): void {
  const at = iso ? Date.parse(iso) : NaN;
  updatedAt = Number.isFinite(at) ? at : 0;
  listeners.forEach((notify) => notify());
}
function subscribe(notify: () => void) {
  listeners.add(notify);
  timer ??= window.setInterval(() => listeners.forEach((l) => l()), 20_000);
  return () => {
    listeners.delete(notify);
    if (!listeners.size && timer !== null) { window.clearInterval(timer); timer = null; }
  };
}
export const useLiveStale = (): boolean => useSyncExternalStore(subscribe, () => isLiveStale(updatedAt, Date.now()), () => false);
