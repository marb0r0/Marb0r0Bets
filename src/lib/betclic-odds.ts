/** Odds da Betclic escritas pelo utilizador e a comparação com o preço de referência do mercado. */
import type { MatchView } from "./football.ts";

export const BETCLIC_ODDS_KEY = "marb0ro-bets:betclic-odds:v1";
export const BETCLIC_CHANGED_EVENT = "marb0ro:betclic-odds";
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

export type BetclicSide = "home" | "draw" | "away";
export type BetclicOdds = Partial<Record<BetclicSide, number>> & { updatedAt: string };
type Store = Record<string, BetclicOdds>;

/** Aceita vírgula ou ponto; devolve null se não for uma odd decimal plausível. */
export function parseOdd(text: string): number | null {
  const normalized = text.trim().replace(",", ".");
  if (!/^\d{1,4}(\.\d{1,3})?$/.test(normalized)) return null;
  const value = Number(normalized);
  return value > 1 && value <= 1000 ? value : null;
}

function loadAll(storage: Pick<Storage, "getItem">): Store {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(BETCLIC_ODDS_KEY) ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Store) : {};
  } catch {
    return {};
  }
}

export function loadBetclicOdds(storage: Pick<Storage, "getItem">, matchId: string): BetclicOdds | null {
  const entry = loadAll(storage)[matchId];
  return entry && typeof entry === "object" && (entry.home || entry.draw || entry.away) ? entry : null;
}

export function saveBetclicOdd(
  storage: Pick<Storage, "getItem" | "setItem">,
  matchId: string,
  side: BetclicSide,
  odd: number | null,
  now = Date.now()
): BetclicOdds | null {
  const all = Object.fromEntries(
    Object.entries(loadAll(storage)).filter(([, entry]) => now - Date.parse(entry?.updatedAt ?? "") < MAX_AGE_MS)
  ) as Store;
  const next: BetclicOdds = { ...all[matchId], updatedAt: new Date(now).toISOString() };
  if (odd === null) delete next[side];
  else next[side] = odd;
  const empty = next.home === undefined && next.draw === undefined && next.away === undefined;
  // Um jogo apagado fica marcado sem odds, para não voltar a aparecer vindo de outro aparelho.
  all[matchId] = next;
  try {
    storage.setItem(BETCLIC_ODDS_KEY, JSON.stringify(all));
  } catch {
    // Sem espaço no browser: a comparação continua visível, só não fica guardada.
  }
  return empty ? null : next;
}

const MAX_SYNCED = 300;
/** Junta as odds de dois aparelhos: em cada jogo fica a escrita mais recente. */
export function mergeBetclicOdds(local: unknown, remote: unknown, now = Date.now()): Store {
  const merged: Store = {};
  for (const source of [local, remote]) {
    if (!source || typeof source !== "object" || Array.isArray(source)) continue;
    for (const [id, raw] of Object.entries(source as Record<string, unknown>)) {
      if (!raw || typeof raw !== "object" || id.length > 80 || id === "__proto__") continue;
      const entry = raw as Record<string, unknown>;
      const at = Date.parse(String(entry.updatedAt ?? ""));
      if (!(now - at < MAX_AGE_MS)) continue;
      const clean: BetclicOdds = { updatedAt: new Date(at).toISOString() };
      for (const side of ["home", "draw", "away"] as const) {
        const odd = Number(entry[side]);
        if (odd > 1 && odd <= 1000) clean[side] = odd;
      }
      if (!merged[id] || at > Date.parse(merged[id].updatedAt)) merged[id] = clean;
    }
  }
  return Object.fromEntries(Object.entries(merged).sort((a, b) => b[1].updatedAt.localeCompare(a[1].updatedAt)).slice(0, MAX_SYNCED));
}
export const loadAllBetclicOdds = loadAll;

export type BetclicVerdict = {
  /** Retorno esperado se a probabilidade de referência estiver certa. */
  ev: number;
  /** Odd a partir da qual a Betclic paga acima da referência. */
  fairOdd: number;
  level: "above" | "level" | "below";
};

export type BetclicReference = { source: "market" | "model"; probabilities: Record<BetclicSide, number> };

/** Referência: mercado sem margem quando há odds de outra casa; caso contrário, só o modelo. */
export function betclicReference(match: Pick<MatchView, "consensus" | "modelRaw">): BetclicReference {
  const fair = match.consensus?.fairMarket;
  return fair
    ? { source: "market", probabilities: { home: fair.home, draw: fair.draw, away: fair.away } }
    : { source: "model", probabilities: { ...match.modelRaw } };
}

export function evaluateBetclicOdd(probability: number, odd: number): BetclicVerdict | null {
  if (!(probability > 0 && probability < 1) || !(odd > 1)) return null;
  const ev = probability * odd - 1;
  return { ev, fairOdd: 1 / probability, level: ev >= 0.02 ? "above" : ev >= -0.02 ? "level" : "below" };
}

/** Margem da casa, só calculável com as três odds. */
export function betclicMargin(odds: BetclicOdds | null): number | null {
  if (!odds?.home || !odds.draw || !odds.away) return null;
  return 1 / odds.home + 1 / odds.draw + 1 / odds.away - 1;
}
