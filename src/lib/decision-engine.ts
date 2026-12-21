import type { MatchView } from "./football.ts";
import {
  gradeOpportunity,
  TIPSTER_STRICT,
  TIPSTER_STANDARD,
  type ConfidenceGrade,
  type TipsterConfig,
} from "./tipster-engine.ts";
import { applyQualityGate, QUALITY_GATE_THRESHOLDS } from "./agent-quality.ts";
import { supervisorTvdVeto } from "./agent-evolution.ts";
import { minEdgeForOdds, shinFairProbabilities } from "./evolution-agents.ts";
import {
  buildMultiBookConsensus,
  isOddsOutOfLine,
  type BookOdds1x2,
  type MultiBookConsensus,
} from "./multi-book-odds.ts";
import { computeBetclicEdgeSummary } from "./forecast-ensemble.ts";
import { isValidTriple } from "./forecast-metrics.ts";
import { MODEL_EVIDENCE, UNVALIDATED_MODEL_NOTE } from "./model-evidence.ts";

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
  grade: ConfidenceGrade;
  recommendedStakePct: number;
  action: "apostar" | "stake_reduzido" | "observar" | "ignorar";
  reasons: string[];
  cautions: string[];
  /** Alternativa asiática/DNB quando o risco de empate é elevado (>29%). */
  alternativeLine?: {
    line: "DNB" | "AH -0.25";
    label: string;
    fairOdds: number | null;
    reason: string;
  } | null;
};

export type DecisionScan = {
  threshold: number | null;
  candidates: DecisionCandidate[];
  preMatchCount: number;
  missingOddsCount: number;
  invalidPriceCount: number;
  blockedReason: string | null;
  mode: "tipster" | "standard";
  gradeCounts: Record<ConfidenceGrade, number>;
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
  tipsterMode?: boolean;
  tipsterConfig?: TipsterConfig;
  leagueRoiMap?: Record<string, { roi: number; sample: number }>;
  consensusMap?: Record<string, number>;
  /** Cotações multi-casas por matchId (ideias #35/#36). */
  booksByMatch?: Record<string, BookOdds1x2[]>;
  /** Se true e multi-book disponível, rejeita odds short vs consenso. */
  requireNonShortOdds?: boolean;
  /** Mercados com degradação persistente (ex.: "1", "Liga Portugal::1", "Liga Portugal (1)") pausados automaticamente. */
  degradedMarkets?: string[];
  /** Mínimo opcional de jogos históricos da liga antes de emitir aposta ativa. */
  minLeagueMatches?: number;
  /** Vantagem do modelo comprovada fora da amostra. Se falso, os candidatos ficam em observação com stake 0. */
  modelEdgeValidated?: boolean;
};

const isProbability = (value: number) => Number.isFinite(value) && value >= 0 && value <= 1;
const isOdds = (value: number) => Number.isFinite(value) && value > 1;

function marketToSide(market: "1" | "X" | "2"): "home" | "draw" | "away" {
  if (market === "1") return "home";
  if (market === "X") return "draw";
  return "away";
}

