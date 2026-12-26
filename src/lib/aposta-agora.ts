/** Como está uma aposta com o marcador de agora: já ganha, já perdida ou por decidir. */
import { betTest } from "./apostas-modalidades.ts";
import { resolveBinaryMarketOutcome } from "./calibration.ts";
import type { AnySport } from "./multi-sport-types.ts";

export type OwnBet = { jogo: string; mercado: string; selecao: string; titulo: string; desporto: AnySport };
export type BetGame = { sport: AnySport; phase: "pre" | "in" | "post"; home: { name: string; score: number | null }; away: { name: string; score: number | null }; /** Prolongamento ou penáltis: as apostas valem para os 90 minutos. */ extra?: boolean };
/** Nestes o marcador só sobe e uma aposta pode ficar decidida antes do fim. No ténis e no voleibol o marcador são sets. */
const GROWS = new Set<AnySport>(["football", "basketball", "hockey", "american-football", "rugby", "handball", "futsal", "lacrosse", "australian-football"]);
const STEPS = [0, 1, 2, 3, 5, 8, 15, 30, 60, 120, 250];

export function betNow(bet: Pick<OwnBet, "mercado" | "selecao">, game: BetGame): boolean | null {
  const h = game.home.score, a = game.away.score;
  if (h === null || a === null || game.phase === "pre" || game.extra) return null;
  // Os mercados do cartão guardam-se como "1 · Benfica": a primeira parte diz a aposta.
  const code = game.sport === "football" && resolveBinaryMarketOutcome(bet.mercado, 0, 0) === null ? bet.mercado.split(" · ")[0].trim() : bet.mercado;
  const test = game.sport === "football" ? null : betTest({ market: bet.mercado, selection: bet.selecao }, game.home.name, game.away.name);
  const result = (hs: number, as: number): boolean | null => (game.sport === "football" ? resolveBinaryMarketOutcome(code, hs, as) : test?.({ hs, as }) ?? null);
  const now = result(h, a);
  if (game.phase === "post") return now;
  if (now === null || !GROWS.has(game.sport)) return null;
  // Só está decidida se nenhum resultado que ainda pode acontecer a mudar.
  for (const x of STEPS) for (const y of STEPS) if ((x || y) && result(h + x, a + y) !== now) return null;
  return now;
}

/** Diz se o resultado à vista já inclui prolongamento ou penáltis, ou se o jogo não conta. */
export const isExtraTime = (detail: string): boolean => /aet|pen|prolong|postp|canc|aband|adiad/i.test(detail) || /^(9[1-9]|1[0-2]\d)'/.test(detail.trim());
type Pickish = { matchId: string; market: string; selection: string; sport?: string };
export function ownBets(slip: readonly Pickish[], pending: readonly Pickish[]): OwnBet[] {
  const out = new Map<string, OwnBet>();
  for (const p of [...slip, ...pending]) {
    const key = `${p.matchId}|${p.market}|${p.selection}`;
    if (p.matchId && !out.has(key)) out.set(key, { jogo: p.matchId, mercado: p.market, selecao: p.selection, titulo: p.selection || p.market, desporto: (p.sport ?? "football") as AnySport });
  }
  return [...out.values()].slice(0, 60);
}
