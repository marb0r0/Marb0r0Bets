/** Guarda a primeira odd vista de cada jogo, para mostrar se subiu ou desceu desde então. */
import type { MatchView } from "./football.ts";

export const ODDS_SEEN_KEY = "marb0ro-bets:odds-vistas:v1";
type Seen = Record<string, { k: string; b: string; o: [number, number, number] }>;
type Game = Pick<MatchView, "id" | "phase" | "kickoff" | "odds" | "book">;
const MAX = 600;
const MIN_CHANGE = 0.02;
/** "Mediana de 9 casas" e "Mediana de 11 casas" são a mesma fonte. */
const bookOf = (book: string | null) => (book ?? "").replace(/\d+/g, "#");

let memory: Seen | null = null;
function load(storage: Pick<Storage, "getItem">): Seen {
  if (memory) return memory;
  try {
    const row: unknown = JSON.parse(storage.getItem(ODDS_SEEN_KEY) ?? "{}");
    memory = row && typeof row === "object" && !Array.isArray(row) ? (row as Seen) : {};
  } catch { memory = {}; }
  return memory;
}
export const forgetSeenOdds = () => { memory = null; };

export function rememberOdds(storage: Pick<Storage, "getItem" | "setItem">, matches: Game[], now = Date.now()): void {
  const seen = load(storage);
  let changed = false;
  for (const m of matches) {
    if (m.phase !== "pre" || !m.odds) continue;
    const book = bookOf(m.book), old = seen[m.id];
    if (old && old.b === book) continue;
    seen[m.id] = { k: m.kickoff, b: book, o: [m.odds.home, m.odds.draw, m.odds.away] };
    changed = true;
  }
  if (!changed) return;
  const kept = Object.entries(seen).filter(([, v]) => Date.parse(v?.k) > now - 86_400_000)
    .sort((a, b) => Date.parse(a[1].k) - Date.parse(b[1].k)).slice(0, MAX);
  memory = Object.fromEntries(kept);
  try { storage.setItem(ODDS_SEEN_KEY, JSON.stringify(memory)); } catch { /* opcional */ }
}

export function oddsMove(storage: Pick<Storage, "getItem">, match: Game, side: 0 | 1 | 2): { from: number; up: boolean } | null {
  if (match.phase !== "pre" || !match.odds) return null;
  const old = load(storage)[match.id];
  if (!old || old.b !== bookOf(match.book) || !Array.isArray(old.o)) return null;
  const from = old.o[side], now = [match.odds.home, match.odds.draw, match.odds.away][side];
  return from > 1 && Math.abs(now / from - 1) >= MIN_CHANGE ? { from, up: now > from } : null;
}