export function buildDecisionScan(matches: MatchView[], options: DecisionScanOptions = {}): DecisionScan {
  const tipsterMode = options.tipsterMode !== false;
  const cfg = options.tipsterConfig ?? (tipsterMode ? TIPSTER_STRICT : TIPSTER_STANDARD);

  const minimumOdds = options.minimumOdds ?? cfg.minOdds;
  const maxOdds = cfg.maxOdds;
  const modelEdgeValidated = options.modelEdgeValidated ?? MODEL_EVIDENCE.validated;
  const startingProbability = options.startingProbability ?? Math.round(cfg.minProbability * 100 + 15);
  const minimumProbability = options.minimumProbability ?? Math.round(cfg.minProbability * 100);
  const minimumEdge = options.minimumEdge ?? cfg.minEdge;
  const minimumExpectedValue = options.minimumExpectedValue ?? cfg.minExpectedValue;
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

  const emptyGrades: Record<ConfidenceGrade, number> = { "A+": 0, A: 0, B: 0, C: 0 };

  const preMatch = matches.filter(match => match.phase === "pre" && Number.isFinite(Date.parse(match.kickoff)) && Date.parse(match.kickoff) > now);
  if (blockedReason) {
    return {
      threshold: null,
      candidates: [],
      preMatchCount: preMatch.length,
      missingOddsCount: 0,
      invalidPriceCount: 0,
      blockedReason,
      mode: tipsterMode ? "tipster" : "standard",
      gradeCounts: emptyGrades,
    };
  }

  let missingOddsCount = 0;
  let invalidPriceCount = 0;
  const priced: Array<{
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
    modelBasis: "historical-strength" | "recent-form";
    historicalMatches: number;
    supervisorCautions: string[];
    multiBookNote?: string;
    lineDirection?: "long" | "short" | "inline";
    modelTriple: { home: number; draw: number; away: number };
  }> = [];

  for (const match of preMatch) {
    if (!match.odds) {
      missingOddsCount++;
      continue;
    }
    const prices: [number, number, number] = [match.odds.home, match.odds.draw, match.odds.away];
    if (prices.some(price => !isOdds(price))) {
      invalidPriceCount++;
      continue;
    }
    const implied = prices.map(price => 1 / price);
    const overround = implied.reduce((sum, value) => sum + value, 0);
    if (!Number.isFinite(overround) || overround < 1 || overround > 1.18) {
      invalidPriceCount++;
      continue;
    }

    const books = options.booksByMatch?.[match.id];
    let multi: MultiBookConsensus | null = null;
    if (books && books.length >= 2) {
      multi = buildMultiBookConsensus(books);
    }

    const shin = shinFairProbabilities(prices);
    // Preferir mercado justo multi-casas quando disponível
    const fair = multi
      ? [multi.fair.home, multi.fair.draw, multi.fair.away]
      : [shin.home, shin.draw, shin.away];
    const modelProbs = {
      home: match.markets.find(item => item.group === "Resultado" && item.name === "1")?.probability ?? fair[0],
      draw: match.markets.find(item => item.group === "Resultado" && item.name === "X")?.probability ?? fair[1],
      away: match.markets.find(item => item.group === "Resultado" && item.name === "2")?.probability ?? fair[2],
    };
    const marketFair = { home: fair[0], draw: fair[1], away: fair[2] };
    const consensus = options.consensusMap?.[match.id] ?? null;

    const supervisor = supervisorTvdVeto({
      model: modelProbs,
      market: marketFair,
      historicalMatches: match.historicalMatches,
      consensusPct: consensus,
    });

    if (supervisor.decision === "abster") continue;

    // O supervisor compara o modelo cru com o mercado; edge, EV e stake usam o ensemble.
    const operational = isValidTriple(match.consensus) ? match.consensus : modelProbs;

    const optionsByMarket = [
      { market: "1" as const, selection: match.home, odds: match.odds.home, probability: operational.home, fair: fair[0] },
      { market: "X" as const, selection: "Empate", odds: match.odds.draw, probability: operational.draw, fair: fair[1] },
      { market: "2" as const, selection: match.away, odds: match.odds.away, probability: operational.away, fair: fair[2] }
    ];

    for (const option of optionsByMarket) {
      if (!isOdds(option.odds) || option.odds <= minimumOdds || option.odds > maxOdds || option.probability === undefined || !isProbability(option.probability)) continue;

      let lineDirection: "long" | "short" | "inline" = "inline";
      const multiCautions: string[] = [];
      if (multi && multi.bookCount >= 2) {
        const side = marketToSide(option.market);
        const line = isOddsOutOfLine(multi, side, option.odds, { minZ: 0.85, minAbsProb: 0.03 });
        lineDirection = line.direction;
        if (line.direction === "short") {
          multiCautions.push(
            `Odd short vs consenso multi-casas (${multi.bookCount} livros) — preço pior que o mercado.`
          );
          if (options.requireNonShortOdds !== false && tipsterMode) {
            // Tipster: não emite valor em linha curta
            continue;
          }
        } else if (line.direction === "long") {
          multiCautions.push(`Odd long vs consenso (${multi.bookCount} livros) — possível ineficiência de preço.`);
        }
      }

      const effectiveMinEdge =
        options.minimumEdge === undefined && option.odds > 2.2
          ? minEdgeForOdds(option.odds, minimumEdge)
          : minimumEdge;

      const gate = applyQualityGate({
        probability: option.probability,
        marketFairProb: option.fair,
        edge: option.probability - option.fair,
        expectedValue: option.probability * option.odds - 1,
        odds: option.odds,
        consensusPct: consensus,
        historicalMatches: match.historicalMatches,
        supervisorDecision: supervisor.decision === "observar" ? "observar" : "acompanhar",
        thresholds: !tipsterMode
          ? {
              minHistoricalMatches:
                options.minLeagueMatches !== undefined
                  ? Math.min(options.minLeagueMatches, QUALITY_GATE_THRESHOLDS.minHistoricalMatches)
                  : undefined,
              minEdge: options.minimumEdge !== undefined ? effectiveMinEdge : undefined,
              minExpectedValue: options.minimumExpectedValue,
            }
          : undefined,
      });

      const probability = gate.adjustedProbability;
      const edge = probability - option.fair;
      const expectedValue = probability * option.odds - 1;

      if (!gate.pass || edge < effectiveMinEdge || expectedValue < minimumExpectedValue) continue;

      priced.push({
        matchId: match.id,
        match: match.home + " vs " + match.away,
        league: match.league,
        kickoff: match.kickoff,
        market: option.market,
        selection: option.selection,
        probability,
        odds: option.odds,
        fairMarketProbability: option.fair,
        edge,
        expectedValue,
        modelBasis: match.modelSource,
        historicalMatches: match.historicalMatches,
        supervisorCautions: [...supervisor.reasons, ...gate.cautions, ...multiCautions],
        multiBookNote: multi?.note,
        lineDirection,
        modelTriple: {
          home: operational.home,
          draw: operational.draw,
          away: operational.away,
        },
      });
    }
  }

  for (let threshold = startingProbability; threshold >= minimumProbability; threshold--) {
    const eligible = priced
      .filter(candidate => candidate.probability * 100 >= threshold)
      .sort((a, b) => b.expectedValue - a.expectedValue || b.edge - a.edge || b.probability - a.probability);
    if (!eligible.length) continue;

    const selected: DecisionCandidate[] = [];
    const usedMatches = new Set<string>();
    const gradeCounts: Record<ConfidenceGrade, number> = { "A+": 0, A: 0, B: 0, C: 0 };

    for (const candidate of eligible) {
      if (usedMatches.has(candidate.matchId)) continue;
      usedMatches.add(candidate.matchId);

      const leagueInfo = options.leagueRoiMap?.[candidate.league];
      const consensus = options.consensusMap?.[candidate.matchId] ?? null;

      const graded = gradeOpportunity({
        probability: candidate.probability,
        odds: candidate.odds,
        edge: candidate.edge,
        expectedValue: candidate.expectedValue,
        consensusPct: consensus,
        historicalMatches: candidate.historicalMatches,
        leagueRoi: leagueInfo?.roi ?? null,
        leagueSample: leagueInfo?.sample ?? null,
        modelBasis: candidate.modelBasis,
        config: cfg,
      });

      if (tipsterMode && graded.grade === "C") continue;

      let finalAction = graded.action;
      let finalStakePct = graded.stakePct;
      const extraCautions: string[] = [];
      const extraReasons: string[] = [];

      if (tipsterMode && candidate.modelBasis === "recent-form" && candidate.historicalMatches < 8) {
        if (finalAction === "apostar" || finalAction === "stake_reduzido") {
          finalAction = "observar";
          finalStakePct = 0;
        }
        extraCautions.push("Base apenas em forma recente (<8 jogos oficiais): manter em observação sem apostar.");
      }

      if (consensus !== null && consensus < 0.60) {
        if (finalAction === "apostar" || finalAction === "stake_reduzido") {
          finalAction = "observar";
          finalStakePct = 0;
        }
        extraCautions.push(`Consenso dos agentes (${(consensus * 100).toFixed(0)}%) abaixo de 60%: risco de leitura fragmentada.`);
      }

      if (candidate.edge >= 0.16 && candidate.historicalMatches < 30) {
        if (finalAction === "apostar") {
          finalAction = "stake_reduzido";
          finalStakePct = Math.min(finalStakePct, 0.008);
        }
        extraCautions.push("Edge extremo (>16 p.p.) com amostra <30j: risco de informação omitida no preço.");
      }

      if (candidate.lineDirection === "short") {
        if (finalAction === "apostar") {
          finalAction = "stake_reduzido";
          finalStakePct = Math.min(finalStakePct, 0.006);
        }
        extraCautions.push("Linha short vs multi-casas: stake reduzido.");
      } else if (candidate.lineDirection === "long") {
        extraReasons.push("Preço long face ao consenso multi-casas.");
      }
      if (candidate.multiBookNote) {
        extraReasons.push(candidate.multiBookNote);
      }

      const degradedSet = new Set(
        (options.degradedMarkets ?? []).map((entry) => entry.trim().toLocaleLowerCase())
      );
      const isDegraded =
        degradedSet.has(candidate.market.toLocaleLowerCase()) ||
        degradedSet.has(`${candidate.league}::${candidate.market}`.toLocaleLowerCase()) ||
        degradedSet.has(`${candidate.league} (${candidate.market})`.toLocaleLowerCase());

      if (isDegraded) {
        if (finalAction === "apostar" || finalAction === "stake_reduzido") {
          finalAction = "observar";
          finalStakePct = 0;
        }
        extraCautions.push(
          `Mercado ${candidate.market} em ${candidate.league} em degradação persistente: pausa automática até recuperar.`
        );
      }

      if (
        typeof options.minLeagueMatches === "number" &&
        Number.isFinite(options.minLeagueMatches) &&
        candidate.historicalMatches < options.minLeagueMatches
      ) {
        if (finalAction === "apostar" || finalAction === "stake_reduzido") {
          finalAction = "observar";
          finalStakePct = 0;
        }
        extraCautions.push(
          `Amostra de liga insuficiente (${candidate.historicalMatches} < ${options.minLeagueMatches} jogos) — manter em observação.`
        );
      }

      if (!modelEdgeValidated) {
        if (finalAction === "apostar" || finalAction === "stake_reduzido") {
          finalAction = "observar";
        }
        finalStakePct = 0;
        extraCautions.push(UNVALIDATED_MODEL_NOTE);
      }

      const side = marketToSide(candidate.market);
      const edgeVerdict = computeBetclicEdgeSummary(
        candidate.modelTriple,
        side,
        candidate.odds,
        { minEdge: minimumEdge, marketFairProb: candidate.fairMarketProbability }
      );
      const alternativeLine: DecisionCandidate["alternativeLine"] =
        edgeVerdict.recommendedLine === "DNB" || edgeVerdict.recommendedLine === "AH -0.25"
          ? {
              line: edgeVerdict.recommendedLine,
              label: `${candidate.selection} (${edgeVerdict.recommendedLine})`,
              fairOdds:
                edgeVerdict.recommendedLine === "DNB" && candidate.modelTriple.draw < 0.99
                  ? Number(
                      (
                        (1 - candidate.modelTriple.draw) /
                        Math.max(1e-6, candidate.modelTriple[side])
                      ).toFixed(2)
                    )
                  : null,
              reason: edgeVerdict.reason,
            }
          : null;

      if (alternativeLine) {
        extraReasons.push(
          `Alternativa de proteção: ${alternativeLine.label} (${alternativeLine.reason})`
        );
      }

      gradeCounts[graded.grade]++;

      selected.push({
        matchId: candidate.matchId,
        match: candidate.match,
        league: candidate.league,
        kickoff: candidate.kickoff,
        market: candidate.market,
        selection: candidate.selection,
        probability: candidate.probability,
        odds: candidate.odds,
        fairMarketProbability: candidate.fairMarketProbability,
        edge: candidate.edge,
        expectedValue: candidate.expectedValue,
        threshold,
        modelBasis: candidate.modelBasis,
        historicalMatches: candidate.historicalMatches,
        grade: graded.grade,
        recommendedStakePct: finalStakePct,
        action: finalAction,
        reasons: [...graded.reasons, ...extraReasons],
        cautions: [...graded.cautions, ...candidate.supervisorCautions, ...extraCautions],
        alternativeLine,
      });
    }

    const gradeOrder: Record<ConfidenceGrade, number> = { "A+": 0, A: 1, B: 2, C: 3 };
    selected.sort(
      (a, b) =>
        gradeOrder[a.grade] - gradeOrder[b.grade] ||
        b.expectedValue - a.expectedValue ||
        b.edge - a.edge
    );

    return {
      threshold,
      candidates: selected,
      preMatchCount: preMatch.length,
      missingOddsCount,
      invalidPriceCount,
      blockedReason: null,
      mode: tipsterMode ? "tipster" : "standard",
      gradeCounts,
    };
  }

  return {
    threshold: null,
    candidates: [],
    preMatchCount: preMatch.length,
    missingOddsCount,
    invalidPriceCount,
    blockedReason: null,
    mode: tipsterMode ? "tipster" : "standard",
    gradeCounts: emptyGrades,
  };
}

export type HistoricalMarketRecord = {
  markets?: Record<string, { probability: number; outcome?: boolean; odds?: number }>;
  league?: string;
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

export function buildLeagueRoiMap(
  records: Array<HistoricalMarketRecord & { league?: string }>,
  minimumProbability = 0.55,
  minimumOdds = 1.5,
  minimumSample = 20
): Record<string, { roi: number; sample: number }> {
  const perLeague = calculateHistoricalLeagueMarketPerformance(
    records,
    minimumProbability,
    minimumOdds,
    minimumSample
  );
  const map: Record<string, { roi: number; sample: number }> = {};
  for (const row of perLeague) {
    if (row.roi === null) continue;
    const current = map[row.league];
    if (!current || row.observations > current.sample) {
      map[row.league] = { roi: row.roi, sample: row.observations };
    }
  }
  return map;
}
