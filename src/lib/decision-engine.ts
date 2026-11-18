import type { MatchView } from "./football.ts";

export type DecisionCandidate = {
  matchId: string;
  match: string;
  league: string;
  kickoff: string;
  market: "1" | "X" | "2";
  selection: string;
  probability: number;
  odds: number;
  fairMarketProbability: number;
  edge: number;
  expectedValue: number;
  threshold: number;
  modelBasis: "historical-strength" | "recent-form";
  historicalMatches: number;
};

export type DecisionScan = {
  threshold: number | null;
  candidates: DecisionCandidate[];
  preMatchCount: number;
  missingOddsCount: number;
  invalidPriceCount: number;
  blockedReason: string | null;
};

export type DecisionScanOptions = {
  minimumOdds?: number;
  startingProbability?: number;
  minimumProbability?: number;
  minimumEdge?: number;
  minimumExpectedValue?: number;
  now?: number;
  feedStatus?: "available" | "partial" | "unavailable" | "empty";
  generatedAt?: string;
  maxDataAgeMs?: number;
};

const isProbability = (value: number) => Number.isFinite(value) && value >= 0 && value <= 1;
const isOdds = (value: number) => Number.isFinite(value) && value > 1;

export function buildDecisionScan(matches: MatchView[], options: DecisionScanOptions = {}): DecisionScan {
  const minimumOdds = options.minimumOdds ?? 1.4;
  const startingProbability = options.startingProbability ?? 75;
  const minimumProbability = options.minimumProbability ?? 1;
  const minimumEdge = options.minimumEdge ?? 0.03;
  const minimumExpectedValue = options.minimumExpectedValue ?? 0.02;
  const now = options.now ?? Date.now();
  if (!Number.isFinite(now)) throw new RangeError("Relógio de referência inválido.");
  const maxDataAgeMs = options.maxDataAgeMs ?? 180_000;
  if (!Number.isFinite(maxDataAgeMs) || maxDataAgeMs < 0) throw new RangeError("Janela de atualidade inválida.");
  const generatedAt = options.generatedAt === undefined ? null : Date.parse(options.generatedAt);
  const staleData = generatedAt !== null && (!Number.isFinite(generatedAt) || generatedAt > now || now - generatedAt > maxDataAgeMs);
  const blockedReason = options.feedStatus === "unavailable"
    ? "Feed indisponível: recomendações suspensas até recuperar dados."
    : options.feedStatus === "empty"
      ? "Feed sem jogos confirmados: recomendações suspensas até receber eventos válidos."
      : staleData
      ? "Dados desatualizados: recomendações suspensas até uma atualização confirmada do feed."
      : null;

  if (!Number.isFinite(minimumOdds) || minimumOdds < 1) throw new RangeError("Odd mínima inválida.");
  if (!Number.isInteger(startingProbability) || startingProbability < 1 || startingProbability > 100) throw new RangeError("Probabilidade inicial inválida.");
  if (!Number.isInteger(minimumProbability) || minimumProbability < 1 || minimumProbability > startingProbability) throw new RangeError("Probabilidade mínima inválida.");
  if (!Number.isFinite(minimumEdge) || minimumEdge < 0) throw new RangeError("Edge mínimo inválido.");
  if (!Number.isFinite(minimumExpectedValue)) throw new RangeError("Valor esperado mínimo inválido.");

  const preMatch = matches.filter(match => match.phase === "pre" && Number.isFinite(Date.parse(match.kickoff)) && Date.parse(match.kickoff) > now);
  if (blockedReason) return { threshold: null, candidates: [], preMatchCount: preMatch.length, missingOddsCount: 0, invalidPriceCount: 0, blockedReason };
  let missingOddsCount = 0;
  let invalidPriceCount = 0;
  const priced: Omit<DecisionCandidate, "threshold">[] = [];

  for (const match of preMatch) {
    if (!match.odds) {
      missingOddsCount++;
      continue;
    }
    const prices = [match.odds.home, match.odds.draw, match.odds.away];
    if (prices.some(price => !isOdds(price))) {
      invalidPriceCount++;
      continue;
    }
    const implied = prices.map(price => 1 / price);
    const overround = implied.reduce((sum, value) => sum + value, 0);
    // Reject incomplete, stale-looking or abnormal books instead of manufacturing fair probabilities.
    if (!Number.isFinite(overround) || overround < 1 || overround > 1.18) {
      invalidPriceCount++;
      continue;
    }
    const fair = implied.map(value => value / overround);
    const optionsByMarket = [
      { market: "1" as const, selection: match.home, odds: match.odds.home, probability: match.markets.find(item => item.group === "Resultado" && item.name === "1")?.probability, fair: fair[0] },
      { market: "X" as const, selection: "Empate", odds: match.odds.draw, probability: match.markets.find(item => item.group === "Resultado" && item.name === "X")?.probability, fair: fair[1] },
      { market: "2" as const, selection: match.away, odds: match.odds.away, probability: match.markets.find(item => item.group === "Resultado" && item.name === "2")?.probability, fair: fair[2] }
    ];

    for (const option of optionsByMarket) {
      if (!isOdds(option.odds) || option.odds <= minimumOdds || option.probability === undefined || !isProbability(option.probability)) continue;
      const edge = option.probability - option.fair;
      const expectedValue = option.probability * option.odds - 1;
      if (edge < minimumEdge || expectedValue < minimumExpectedValue) continue;
      priced.push({
        matchId: match.id,
        match: match.home + " vs " + match.away,
        league: match.league,
        kickoff: match.kickoff,
        market: option.market,
        selection: option.selection,
        probability: option.probability,
        odds: option.odds,
        fairMarketProbability: option.fair,
        edge,
        expectedValue,
        modelBasis: match.modelSource,
        historicalMatches: match.historicalMatches
      });
    }
  }

  for (let threshold = startingProbability; threshold >= minimumProbability; threshold--) {
    const eligible = priced
      .filter(candidate => candidate.probability * 100 >= threshold)
      .sort((a, b) => b.expectedValue - a.expectedValue || b.edge - a.edge || b.probability - a.probability);
    if (!eligible.length) continue;

    // One selection per fixture: avoid presenting correlated alternatives as separate opportunities.
    const selected: Omit<DecisionCandidate, "threshold">[] = [];
    const usedMatches = new Set<string>();
    for (const candidate of eligible) {
      if (usedMatches.has(candidate.matchId)) continue;
      usedMatches.add(candidate.matchId);
      selected.push(candidate);
    }
    return {
      threshold,
      candidates: selected.map(candidate => ({ ...candidate, threshold })),
      preMatchCount: preMatch.length,
      missingOddsCount,
      invalidPriceCount,
      blockedReason: null
    };
  }

  return { threshold: null, candidates: [], preMatchCount: preMatch.length, missingOddsCount, invalidPriceCount, blockedReason: null };
}

