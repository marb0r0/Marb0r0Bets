import type { BetRecord } from "./bet-ledger.ts";

export const SEGMENT_SCORECARD_MIN_SAMPLE = 30;
const EPSILON = 1e-6;

export type SegmentScorecardRow = {
  league: string;
  market: string;
  observations: number;
  wins: number;
  losses: number;
  hitRate: number;
  brier: number;
  logLoss: number;
  roi: number | null;
  profit: number;
  staked: number;
  averageClv: number | null;
  clvObservations: number;
  eligible: boolean;
};

export function buildLeagueMarketScorecards(
  records: BetRecord[],
  minimumSample = SEGMENT_SCORECARD_MIN_SAMPLE
): SegmentScorecardRow[] {
  if (!Number.isInteger(minimumSample) || minimumSample < 1) {
    throw new RangeError("A amostra mínima tem de ser um inteiro positivo.");
  }

  const groups = new Map<string, {
    league: string; market: string; observations: number; wins: number;
    brierSum: number; logLossSum: number; profit: number; staked: number;
    clvSum: number; clvObservations: number;
  }>();

  for (const bet of records) {
    if (bet.status !== "won" && bet.status !== "lost") continue;
    if (!Number.isFinite(bet.probability) || bet.probability < 0 || bet.probability > 1) continue;
    if (!Number.isFinite(bet.odds) || bet.odds <= 1 || !Number.isFinite(bet.stake) || bet.stake <= 0) continue;

    const league = bet.league.trim() || "Liga desconhecida";
    const market = bet.market.trim() || "Mercado desconhecido";
    const key = JSON.stringify([league.toLocaleLowerCase(), market.toLocaleLowerCase()]);
    const group = groups.get(key) ?? {
      league, market, observations: 0, wins: 0, brierSum: 0, logLossSum: 0,
      profit: 0, staked: 0, clvSum: 0, clvObservations: 0,
    };
    const won = bet.status === "won";
    const outcome = won ? 1 : 0;
    const p = Math.min(1 - EPSILON, Math.max(EPSILON, bet.probability));
    group.observations += 1;
    group.wins += outcome;
    group.brierSum += (bet.probability - outcome) ** 2;
    group.logLossSum += -(outcome * Math.log(p) + (1 - outcome) * Math.log(1 - p));
    group.profit += won ? bet.stake * (bet.odds - 1) : -bet.stake;
    group.staked += bet.stake;
    if (typeof bet.clv === "number" && Number.isFinite(bet.clv)) {
      group.clvSum += bet.clv;
      group.clvObservations += 1;
    }
    groups.set(key, group);
  }

  return [...groups.values()]
    .map((group) => ({
      league: group.league,
      market: group.market,
      observations: group.observations,
      wins: group.wins,
      losses: group.observations - group.wins,
      hitRate: group.wins / group.observations,
      brier: group.brierSum / group.observations,
      logLoss: group.logLossSum / group.observations,
      roi: group.staked > 0 ? group.profit / group.staked : null,
      profit: group.profit,
      staked: group.staked,
      averageClv: group.clvObservations ? group.clvSum / group.clvObservations : null,
      clvObservations: group.clvObservations,
      eligible: group.observations >= minimumSample,
    }))
    .sort((a, b) => b.observations - a.observations || a.league.localeCompare(b.league) || a.market.localeCompare(b.market));
}
