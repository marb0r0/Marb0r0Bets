/** Escolhas pessoais deste dispositivo. */
import type { TierId } from "./bet-tiers.ts";

export const PREFS_KEY = "marb0ro-bets:preferencias:v1";
export const THEME_KEY = "marb0ro-tema";
export type Theme = "dark" | "light";
export type ThemeChoice = Theme | "auto";
export type Prefs = { tier: TierId; reminder: 0 | 30 | 60 | 120; guideSeen: boolean; contrast: boolean; leagues: "todas" | "principais"; order: PickOrder; /** Equipa do escudo de fundo: vazio é a primeira que segues, "nenhum" desliga. */ crest: string; /** Como se veem as apostas ao vivo. Vazio: ainda não se escolheu, e a página pergunta. */ vivo: LiveView | "" };
export type LiveView = "conversa" | "tabela";
export type PickOrder = "best" | "time" | "chance" | "price";
const ORDERS: PickOrder[] = ["best", "time", "chance", "price"];
const TIER_IDS: TierId[] = ["cautelosas", "normais", "arriscadas"];

export function parsePrefs(raw: string | null): Prefs {
  let row: Partial<Prefs> | null = null;
  try { row = JSON.parse(raw ?? "null") as Partial<Prefs> | null; } catch { /* estragado: valores de origem */ }
  return {
    tier: TIER_IDS.includes(row?.tier as TierId) ? row!.tier! : "cautelosas",
    reminder: [0, 30, 60, 120].includes(row?.reminder as number) ? row!.reminder! : 60,
    guideSeen: row?.guideSeen === true,
    contrast: row?.contrast === true,
    leagues: row?.leagues === "principais" ? "principais" : "todas",
    order: ORDERS.includes(row?.order as PickOrder) ? row!.order! : "best",
    crest: typeof row?.crest === "string" ? row.crest.slice(0, 120) : "",
    vivo: row?.vivo === "conversa" || row?.vivo === "tabela" ? row.vivo : "",
  };
}
export function loadPrefs(): Prefs {
  try { return parsePrefs(window.localStorage.getItem(PREFS_KEY)); } catch { return parsePrefs(null); }
}
export const PREFS_EVENT = "marb0ro:preferencias";
export function savePrefs(change: Partial<Prefs>): Prefs {
  const next = { ...loadPrefs(), ...change };
  try { window.localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* sem espaço */ }
  window.dispatchEvent(new CustomEvent(PREFS_EVENT));
  return next;
}

export const applyContrast = (on: boolean): void => { document.documentElement.toggleAttribute("data-contraste", on); };
const darkQuery = () => window.matchMedia("(prefers-color-scheme: dark)");
export function loadThemeChoice(): ThemeChoice {
  try {
    const saved = window.localStorage.getItem(THEME_KEY);
    return saved === "dark" || saved === "light" ? saved : "auto";
  } catch { return "auto"; }
}
export function applyTheme(choice: ThemeChoice): Theme {
  try {
    if (choice === "auto") window.localStorage.removeItem(THEME_KEY);
    else window.localStorage.setItem(THEME_KEY, choice);
  } catch { /* a escolha dura até fechar a página */ }
  const theme = choice === "auto" ? (darkQuery().matches ? "dark" : "light") : choice;
  document.documentElement.dataset.theme = theme;
  return theme;
}
/** Segue o telemóvel (que pode mudar sozinho ao anoitecer) enquanto a escolha for "automático". */
export function followSystemTheme(onChange: (theme: Theme) => void): () => void {
  const query = darkQuery();
  const changed = () => { if (loadThemeChoice() === "auto") onChange(applyTheme("auto")); };
  query.addEventListener?.("change", changed);
  return () => query.removeEventListener?.("change", changed);
}