export type HistoricalMarketRecord = {
  markets?: Record<string, { probability: number; outcome?: boolean; odds?: number }>;
};

export type HistoricalMarketPerformance = {
  market: "1" | "X" | "2";
  observations: number;
  wins: number;
  hitRate: number | null;
  averageOdds: number | null;
  profitUnits: number;
  roi: number | null;
  wilsonLower: number | null;
  eligible: boolean;
};

function wilsonLower(wins: number, count: number): number | null {
  if (!count) return null;
  const z = 1.959963984540054;
  const p = wins / count;
  const z2 = z * z;
  const denominator = 1 + z2 / count;
  return (p + z2 / (2 * count) - z * Math.sqrt((p * (1 - p) + z2 / (4 * count)) / count)) / denominator;
}

export function calculateHistoricalMarketPerformance(
  records: HistoricalMarketRecord[],
  minimumProbability = 0.75,
  minimumOdds = 1.4,
  minimumSample = 30
): HistoricalMarketPerformance[] {
  if (!Number.isFinite(minimumProbability) || minimumProbability < 0 || minimumProbability > 1) throw new RangeError("Probabilidade mínima inválida.");
  if (!Number.isFinite(minimumOdds) || minimumOdds < 1) throw new RangeError("Odd mínima inválida.");
  if (!Number.isInteger(minimumSample) || minimumSample < 1) throw new RangeError("Amostra mínima inválida.");

  return (["1", "X", "2"] as const).map(market => {
    const settled = records.flatMap(record => {
      const item = record.markets?.[market];
      return item && typeof item.outcome === "boolean" && isProbability(item.probability) &&
        item.probability >= minimumProbability && isOdds(item.odds ?? NaN) && item.odds! > minimumOdds
        ? [{ probability: item.probability, odds: item.odds!, outcome: item.outcome }]
        : [];
    });
    const observations = settled.length;
    const wins = settled.filter(item => item.outcome).length;
    const profitUnits = settled.reduce((sum, item) => sum + (item.outcome ? item.odds - 1 : -1), 0);
    return {
      market,
      observations,
      wins,
      hitRate: observations ? wins / observations : null,
      averageOdds: observations ? settled.reduce((sum, item) => sum + item.odds, 0) / observations : null,
      profitUnits,
      roi: observations ? profitUnits / observations : null,
      wilsonLower: wilsonLower(wins, observations),
      eligible: observations >= minimumSample
    };
  });
}


export type HistoricalLeagueMarketPerformance = HistoricalMarketPerformance & {
  league: string;
};

/**
 * Calculates flat-stake ROI independently for each league and 1X2 market.
 * Records without a league name, captured odds, or settled outcome are excluded.
 * The same minimum sample rule as the overall report is applied per group.
 */
export function calculateHistoricalLeagueMarketPerformance(
  records: Array<HistoricalMarketRecord & { league?: string }>,
  minimumProbability = 0.75,
  minimumOdds = 1.4,
  minimumSample = 30
): HistoricalLeagueMarketPerformance[] {
  const groups = new Map<string, HistoricalMarketRecord[]>();
  for (const record of records) {
    const league = typeof record.league === "string" ? record.league.trim() : "";
    if (!league) continue;
    const group = groups.get(league) ?? [];
    group.push(record);
    groups.set(league, group);
  }

  return [...groups.entries()].flatMap(([league, items]) =>
    calculateHistoricalMarketPerformance(items, minimumProbability, minimumOdds, minimumSample)
      .filter(item => item.observations > 0)
      .map(item => ({ ...item, league }))
  ).sort((a, b) =>
    b.observations - a.observations || a.league.localeCompare(b.league) || a.market.localeCompare(b.market)
  );
}
