/** Escolhas de alertas deste aparelho. */
import { DEFAULT_ALERTS, parseAlerts, type AlertPrefs } from "./avisos-regras.ts";
import { getNotifyCategoryPrefs } from "./app-notifications.ts";

const KEY = "marb0ro-bets:avisos:v1";
export const ALERTS_EVENT = "marb0ro:avisos";
export function loadAlerts(): AlertPrefs {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) return parseAlerts(JSON.parse(raw));
    // Quem já tinha desligado os golos ou o início mantém a escolha.
    const old = getNotifyCategoryPrefs(window.localStorage);
    return { ...DEFAULT_ALERTS, inicio: old.kickoff, marcador: old.live };
  } catch { return DEFAULT_ALERTS; }
}
export function saveAlerts(change: Partial<AlertPrefs>): AlertPrefs {
  const next = { ...loadAlerts(), ...change };
  try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* sem espaço */ }
  window.dispatchEvent(new CustomEvent(ALERTS_EVENT));
  return next;
}
