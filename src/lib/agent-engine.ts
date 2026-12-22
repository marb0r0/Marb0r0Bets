import { isRetiredAgent } from "./agent-evidence.ts";
import { learnedVersion, withLearnedWeights } from "./learned.ts";
import { describePressure } from "./match-pressure.ts";
import { MODEL_EVIDENCE, UNVALIDATED_AGENT_NOTE } from "./model-evidence.ts";
import { calibrateMarketProbability } from "./market-calibration.ts";
import {
  calculateLiveForecast,
  calculateMarketProbabilities,
  COMPETITIONS,
  impliedTotalGoals,
  isEspnRateLimited,
  isFullTimeMarketSettled,
  noteEspnBlocked,
  scoreMatrix,
  type LineupPlayer,
  type LiveForecast,
  type LiveTelemetrySnapshot,
  type MatchDetail,
  type MatchView,
  type TeamLineup,
} from "./football.ts";
import { AGENT_PHASES, AGENT_REGISTRY, type AgentPhase } from "./agents.ts";
import {
  decorrelateAgentVotes,
  isOutcomeVoter,
  indexHistoricalRecordsByLeague,
  runEvolutionAgentsForMatch,
  type IndexedHistoricalContext,
  type MatchEvolutionDiagnostics,
} from "./evolution-agents.ts";
import { loadHistoricalResults } from "./historical-ledger.ts";
import type { HistoricalMatchResult } from "./team-strength.ts";
import { buildFamilyReliabilityMap } from "./agent-family-stats.ts";
import { fetchSoccerSummaryRaw } from "./espn-cache.ts";
import {
  applyLearnedCalibration,
  loadAgentLearningState,
  type AgentLearningState,
} from "./agent-learning.ts";
import {
  buildAutonomousLiveAgents,
  buildAutonomousPreMatchAgents,
  evaluatePrecisionMetaConsensus,
  refinePreMatchProbabilitiesWithAutonomousAgents,
  type PrecisionMetaConsensus,
} from "./autonomous-agents.ts";
import {
  buildMatchPropsForecast,
  type MatchPropsForecast,
  type PropLeaderEntry,
} from "./props-markets.ts";

export type AgentFinding = {
  agent: string;
  status: "executed" | "waiting" | "blocked";
  summary: string;
};

export type MarketSpecialistFinding = {
  specialist: string;
  group: string;
  markets: { name: string; probability: number }[];
  status: "executed" | "blocked";
  calibration: "validada" | "degradada" | "provisória";
  calibrationObservations: number;
  learnedWeight: number;
  note: string;
};

export type AgentCoordinatorDiagnostics = {
  status: "consenso" | "divergência" | "insuficiente";
  action: "prosseguir" | "observar" | "abster";
  agreementPct: number;
  decisiveFamilies: number;
  fractured: boolean;
  reasons: string[];
};

export type ValueBetCandidate = {
  outcome: "1" | "X" | "2";
  selection: string;
  modelProbability: number;
  marketProbability: number;
  odds: number;
  modelFairOdds: number;
  minimumOddsForTwoPctEv: number;
  edge: number;
  expectedValue: number;
  quarterKellyPct: number;
  mathematicallyQualified: boolean;
  actionable: boolean;
  reasons: string[];
};

export type FormMomentum = {
  games: number;
  wins: number;
  draws: number;
  losses: number;
  ppg: number | null;
  weightedFormScore: number | null;
  streak: string;
};

export type ReliabilityBreakdown = {
  sampleScore: number;
  formScore: number;
  marketScore: number;
  coherenceScore: number;
  contextScore: number;
  total: number;
  grade: "Baixa" | "Moderada" | "Elevada";
};

export type AgentConsensusVote = {
  id: string;
  agent: string;
  family: string;
  status: "executed" | "waiting";
  vote: "1" | "X" | "2" | "neutro";
  confidence: number;
  reason: string;
};

export type AgentConsensusSummary = {
  votes: AgentConsensusVote[];
  executedAgents: number;
  totalAgents: number;
  decisiveVotes: number;
  breakdown: { "1": number; X: number; "2": number; neutro: number };
  topOutcome: "1" | "X" | "2" | null;
  topSelection: string | null;
  votesForTop: number;
  consensusPct: number;
  meetsThreshold75: boolean;
  summary: string;
};

export type MatchBetRecommendation = {
  action: "apostar" | "apoio_principal" | "observar" | "nao_apostar";
  headline: string;
  targetOutcome: "1" | "X" | "2" | null;
  targetPick: string | null;
  targetSelection: string | null;
  targetOdds: number | null;
  modelProbability: number | null;
  consensusProbability: number | null;
  edge: number | null;
  expectedValue: number | null;
  stakePct: number;
  reasons: string[];
  caution: string | null;
};

export type MatchAgentContext = {
  eventId: string;
  leagueId: string;
  fetchedAt: string;
  standings: {
    homeRank: number | null;
    homePoints: number | null;
    homePlayed: number | null;
    homeDiff: string | null;
    awayRank: number | null;
    awayPoints: number | null;
    awayPlayed: number | null;
    awayDiff: string | null;
    /** Optional league and team objective metadata; without it the motivation agent abstains. */
    leagueSize?: number | null;
    homeObjectiveRank?: number | null;
    awayObjectiveRank?: number | null;
    roundsRemaining?: number | null;
  } | null;
  lastFive: {
    homeGames: number;
    homeGoalsFor: number;
    homeGoalsAgainst: number;
    awayGames: number;
    awayGoalsFor: number;
    awayGoalsAgainst: number;
  } | null;
  lineMovement: {
    provider: string | null;
    openHomeOdds: number | null;
    closeHomeOdds: number | null;
    openDrawOdds: number | null;
    closeDrawOdds: number | null;
    openAwayOdds: number | null;
    closeAwayOdds: number | null;
    overUnderLine: number | null;
    overOdds: number | null;
    underOdds: number | null;
    spreadLine: string | null;
  } | null;
  availability: {
    homeRosterCount: number;
    awayRosterCount: number;
    homeInjuries: number;
    awayInjuries: number;
    injuryNames: string[];
  } | null;
  lineups?: {
    home: TeamLineup | null;
    away: TeamLineup | null;
  } | null;
  seasonStats: {
    homeGoals: string | null;
    homeConceded: string | null;
    awayGoals: string | null;
    awayConceded: string | null;
  } | null;
  weather?: {
    tempC: number | null;
    windKmh: number | null;
    condition: string | null;
    isRainOrWind?: boolean;
  } | null;
  scorerLeaders?: PropLeaderEntry[] | null;
};

export type CalibrationSnapshot = {
  observations: number;
  brier: number | null;
  logLoss: number | null;
  degradedMarkets?: string[];
  recoveringMarkets?: string[];
  marketMetrics?: Array<{
    market: string;
    observations: number;
    brier: number | null;
    logLoss: number | null;
    eligible: boolean;
  }>;
};

export type AgentTrustDiagnostics = {
  overallTrustScore: number;
  trustGrade: "Baixa" | "Moderada" | "Elevada";
  crossModelAgreementPct: number | null;
  avgModelTvd: number | null;
  decisiveFamiliesCount: number;
  consensusFractured: boolean;
  targetMarketDegraded: boolean;
  calibrationHealth: "validada" | "degradada" | "provisória";
  contextFreshness: "fresco" | "envelhecido" | "ausente";
  activeRisks: string[];
  protectiveAdjustments: string[];
};

export type PreMatchMarketCategory =
  | "Resultado"
  | "Dupla hipótese"
  | "Handicap asiático"
  | "Handicap europeu"
  | "Total de golos"
  | "Ambas marcam"
  | "Golos por equipa"
  | "Baliza inviolada"
  | "Cantos"
  | "Remates enquadrados"
  | "Cartões"
  | "Jogador a marcar";

export type PreMatchMarketOpportunity = {
  id: string;
  market: string;
  selection: string;
  category: PreMatchMarketCategory;
  probability: number;
  fairOdds: number | null;
  bookOdds: number | null;
  marketImpliedProbability: number | null;
  edge: number | null;
  expectedValue: number | null;
  kellyPct: number;
  studyScore: number;
  confidenceLabel: "Elite" | "Forte" | "Consistente" | "Moderado";
  thesis: string;
  backingFactors: string[];
  cautionFlags: string[];
  supportingAgentsCount?: number;
  supportingAgentHitRate?: number | null;
  /** A probabilidade foi corrigida com resultados reais deste mercado. */
  calibrated?: boolean;
};

export type PreMatchMultiMarketStudy = {
  status: "ativo" | "cautela" | "bloqueado";
  blockedReason: string | null;
  adjustedXg: { home: number; away: number; total: number };
  tacticalProfile: string;
  bestPick: PreMatchMarketOpportunity | null;
  topOpportunities: PreMatchMarketOpportunity[];
  studySummary: string;
  keyDrivers: string[];
  ouEvaluation: {
    line: number;
    overProb: number;
    underProb: number;
    overOdds: number;
    underOdds: number;
    overEv: number;
    underEv: number;
  } | null;
};

export type MatchAgentReport = {
  matchId: string;
  match: string;
  league: string;
  kickoff: string;
  modelSource: "recent-form" | "historical-strength";
  historicalMatches: number;
  forecastAvailable: boolean;
  /** Operational forecast: logarithmic blend of model and de-vigged market when available. */
  probabilities: { home: number; draw: number; away: number } | null;
  /** Original independent model distribution, retained for audit. */
  rawModelProbabilities: { home: number; draw: number; away: number } | null;
  topPick: { label: string; probability: number } | null;
  confidence: "baixa" | "moderada";
  reliabilityScore: number;
  reliabilityBreakdown: ReliabilityBreakdown;
  entropyRatio: number | null;
  overround: number | null;
  kellyFraction: number;
  formAnalysis: {
    home: FormMomentum;
    away: FormMomentum;
  };
  goalProfile: {
    expectedTotal: number;
    xgDiff: number;
    over25Prob: number | null;
    bttsProb: number | null;
  };
  dataQuality: string[];
  blockingFlags: string[];
  agentConsensus: AgentConsensusSummary;
  recommendation: MatchBetRecommendation;
  findings: AgentFinding[];
  marketSpecialists: MarketSpecialistFinding[];
  coordinator: AgentCoordinatorDiagnostics;
  valueBets: ValueBetCandidate[];
  marketAudit: {
    status: "coherent" | "warning" | "unavailable";
    checks: number;
    issues: string[];
  };
  market: {
    fairHome: number | null;
    fairDraw: number | null;
    fairAway: number | null;
    bestEdge: number | null;
    bestSelection: string | null;
    expectedReturn: number | null;
  };
  decision: "sem aposta" | "observar" | "valor potencial";
  activeModules: number;
  enriched: boolean;
  decorrelatedConsensus?: ReturnType<typeof decorrelateAgentVotes>;
  evolutionDiagnostics?: MatchEvolutionDiagnostics;
  trustDiagnostics?: AgentTrustDiagnostics;
  preMatchStudy?: PreMatchMultiMarketStudy | null;
  propsForecast?: MatchPropsForecast | null;
  precisionMeta?: PrecisionMetaConsensus;
};

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const validOdds = (v: number) => Number.isFinite(v) && v > 1;
const validDistribution = (p: MatchView["modelRaw"]) => {
  const values = [p.home, p.draw, p.away];
  return (
    values.every((v) => Number.isFinite(v) && v >= 0 && v <= 1) &&
    Math.abs(values.reduce((sum, value) => sum + value, 0) - 1) <= 0.02
  );
};

const SPECIALIST_GROUPS = [
  {
    specialist: "Especialista 1X2 e dupla hipótese",
    groups: ["Resultado", "Dupla hipótese"],
    names: ["1", "X", "2", "1X", "12", "X2"],
    kind: "poisson",
  },
  {
    specialist: "Especialista de totais de golos",
    groups: ["Total de golos", "Intervalo de golos"],
    names: [
      "Over 0,5",
      "Under 0,5",
      "Over 1,5",
      "Under 1,5",
      "Over 2,5",
      "Under 2,5",
      "Over 3,5",
      "Under 3,5",
      "Over 4,5",
      "Under 4,5",
      "0–1 golos",
      "2–3 golos",
      "4+ golos",
    ],
    kind: "poisson",
  },
  {
    specialist: "Especialista BTTS",
    groups: ["Ambas marcam"],
    names: ["BTTS — Sim", "BTTS — Não"],
    kind: "poisson",
  },
  {
    specialist: "Especialista de golos por equipa",
    groups: ["Golos por equipa"],
    names: [
      "Casa over 0,5",
      "Casa over 1,5",
      "Fora over 0,5",
      "Fora over 1,5",
    ],
    kind: "poisson",
  },
  {
    specialist: "Especialista de baliza inviolada",
    groups: ["Baliza inviolada", "Vence a zero"],
    names: [
      "Casa sem sofrer",
      "Fora sem sofrer",
      "Casa vence sem sofrer",
      "Fora vence sem sofrer",
    ],
    kind: "poisson",
  },
  {
    specialist: "Especialista de handicaps",
    groups: ["Handicap europeu"],
    names: [
      "Casa +1 (incl. empate)",
      "Casa -1",
      "Fora +1 (incl. empate)",
      "Fora -1",
    ],
    kind: "poisson",
  },
  {
    specialist: "Especialista de handicap asiático & DNB",
    groups: ["Handicap asiático"],
    names: [
      "Casa 0.0 (DNB)",
      "Fora 0.0 (DNB)",
      "Casa -1.0",
      "Casa +1.0",
      "Fora -1.0",
      "Fora +1.0",
    ],
    kind: "asian-handicap",
  },
  {
    specialist: "Especialista de cantos",
    groups: ["Cantos"],
    names: [
      "Cantos Over 8,5",
      "Cantos Over 9,5",
      "Cantos Over 10,5",
      "Cantos Under 9,5",
    ],
    kind: "corners",
  },
  {
    specialist: "Especialista de remates enquadrados",
    groups: ["Remates enquadrados"],
    names: [
      "Remates enq. Over 7,5",
      "Remates enq. Over 8,5",
      "Remates enq. Over 9,5",
      "Remates enq. Under 8,5",
    ],
    kind: "shotsOnTarget",
  },
  {
    specialist: "Especialista de cartões e disciplina",
    groups: ["Cartões"],
    names: [
      "Cartões Over 3,5",
      "Cartões Over 4,5",
      "Cartões Over 5,5",
      "Cartões Under 4,5",
    ],
    kind: "cards",
  },
  {
    specialist: "Especialista de marcadores (Anytime)",
    groups: ["Jogador a marcar"],
    names: [] as string[],
    kind: "goalscorers",
  },
] as const;

export function analyzeForm(rawForm: string): FormMomentum {
  const clean = rawForm.toUpperCase().replace(/[^WDL]/g, "");
  const games = clean.length;
  if (games === 0) {
    return {
      games: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      ppg: null,
      weightedFormScore: null,
      streak: "Sem registo",
    };
  }
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let pts = 0;
  let weightedPts = 0;
  let weightSum = 0;
  // ESPN form string has most recent on the right (index length-1), give recency ramp 1..games
  for (let i = 0; i < games; i++) {
    const ch = clean[i];
    const w = i + 1;
    const val = ch === "W" ? 3 : ch === "D" ? 1 : 0;
    if (ch === "W") wins++;
    else if (ch === "D") draws++;
    else losses++;
    pts += val;
    weightedPts += val * w;
    weightSum += 3 * w;
  }
  const latest = clean[games - 1];
  let streakCount = 0;
  for (let i = games - 1; i >= 0; i--) {
    if (clean[i] === latest) streakCount++;
    else break;
  }
  const streakLabel =
    latest === "W"
      ? streakCount > 1
        ? `${streakCount}V seguidas`
        : "Vitória recente"
      : latest === "D"
        ? streakCount > 1
          ? `${streakCount}E seguidos`
          : "Empate recente"
        : streakCount > 1
          ? `${streakCount}D seguidas`
          : "Derrota recente";

  return {
    games,
    wins,
    draws,
    losses,
    ppg: pts / games,
    weightedFormScore: weightSum > 0 ? weightedPts / weightSum : null,
    streak: streakLabel,
  };
}

function shannonEntropyRatio(probs: {
  home: number;
  draw: number;
  away: number;
}): number {
  const arr = [probs.home, probs.draw, probs.away].map((p) =>
    Math.max(1e-12, p)
  );
  const h = -arr.reduce((sum, p) => sum + p * Math.log(p), 0);
  return Math.min(1, Math.max(0, h / Math.log(3)));
}

function quarterKelly(prob: number, odds: number): number {
  if (!Number.isFinite(prob) || !Number.isFinite(odds) || odds <= 1) return 0;
  const b = odds - 1;
  const full = (prob * b - (1 - prob)) / b;
  if (!Number.isFinite(full) || full <= 0) return 0;
  return Math.min(0.05, Math.max(0, full * 0.25));
}

function auditMarkets(
  markets: MatchView["markets"]
): MatchAgentReport["marketAudit"] {
  const issues: string[] = [];
  let checks = 0;
  const get = (name: string) => markets.find((x) => x.name === name)?.probability;
  const pair = (a: string, b: string) => {
    const x = get(a);
    const y = get(b);
    if (x === undefined || y === undefined) return;
    checks++;
    if (Math.abs(x + y - 1) > 0.015) issues.push(`${a} + ${b} não soma 100%.`);
  };
  pair("1", "X2");
  pair("X", "12");
  pair("2", "1X");
  for (const line of ["0,5", "1,5", "2,5", "3,5", "4,5"]) {
    pair(`Over ${line}`, `Under ${line}`);
  }
  pair("BTTS — Sim", "BTTS — Não");
  const buckets = ["0–1 golos", "2–3 golos", "4+ golos"].map(get);
  if (buckets.every((v): v is number => v !== undefined)) {
    checks++;
    if (Math.abs(buckets.reduce((s, v) => s + v, 0) - 1) > 0.015) {
      issues.push("Intervalos de golos não somam 100%.");
    }
  }
  // Cross-market monotonicity: Over 0,5 >= Over 1,5 >= Over 2,5 >= Over 3,5 >= Over 4,5
  const overs = ["Over 0,5", "Over 1,5", "Over 2,5", "Over 3,5", "Over 4,5"]
    .map(get)
    .filter((v): v is number => v !== undefined);
  if (overs.length >= 2) {
    checks++;
    for (let i = 1; i < overs.length; i++) {
      if (overs[i] > overs[i - 1] + 0.005) {
        issues.push("Monotonicidade dos totais Over/Under violada.");
        break;
      }
    }
  }
  if (!markets.length || checks === 0) {
    return {
      status: "unavailable",
      checks,
      issues: ["Dados insuficientes para verificar a coerência dos mercados."],
    };
  }
  return { status: issues.length ? "warning" : "coherent", checks, issues };
}

function specialistFindings(
  match: MatchView,
  forecastAvailable: boolean,
  learning: AgentLearningState | null,
  context?: MatchAgentContext | null,
  asianHandicaps?: MatchEvolutionDiagnostics["asianHandicaps"],
  propsForecast?: MatchPropsForecast | null
): MarketSpecialistFinding[] {
  const availableMarkets = match.markets ?? [];
  const lm = context?.lineMovement;
  const totalsMarketNote =
    lm && lm.overUnderLine !== null && lm.overOdds && lm.underOdds
      ? ` Linha mercado ${lm.overUnderLine} (O ${lm.overOdds.toFixed(2)} / U ${lm.underOdds.toFixed(2)}).`
      : "";
  return SPECIALIST_GROUPS.map((group) => {
    let markets: Array<{ name: string; probability: number }> = [];
    let blockedReason = "Mercados não fornecidos pelo motor para este jogo.";
    let sourceDesc = "Probabilidades calculadas pelo modelo comum Poisson/Dixon–Coles e validadas quanto a coerência estrutural.";

    if (group.kind === "poisson") {
      markets = availableMarkets
        .filter(
          (x) =>
            (group.names as readonly string[]).includes(x.name) &&
            Number.isFinite(x.probability) &&
            x.probability >= 0 &&
            x.probability <= 1
        )
        .map((x) => ({ name: x.name, probability: x.probability }));
    } else if (group.kind === "asian-handicap") {
      const ahs = asianHandicaps ?? [];
      markets = ahs
        .filter(
          (a) =>
            (group.names as readonly string[]).includes(a.line) &&
            Number.isFinite(a.effectiveProb) &&
            a.effectiveProb >= 0 &&
            a.effectiveProb <= 1
        )
        .map((a) => ({ name: a.line, probability: Number(a.effectiveProb.toFixed(4)) }));
      blockedReason = "Sem probabilidades de matriz para projetar linhas asiáticas DNB e handicaps.";
      sourceDesc = "Probabilidades efetivas de handicap asiático (com ajuste de reembolso em linhas inteiras).";
    } else if (group.kind === "corners") {
      const sec = propsForecast?.corners;
      if (sec?.available && sec.lines.length > 0) {
        markets = sec.lines
          .filter((m) => Number.isFinite(m.probability) && m.probability >= 0 && m.probability <= 1)
          .slice(0, 4)
          .map((m) => ({ name: m.selection, probability: Number(m.probability.toFixed(4)) }));
        sourceDesc = `Modelo de cantos calibrado com jogos históricos ESPN (${sec.sampleMatches.home}+${sec.sampleMatches.away} jogos reais · esp. ${sec.expectedTotal?.toFixed(1) ?? "—"}).`;
      } else {
        blockedReason = "Sem histórico mínimo de cantos ESPN para calcular linhas Over/Under com precisão.";
      }
    } else if (group.kind === "shotsOnTarget") {
      const sec = propsForecast?.shotsOnTarget;
      if (sec?.available && sec.lines.length > 0) {
        markets = sec.lines
          .filter((m) => Number.isFinite(m.probability) && m.probability >= 0 && m.probability <= 1)
          .slice(0, 4)
          .map((m) => ({ name: m.selection, probability: Number(m.probability.toFixed(4)) }));
        sourceDesc = `Modelo de remates enquadrados alimentado por estatísticas reais ESPN (${sec.sampleMatches.home}+${sec.sampleMatches.away} jogos · esp. ${sec.expectedTotal?.toFixed(1) ?? "—"}).`;
      } else {
        blockedReason = "Sem histórico mínimo de remates enquadrados ESPN para validar linhas.";
      }
    } else if (group.kind === "cards") {
      const sec = propsForecast?.cards;
      if (sec?.available && sec.lines.length > 0) {
        markets = sec.lines
          .filter((m) => Number.isFinite(m.probability) && m.probability >= 0 && m.probability <= 1)
          .slice(0, 4)
          .map((m) => ({ name: m.selection, probability: Number(m.probability.toFixed(4)) }));
        sourceDesc = `Modelo disciplinar de cartões alimentado por histórico ESPN (${sec.sampleMatches.home}+${sec.sampleMatches.away} jogos · esp. ${sec.expectedTotal?.toFixed(1) ?? "—"}).`;
      } else {
        blockedReason = "Sem histórico mínimo de cartões ESPN para validar linhas disciplinares.";
      }
    } else if (group.kind === "goalscorers") {
      const sec = propsForecast?.goalscorers;
      if (sec?.available && sec.players.length > 0) {
        markets = sec.players
          .filter((p) => Number.isFinite(p.probability) && p.probability > 0 && p.probability <= 1)
          .slice(0, 4)
          .map((p) => ({ name: p.selection, probability: Number(p.probability.toFixed(4)) }));
        sourceDesc = `Projeção de marcador a qualquer momento (Poisson individual de xG e onzes/líderes ESPN).`;
      } else {
        blockedReason = "Aguardar onze oficial ou líderes de golos ESPN publicados para calcular marcadores.";
      }
    }

    const status = forecastAvailable && markets.length > 0 ? "executed" : "blocked";
    // Use this specialist's own settled forecasts for each exact market.
    // The smallest market sample is the limiting sample; summing lines would
    // count the same match several times and overstate calibration maturity.
    const marketStats = markets
      .map((market) => learning?.marketSpecialistStats[
        `pre:${match.league}:${group.specialist}:${market.name}`
      ])
      .filter((stat): stat is NonNullable<AgentLearningState["marketSpecialistStats"][string]> => Boolean(stat));
    const calibrationObservations = marketStats.length === markets.length && marketStats.length > 0
      ? Math.min(...marketStats.map((stat) => stat.resolved))
      : 0;
    const hasMatureCalibration = calibrationObservations >= 20;
    const calibration: MarketSpecialistFinding["calibration"] =
      hasMatureCalibration && marketStats.some((stat) => stat.status === "degradada")
        ? "degradada"
        : hasMatureCalibration
          ? "validada"
          : "provisória";
    const learnedWeight = hasMatureCalibration
      ? Number((marketStats.reduce((sum, stat) => sum + stat.learnedWeight, 0) / marketStats.length).toFixed(3))
      : 1;
    const calibrationNote = calibration === "degradada"
      ? ` Atenção: histórico próprio fraco em ${calibrationObservations} previsões por mercado; peso diagnóstico ${learnedWeight.toFixed(3)}.`
      : calibration === "validada"
        ? ` Histórico próprio validado (${calibrationObservations} previsões por mercado; peso diagnóstico ${learnedWeight.toFixed(3)}).`
        : ` Calibração própria provisória (${calibrationObservations}/20 previsões por mercado); peso neutro.`;
    const extraLineNote =
      group.specialist === "Especialista de totais de golos" ? totalsMarketNote : "";
    return {
      specialist: group.specialist,
      group: group.groups.join(" / "),
      markets,
      status,
      calibration,
      calibrationObservations,
      learnedWeight,
      note:
        (status === "executed"
          ? sourceDesc
          : !forecastAvailable
            ? "Bloqueado: amostra histórica/forma insuficiente para validar o prognóstico."
            : blockedReason) +
        extraLineNote +
        calibrationNote,
    };
  });
}

function americanToDecimal(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().replace("+", "");
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n === 0) return null;
  return n > 0 ? 1 + n / 100 : 1 + 100 / Math.abs(n);
}

const contextCache = new Map<
  string,
  { expires: number; value: MatchAgentContext }
>();
const contextInflight = new Map<string, Promise<MatchAgentContext | null>>();

export function resetAgentContextCacheForTests(): void {
  contextCache.clear();
  contextInflight.clear();
}

/** Fetches real ESPN match summary details (standings, last 5 games, line movement, rosters/injuries) for deep agent reasoning. */
export async function loadMatchAgentContext(
  leagueId: string,
  eventId: string
): Promise<MatchAgentContext | null> {
  if (!/^\d+$/.test(eventId) || !COMPETITIONS.some((c) => c.id === leagueId)) {
    return null;
  }
  const key = `${leagueId}:${eventId}`;
  const cached = contextCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.value;
  if (isEspnRateLimited()) return cached?.value ?? null;

  const pending = contextInflight.get(key);
  if (pending) return pending;

  const task = (async (): Promise<MatchAgentContext | null> => {
    try {
      const raw = (await fetchSoccerSummaryRaw(leagueId, eventId, "pre")) as Record<string, any>;

    // Header teams for ID/name matching
    const competitors: any[] = raw.header?.competitions?.[0]?.competitors ?? [];
    const homeComp =
      competitors.find((c) => c.homeAway === "home") ?? competitors[0];
    const awayComp =
      competitors.find((c) => c.homeAway === "away") ?? competitors[1];
    const homeName = String(homeComp?.team?.displayName ?? "").toLowerCase();
    const awayName = String(awayComp?.team?.displayName ?? "").toLowerCase();
    const homeId = String(homeComp?.team?.id ?? "");
    const awayId = String(awayComp?.team?.id ?? "");

    const matchSide = (teamObj: any): "home" | "away" | null => {
      if (!teamObj) return null;
      const tid = String(teamObj.id ?? "");
      if (tid && homeId && tid === homeId) return "home";
      if (tid && awayId && tid === awayId) return "away";
      const tname = String(
        typeof teamObj === "string"
          ? teamObj
          : teamObj.displayName ?? teamObj.name ?? ""
      ).toLowerCase();
      if (tname && homeName && (tname === homeName || homeName.includes(tname)))
        return "home";
      if (tname && awayName && (tname === awayName || awayName.includes(tname)))
        return "away";
      return null;
    };

    // 1. Standings (check all groups to support multi-group competitions)
    let standings: MatchAgentContext["standings"] = null;
    const standingGroups: any[] = Array.isArray(raw.standings?.groups)
      ? raw.standings.groups
      : [];
    let matchedEntries: any[] = [];
    let hEntry: any = null;
    let aEntry: any = null;
    for (const grp of standingGroups) {
      const grpEntries: any[] = grp?.standings?.entries ?? [];
      if (!grpEntries.length) continue;
      let grpHome: any = null;
      let grpAway: any = null;
      for (const e of grpEntries) {
        const s = matchSide(e.team);
        if (s === "home") grpHome = e;
        else if (s === "away") grpAway = e;
      }
      if (grpHome || grpAway) {
        if ((grpHome && grpAway) || (!hEntry && !aEntry)) {
          matchedEntries = grpEntries;
          hEntry = grpHome ?? hEntry;
          aEntry = grpAway ?? aEntry;
          if (grpHome && grpAway) break;
        }
      }
    }
    if (hEntry || aEntry) {
      const statVal = (entry: any, name: string): string | null => {
        const st = (entry?.stats ?? []).find(
          (x: any) => x.name === name || x.shortDisplayName === name
        );
        return st?.displayValue !== undefined
          ? String(st.displayValue)
          : st?.value !== undefined
            ? String(st.value)
            : null;
      };
      const statNum = (entry: any, name: string): number | null => {
        const v = statVal(entry, name);
        if (v === null) return null;
        const n = Number(v);
        return Number.isFinite(n) ? n : null;
      };
      const homeRank = statNum(hEntry, "rank");
      const awayRank = statNum(aEntry, "rank");
      const homePlayed = statNum(hEntry, "gamesPlayed");
      const awayPlayed = statNum(aEntry, "gamesPlayed");
      const leagueSize = matchedEntries.length >= 2 ? matchedEntries.length : null;
      const roundsRemaining =
        leagueSize !== null && (homePlayed !== null || awayPlayed !== null)
          ? Math.max(0, (leagueSize - 1) * 2 - Math.max(homePlayed ?? 0, awayPlayed ?? 0))
          : null;

      // Extract real ESPN zone cutoffs ONLY when entries carry explicit note descriptors
      let topZoneCutoff: number | null = null;
      let relegationZoneCutoff: number | null = null;
      for (const entry of matchedEntries) {
        const desc = String(entry?.note?.description ?? "").trim();
        if (!desc) continue;
        const r = statNum(entry, "rank");
        if (r === null) continue;
        if (/relegat|desprom|descens|playout/i.test(desc)) {
          relegationZoneCutoff =
            relegationZoneCutoff === null ? r : Math.min(relegationZoneCutoff, r);
        } else if (/champion|europa|conference|promot|playoff|qualif|subida|t[ií]tulo/i.test(desc)) {
          topZoneCutoff = topZoneCutoff === null ? r : Math.max(topZoneCutoff, r);
        }
      }
      const inferObjectiveRank = (teamRank: number | null): number | null => {
        if (teamRank === null || (topZoneCutoff === null && relegationZoneCutoff === null)) {
          return null;
        }
        if (topZoneCutoff !== null && relegationZoneCutoff !== null) {
          return Math.abs(teamRank - topZoneCutoff) <= Math.abs(relegationZoneCutoff - teamRank)
            ? topZoneCutoff
            : relegationZoneCutoff;
        }
        return topZoneCutoff ?? relegationZoneCutoff;
      };
      const homeObjectiveRank = inferObjectiveRank(homeRank);
      const awayObjectiveRank = inferObjectiveRank(awayRank);

      standings = {
        homeRank,
        homePoints: statNum(hEntry, "points"),
        homePlayed,
        homeDiff: statVal(hEntry, "pointDifferential"),
        awayRank,
        awayPoints: statNum(aEntry, "points"),
        awayPlayed,
        awayDiff: statVal(aEntry, "pointDifferential"),
        ...(leagueSize !== null ? { leagueSize } : {}),
        ...(homeObjectiveRank !== null && awayObjectiveRank !== null
          ? { homeObjectiveRank, awayObjectiveRank }
          : {}),
        ...(roundsRemaining !== null ? { roundsRemaining } : {}),
      };
    }

    // 2. Last five games real goals
    let lastFive: MatchAgentContext["lastFive"] = null;
    const l5: any[] = Array.isArray(raw.lastFiveGames) ? raw.lastFiveGames : [];
    if (l5.length) {
      const sumTeam = (side: "home" | "away") => {
        const block = l5.find((t) => matchSide(t.team) === side);
        const evs: any[] = Array.isArray(block?.events) ? block.events : [];
        let gf = 0;
        let ga = 0;
        let count = 0;
        for (const ev of evs) {
          const matchScore = String(ev.score ?? "").match(/(\d+)\s*-\s*(\d+)/);
          if (!matchScore) continue;
          const p0 = Number(matchScore[1]);
          const p1 = Number(matchScore[2]);
          if (!Number.isFinite(p0) || !Number.isFinite(p1)) continue;
          const win = ev.gameResult === "W";
          const draw = ev.gameResult === "D" || ev.gameResult === "T";
          const a = Math.max(p0, p1);
          const b = Math.min(p0, p1);
          if (draw) {
            gf += p0;
            ga += p1;
          } else if (win) {
            gf += a;
            ga += b;
          } else {
            gf += b;
            ga += a;
          }
          count++;
        }
        return { gf, ga, count };
      };
      const h = sumTeam("home");
      const a = sumTeam("away");
      if (h.count > 0 || a.count > 0) {
        lastFive = {
          homeGames: h.count,
          homeGoalsFor: h.gf,
          homeGoalsAgainst: h.ga,
          awayGames: a.count,
          awayGoalsFor: a.gf,
          awayGoalsAgainst: a.ga,
        };
      }
    }

    // 3. Odds / Pickcenter line movement + Over/Under line
    let lineMovement: MatchAgentContext["lineMovement"] = null;
    const pick =
      raw.pickcenter?.[0] ??
      raw.odds?.[0] ??
      raw.header?.competitions?.[0]?.odds?.[0];
    if (pick) {
      const ml = pick.moneyline;
      const tot = pick.total;
      const ouLineRaw = String(
        tot?.over?.close?.line ?? tot?.over?.open?.line ?? pick.overUnder ?? ""
      ).replace(/[^0-9.]/g, "");
      const ouLine = ouLineRaw ? Number(ouLineRaw) : null;
      lineMovement = {
        provider: pick.provider?.name ?? null,
        openHomeOdds: americanToDecimal(ml?.home?.open?.odds),
        closeHomeOdds: americanToDecimal(ml?.home?.close?.odds),
        openDrawOdds: americanToDecimal(ml?.draw?.open?.odds),
        closeDrawOdds: americanToDecimal(ml?.draw?.close?.odds),
        openAwayOdds: americanToDecimal(ml?.away?.open?.odds),
        closeAwayOdds: americanToDecimal(ml?.away?.close?.odds),
        overUnderLine: ouLine !== null && Number.isFinite(ouLine) ? ouLine : null,
        overOdds: americanToDecimal(tot?.over?.close?.odds),
        underOdds: americanToDecimal(tot?.under?.close?.odds),
        spreadLine:
          typeof pick.pointSpread?.home?.close?.line === "string"
            ? pick.pointSpread.home.close.line
            : null,
      };
    }

    // 4. Rosters, official matchday lineups & injuries
    const rosters: any[] = Array.isArray(raw.rosters) ? raw.rosters : [];
    const injuriesArr: any[] = Array.isArray(raw.injuries) ? raw.injuries : [];
    const homeRoster =
      rosters.find((r) => r.homeAway === "home") ??
      rosters.find((r) => matchSide(r.team) === "home");
    const awayRoster =
      rosters.find((r) => r.homeAway === "away") ??
      rosters.find((r) => matchSide(r.team) === "away");
    const homeInj =
      injuriesArr.find((r) => r.homeAway === "home") ??
      injuriesArr.find((r) => matchSide(r.team) === "home");
    const awayInj =
      injuriesArr.find((r) => r.homeAway === "away") ??
      injuriesArr.find((r) => matchSide(r.team) === "away");
    const injuryNames = injuriesArr
      .flatMap((team) =>
        (team.injuries ?? []).map((i: any) =>
          `${i.athlete?.displayName ?? "Jogador"} (${i.status ?? "Dúvida"})`
        )
      )
      .slice(0, 6);

    const parseContextRoster = (block: any): TeamLineup | null => {
      if (!block || !Array.isArray(block.roster) || !block.roster.length) return null;
      const players: LineupPlayer[] = block.roster
        .map((p: any, idx: number): LineupPlayer | null => {
          const name = String(
            p?.athlete?.displayName ?? p?.athlete?.shortName ?? p?.displayName ?? ""
          ).trim();
          if (!name) return null;
          return {
            id: String(p?.athlete?.id ?? idx),
            name,
            jersey: p?.jersey != null ? String(p.jersey) : "",
            position: String(p?.position?.abbreviation ?? p?.position?.displayName ?? ""),
            starter: Boolean(p?.starter),
            subbedIn: Boolean(p?.subbedIn),
            subbedOut: Boolean(p?.subbedOut),
            yellowCard: Boolean(p?.yellowCard),
            redCard: Boolean(p?.redCard),
            goals: 0,
          };
        })
        .filter((x: LineupPlayer | null): x is LineupPlayer => Boolean(x));
      if (!players.length) return null;
      const starters = players.filter((p) => p.starter);
      const substitutes = players.filter((p) => !p.starter);
      return {
        team: String(block.team?.displayName ?? block.team?.name ?? ""),
        formation:
          typeof block.formation === "string" && block.formation.trim()
            ? block.formation.trim()
            : null,
        starters,
        substitutes,
      };
    };
    const parsedHomeLineup = parseContextRoster(homeRoster);
    const parsedAwayLineup = parseContextRoster(awayRoster);
    const hasOfficialLineups =
      (parsedHomeLineup?.starters.length ?? 0) >= 11 ||
      (parsedAwayLineup?.starters.length ?? 0) >= 11;
    const lineups: MatchAgentContext["lineups"] = hasOfficialLineups
      ? { home: parsedHomeLineup, away: parsedAwayLineup }
      : null;

    const availability: MatchAgentContext["availability"] =
      rosters.length || injuriesArr.length
        ? {
            homeRosterCount: Array.isArray(homeRoster?.roster)
              ? homeRoster.roster.length
              : 0,
            awayRosterCount: Array.isArray(awayRoster?.roster)
              ? awayRoster.roster.length
              : 0,
            homeInjuries: Array.isArray(homeInj?.injuries)
              ? homeInj.injuries.length
              : 0,
            awayInjuries: Array.isArray(awayInj?.injuries)
              ? awayInj.injuries.length
              : 0,
            injuryNames,
          }
        : null;

    // 5. Boxscore season/match team goals
    const boxTeams: any[] = Array.isArray(raw.boxscore?.teams)
      ? raw.boxscore.teams
      : [];
    let seasonStats: MatchAgentContext["seasonStats"] = null;
    if (boxTeams.length >= 2) {
      const hBox =
        boxTeams.find((t) => t.homeAway === "home") ??
        boxTeams.find((t) => matchSide(t.team) === "home") ??
        boxTeams[0];
      const aBox =
        boxTeams.find((t) => t.homeAway === "away") ??
        boxTeams.find((t) => matchSide(t.team) === "away") ??
        boxTeams[1];
      const findStat = (box: any, key: string): string | null => {
        const s = (box?.statistics ?? []).find(
          (x: any) => x.name === key || x.abbreviation === key
        );
        return s?.displayValue ? String(s.displayValue) : null;
      };
      seasonStats = {
        homeGoals: findStat(hBox, "totalGoals"),
        homeConceded: findStat(hBox, "goalsConceded"),
        awayGoals: findStat(aBox, "totalGoals"),
        awayConceded: findStat(aBox, "goalsConceded"),
      };
    }

    // 6. Weather context (ESPN gameInfo.weather when published)
    const rawWeather = raw.gameInfo?.weather;
    let weather: MatchAgentContext["weather"] = null;
    if (rawWeather && typeof rawWeather === "object") {
      const tempRaw = Number(rawWeather.temperature ?? rawWeather.highTemperature);
      const windRaw = Number(rawWeather.windSpeed);
      const cond =
        typeof rawWeather.displayValue === "string"
          ? rawWeather.displayValue
          : typeof rawWeather.conditionDescription === "string"
            ? rawWeather.conditionDescription
            : null;
      if (Number.isFinite(tempRaw) || Number.isFinite(windRaw) || cond) {
        // ESPN US temperature is often in Fahrenheit (>45 typically unless warm Portugal summer); keep raw if <=45 else convert F->C
        const tempC = Number.isFinite(tempRaw)
          ? tempRaw > 45
            ? Number((((tempRaw - 32) * 5) / 9).toFixed(1))
            : tempRaw
          : null;
        const windKmh = Number.isFinite(windRaw) ? Math.round(windRaw * 1.60934) : null;
        weather = {
          tempC,
          windKmh,
          condition: cond,
          isRainOrWind: Boolean(
            (cond && /rain|storm|snow|chuva|wind|gale/i.test(cond)) ||
              (windKmh !== null && windKmh >= 28)
          ),
        };
      }
    }

    // 7. Team goalscorer leaders from ESPN summary (when published)
    const scorerLeaders: PropLeaderEntry[] = [];
    const leadersArr: any[] = Array.isArray(raw.leaders) ? raw.leaders : [];
    for (const teamBlock of leadersArr) {
      const side = matchSide(teamBlock?.team);
      if (!side) continue;
      const cats: any[] = Array.isArray(teamBlock?.leaders) ? teamBlock.leaders : [];
      const goalCat =
        cats.find((c) => /goal|scor|golo|marcador/i.test(String(c?.name ?? c?.displayName ?? ""))) ??
        cats[0];
      const entries: any[] = Array.isArray(goalCat?.leaders) ? goalCat.leaders : [];
      for (const entry of entries.slice(0, 4)) {
        const name = String(entry?.athlete?.displayName ?? entry?.athlete?.shortName ?? "").trim();
        const goalsVal = Number(entry?.value ?? String(entry?.displayValue ?? "").match(/\d+/)?.[0] ?? NaN);
        if (!name || !Number.isFinite(goalsVal) || goalsVal <= 0) continue;
        scorerLeaders.push({
          side,
          name,
          goals: Math.round(goalsVal),
          appearances: null,
        });
      }
    }

    const result: MatchAgentContext = {
      eventId,
      leagueId,
      fetchedAt: new Date().toISOString(),
      standings,
      lastFive,
      lineMovement,
      availability,
      lineups,
      seasonStats,
      weather,
      scorerLeaders: scorerLeaders.length ? scorerLeaders : null,
    };
    const rawState = raw.header?.competitions?.[0]?.status?.type?.state;
    const cacheTtlMs =
      rawState === "post"
        ? 24 * 60 * 60_000
        : rawState === "in"
          ? 30_000
          : hasOfficialLineups
            ? 10 * 60_000
            : 180_000;
    contextCache.set(key, { expires: Date.now() + cacheTtlMs, value: result });
    return result;
  } catch {
    return cached?.value ?? null;
  }
  })().finally(() => {
    contextInflight.delete(key);
  });

  contextInflight.set(key, task);
  return task;
}

export type RunMatchAgentsOptions = {
  historicalResults?: HistoricalMatchResult[];
  indexedHistory?: IndexedHistoricalContext;
  liveDetail?: MatchDetail | null;
  familyWeights?: Record<string, number>;
  learningState?: AgentLearningState | null;
  /** Se falso, nenhuma recomendação 1X2 passa a aposta e as frações Kelly ficam a 0. */
  modelEdgeValidated?: boolean;
};

export function runMatchAgents(
  match: MatchView,
  context?: MatchAgentContext | null,
  calibration?: CalibrationSnapshot | null,
  options?: RunMatchAgentsOptions
): MatchAgentReport {
  const modelEdgeValidated = options?.modelEdgeValidated ?? MODEL_EVIDENCE.validated;
  let resolvedLearning: AgentLearningState | null = options?.learningState ?? null;
  if (!resolvedLearning && typeof window !== "undefined") {
    try {
      resolvedLearning = loadAgentLearningState(window.localStorage);
    } catch {
      resolvedLearning = null;
    }
  }
  const formHomeStats = analyzeForm(match.formHome);
  const formAwayStats = analyzeForm(match.formAway);
  const formHome = formHomeStats.games;
  const formAway = formAwayStats.games;
  const hasForm = formHome >= 3 && formAway >= 3;
  const hasHistoricalStrength =
    match.modelSource === "historical-strength" && match.historicalMatches >= 8;
  const marketAudit = auditMarkets(match.markets ?? []);
  const hasUsableTeamData = hasForm || hasHistoricalStrength;
  const kickoffMs = Date.parse(match.kickoff);
  const validPreMatch =
    match.phase === "pre" &&
    Number.isFinite(kickoffMs) &&
    kickoffMs > Date.now();
  const forecastAvailable =
    validPreMatch && hasUsableTeamData && validDistribution(match.modelRaw);
  const p = match.modelRaw;
  const total = p.home + p.draw + p.away;
  const rawModelProbabilities = forecastAvailable
    ? { home: p.home / total, draw: p.draw / total, away: p.away / total }
    : null;
  const consensusTotal = match.consensus
    ? match.consensus.home + match.consensus.draw + match.consensus.away
    : 0;
  const consensusIsValid = Boolean(
    match.consensus &&
    [match.consensus.home, match.consensus.draw, match.consensus.away].every(
      (probability) => Number.isFinite(probability) && probability >= 0 && probability <= 1
    ) &&
    Number.isFinite(match.consensus.modelWeight) &&
    match.consensus.modelWeight >= 0 && match.consensus.modelWeight <= 1 &&
    Number.isFinite(match.consensus.marketAgreement) &&
    match.consensus.marketAgreement >= 0 && match.consensus.marketAgreement <= 1 &&
    Math.abs(consensusTotal - 1) <= 0.02
  );
  // Operational forecasts use the existing model/market log-pool; raw model stays separate for audit.
  const baseOperationalProbs = rawModelProbabilities
    ? consensusIsValid && match.consensus
      ? {
          home: match.consensus.home / consensusTotal,
          draw: match.consensus.draw / consensusTotal,
          away: match.consensus.away / consensusTotal,
        }
      : rawModelProbabilities
    : null;
  // Com odds, a previsão é o preço do mercado sem margem: nenhum ajuste dos agentes ou da aprendizagem
  // local a melhorou em jogos novos. Sem odds, os ajustes aplicam-se ao modelo das equipas.
  const marketAnchored = consensusIsValid && Boolean(match.consensus);
  const learnedCalib = baseOperationalProbs && !marketAnchored
    ? applyLearnedCalibration(baseOperationalProbs, match.league, resolvedLearning)
    : { probabilities: baseOperationalProbs, appliedNotes: [] as string[] };
  const probabilities = learnedCalib.probabilities;
  const outcomes = probabilities
    ? [
        {
          key: "home" as const,
          label: `Vitória ${match.home}`,
          probability: probabilities.home,
          odds: match.odds?.home,
        },
        {
          key: "draw" as const,
          label: "Empate",
          probability: probabilities.draw,
          odds: match.odds?.draw,
        },
        {
          key: "away" as const,
          label: `Vitória ${match.away}`,
          probability: probabilities.away,
          odds: match.odds?.away,
        },
      ]
    : [];
  const top = outcomes.length
    ? [...outcomes].sort((a, b) => b.probability - a.probability)[0]
    : null;

  const dataQuality: string[] = [];
  const blockingFlags: string[] = [];
  if (!validPreMatch) {
    const msg = "Prognóstico bloqueado: jogo não está em pré-jogo futuro ou data inválida";
    dataQuality.push(msg);
    blockingFlags.push(msg);
  }
  if (!hasForm && !hasHistoricalStrength) {
    const msg = "Forma recente insuficiente e sem histórico confirmado elegível";
    dataQuality.push(msg);
    blockingFlags.push(msg);
  }
  if (hasHistoricalStrength)
    dataQuality.push(
      `Modelo ajustado à força dos adversários e à recência com ${match.historicalMatches} resultados confirmados anteriores da liga; ${match.historicalHomeMatches ?? "≥3"} jogos da equipa da casa e ${match.historicalAwayMatches ?? "≥3"} da visitante.`
    );
  if (match.modelSource !== "historical-strength" && hasForm)
    dataQuality.push(
      "Modelo baseado em forma recente; sem histórico confirmado suficiente para estimar força ofensiva/defensiva."
    );
  if (!validDistribution(match.modelRaw)) {
    const msg = "Distribuição do modelo inválida ou ausente";
    dataQuality.push(msg);
    blockingFlags.push(msg);
  }
  if (!match.odds)
    dataQuality.push("Odds 1X2 completas não fornecidas pela ESPN");
  if (forecastAvailable && consensusIsValid && match.consensus) {
    dataQuality.push(
      "Previsão ancorada no preço do mercado sem margem; o modelo das equipas fica como segunda opinião."
    );
  }

  const implied =
    match.odds &&
    validOdds(match.odds.home) &&
    validOdds(match.odds.draw) &&
    validOdds(match.odds.away)
      ? {
          home: 1 / match.odds.home,
          draw: 1 / match.odds.draw,
          away: 1 / match.odds.away,
        }
      : null;
  const sum = implied ? implied.home + implied.draw + implied.away : 0;
  const plausibleOverround = sum >= 1 && sum <= 1.18;
  const fair =
    implied && plausibleOverround
      ? { home: implied.home / sum, draw: implied.draw / sum, away: implied.away / sum }
      : null;
  if (implied && !plausibleOverround) {
    const msg =
      sum < 1
        ? "Odds com margem negativa/anómala; comparação bloqueada"
        : "Margem da casa superior a 18%; comparação bloqueada";
    dataQuality.push(msg);
    blockingFlags.push(msg);
  }

  // Com a previsão no preço do mercado, a discordância do modelo das equipas é só uma segunda opinião.
  const publishesMarketPrice = marketAnchored && match.consensus?.modelWeight === 0;
  const marketGapWarning =
    fair && rawModelProbabilities && !publishesMarketPrice
      ? Math.max(
          Math.abs(rawModelProbabilities.home - fair.home),
          Math.abs(rawModelProbabilities.draw - fair.draw),
          Math.abs(rawModelProbabilities.away - fair.away)
        ) >= 0.2
      : false;

  const confidenceEvidence =
    forecastAvailable &&
    hasHistoricalStrength &&
    match.historicalMatches >= 30 &&
    formHome >= 3 &&
    formAway >= 3 &&
    Boolean(fair) &&
    marketAudit.status === "coherent" &&
    consensusIsValid &&
    !marketGapWarning;
  if (forecastAvailable && !confidenceEvidence)
    dataQuality.push(
      "Confiança limitada: só será moderada com pelo menos 30 jogos históricos confirmados, forma mínima, odds completas plausíveis e mercados coerentes."
    );

  const evaluated =
    fair && probabilities
      ? outcomes
          .map((o) => ({
            ...o,
            edge: o.probability - fair[o.key],
            ev: o.odds ? o.probability * o.odds - 1 : null,
          }))
          .sort((a, b) => b.edge - a.edge)
      : [];
  const valueBets: ValueBetCandidate[] = evaluated.flatMap((candidate) => {
    if (!candidate.odds || !validOdds(candidate.odds) || candidate.ev === null) return [];
    const marketProbability = fair![candidate.key];
    const modelFairOdds = 1 / candidate.probability;
    const minimumOddsForTwoPctEv = 1.02 / candidate.probability;
    const b = candidate.odds - 1;
    const fullKelly = (candidate.probability * candidate.odds - 1) / b;
    const quarterKellyPct = modelEdgeValidated ? Number(Math.max(0, Math.min(0.05, fullKelly * 0.25)).toFixed(4)) : 0;
    const mathematicallyQualified = candidate.edge >= 0.03 && candidate.ev >= 0.02;
    const outcome: ValueBetCandidate["outcome"] = candidate.key === "home" ? "1" : candidate.key === "draw" ? "X" : "2";
    const candidateCode = outcome;
    const candidateDegraded = Boolean(calibration?.degradedMarkets?.some((entry) => {
      const trimmed = entry.trim();
      return trimmed === candidateCode ||
        (trimmed.includes(`(${candidateCode})`) && trimmed.toLowerCase().includes(match.league.toLowerCase()));
    }));
    const actionable = modelEdgeValidated && mathematicallyQualified && confidenceEvidence && !marketGapWarning &&
      !candidateDegraded && blockingFlags.length === 0;
    const reasons = [
      `Edge de ${(candidate.edge * 100).toFixed(1)} p.p. face à probabilidade de mercado sem margem.`,
      `EV ${(candidate.ev * 100).toFixed(1)}% à odd ${candidate.odds.toFixed(2)}; odd mínima para EV +2%: ${minimumOddsForTwoPctEv.toFixed(2)}.`,
      ...(!confidenceEvidence ? ["Qualidade/amostra ainda não permite transformar o valor matemático em entrada acionável."] : []),
      ...(marketGapWarning ? ["Divergência excessiva entre modelo e mercado: entrada bloqueada."] : []),
      ...(candidateDegraded ? ["Calibração do mercado degradada: entrada bloqueada."] : []),
      ...(blockingFlags.length ? ["Existem bloqueios de qualidade de dados."] : []),
      ...(!modelEdgeValidated ? [UNVALIDATED_AGENT_NOTE] : []),
    ];
    return [{
      outcome,
      selection: candidate.label,
      modelProbability: candidate.probability,
      marketProbability,
      odds: candidate.odds,
      modelFairOdds,
      minimumOddsForTwoPctEv,
      edge: candidate.edge,
      expectedValue: candidate.ev,
      quarterKellyPct,
      mathematicallyQualified,
      actionable,
      reasons,
    }];
  }).sort((a, b) => b.expectedValue - a.expectedValue);
  const best = evaluated[0];
  const value = Boolean(
    best &&
      best.edge >= 0.03 &&
      best.ev !== null &&
      best.ev >= 0.02 &&
      confidenceEvidence &&
      !marketGapWarning
  );
  const bestSteamMovePct = (() => {
    const lm = context?.lineMovement;
    if (!best || !lm) return 0;
    const open =
      best.key === "home"
        ? lm.openHomeOdds
        : best.key === "draw"
          ? lm.openDrawOdds
          : lm.openAwayOdds;
    const close =
      best.key === "home"
        ? lm.closeHomeOdds
        : best.key === "draw"
          ? lm.closeDrawOdds
          : lm.closeAwayOdds;
    if (!open || !close || open <= 1 || close <= 1) return 0;
    return (open - close) / open;
  })();
  const bestSteamAgainst = bestSteamMovePct <= -0.05;
  const bestSevereSteamAgainst = bestSteamMovePct <= -0.08 && Boolean(best && best.edge < 0.06);
  const bestInjuryAgainst = Boolean(
    best &&
      context?.availability &&
      ((best.key === "home" &&
        context.availability.homeInjuries - context.availability.awayInjuries >= 3) ||
        (best.key === "away" &&
          context.availability.awayInjuries - context.availability.homeInjuries >= 3))
  );

  // Merge evolution agents early so cross-model & fatigue diagnostics can inform risk & reliability
  let resolvedHistory = options?.historicalResults;
  if (!resolvedHistory && !options?.indexedHistory && typeof window !== "undefined") {
    try {
      resolvedHistory = loadHistoricalResults(window.localStorage);
    } catch {
      resolvedHistory = [];
    }
  }
  const evoResult = runEvolutionAgentsForMatch(match, context, {
    historicalResults: resolvedHistory,
    indexedHistory: options?.indexedHistory,
    liveDetail: options?.liveDetail,
  });

  // Cross-model TVD agreement among independent signals (Dixon-Coles vs Elo vs ZIP vs Shin/Market)
  const tripleTvd = (
    a: { home: number; draw: number; away: number },
    b: { home: number; draw: number; away: number }
  ) => 0.5 * (Math.abs(a.home - b.home) + Math.abs(a.draw - b.draw) + Math.abs(a.away - b.away));
  const tvds: number[] = [];
  if (rawModelProbabilities) {
    if (evoResult.diagnostics.elo?.eligible) {
      tvds.push(
        tripleTvd(rawModelProbabilities, {
          home: evoResult.diagnostics.elo.eloProbHome,
          draw: evoResult.diagnostics.elo.eloProbDraw,
          away: evoResult.diagnostics.elo.eloProbAway,
        })
      );
    }
    if (evoResult.diagnostics.zip) {
      tvds.push(
        tripleTvd(rawModelProbabilities, {
          home: evoResult.diagnostics.zip.zipHome,
          draw: evoResult.diagnostics.zip.zipDraw,
          away: evoResult.diagnostics.zip.zipAway,
        })
      );
    }
    if (evoResult.diagnostics.shin) {
      tvds.push(
        tripleTvd(rawModelProbabilities, {
          home: evoResult.diagnostics.shin.home,
          draw: evoResult.diagnostics.shin.draw,
          away: evoResult.diagnostics.shin.away,
        })
      );
    } else if (fair) {
      tvds.push(tripleTvd(rawModelProbabilities, fair));
    }
  }
  const avgModelTvd = tvds.length
    ? Number((tvds.reduce((s, x) => s + x, 0) / tvds.length).toFixed(4))
    : null;
  const crossModelAgreementPct =
    avgModelTvd !== null
      ? Number((Math.max(0, Math.min(1, 1 - avgModelTvd)) * 100).toFixed(1))
      : null;

  const isTargetCodeDegraded = (code: "1" | "X" | "2" | null) => {
    if (!code || !calibration?.degradedMarkets?.length) return false;
    const leagueLower = match.league.toLowerCase();
    return calibration.degradedMarkets.some((entry) => {
      const trimmed = entry.trim();
      if (trimmed === code) return true;
      return trimmed.includes(`(${code})`) && trimmed.toLowerCase().includes(leagueLower);
    });
  };
  const targetBestCode: "1" | "X" | "2" | null = best
    ? best.key === "home"
      ? "1"
      : best.key === "draw"
        ? "X"
        : "2"
    : null;
  const targetMarketDegraded = isTargetCodeDegraded(targetBestCode);

  const restHomeUnder72 = Boolean(evoResult.diagnostics.restHome?.under72h);
  const restAwayUnder72 = Boolean(evoResult.diagnostics.restAway?.under72h);
  const bestFatigueAgainst = Boolean(
    best &&
      ((best.key === "home" && restHomeUnder72 && !restAwayUnder72) ||
        (best.key === "away" && restAwayUnder72 && !restHomeUnder72))
  );
  const bestRegressionAgainst = Boolean(
    best &&
      evoResult.diagnostics.finishingRegression &&
      ((best.key === "home" && evoResult.diagnostics.finishingRegression.regressionXgShiftHome <= -0.15) ||
        (best.key === "away" && evoResult.diagnostics.finishingRegression.regressionXgShiftAway <= -0.15))
  );
  const shortTeamSample = Boolean(
    hasHistoricalStrength && evoResult.diagnostics.shortSample?.needsShrinkage
  );
  const lineupAdverseAgainst = Boolean(
    best &&
      evoResult.diagnostics.lineupRecalc.status === "executed" &&
      ((best.key === "home" &&
        evoResult.diagnostics.lineupRecalc.adjustedHomeXg - match.homeXg <= -0.12) ||
        (best.key === "away" &&
          evoResult.diagnostics.lineupRecalc.adjustedAwayXg - match.awayXg <= -0.12))
  );
  const twoLegHoldRisk = Boolean(
    best &&
      best.key !== "draw" &&
      evoResult.diagnostics.twoLeg.isSecondLeg &&
      evoResult.diagnostics.twoLeg.homeAggregateLead !== null &&
      ((best.key === "home" && evoResult.diagnostics.twoLeg.homeAggregateLead >= 2) ||
        (best.key === "away" && evoResult.diagnostics.twoLeg.homeAggregateLead <= -2))
  );

  const rawBestKelly =
    value && best?.odds ? quarterKelly(best.probability, best.odds) : 0;
  let adjustedKelly = rawBestKelly;
  const protectiveAdjustments: string[] = [...learnedCalib.appliedNotes];
  const targetBiasStat =
    targetBestCode && resolvedLearning?.leagueMarketBias[`${match.league}|${targetBestCode}`];
  if (rawBestKelly > 0) {
    if (targetBiasStat && targetBiasStat.status === "sobreconfiante") {
      adjustedKelly *= 0.8;
      protectiveAdjustments.push(`Stake ×0,80 por sobreconfiança histórica em ${match.league} (${targetBestCode})`);
    }
    if (bestSteamAgainst) {
      adjustedKelly *= 0.5;
      protectiveAdjustments.push("Stake ×0,50 por steam contrário");
    }
    if (bestInjuryAgainst) {
      adjustedKelly *= 0.5;
      protectiveAdjustments.push("Stake ×0,50 por baixas médicas");
    }
    if (lineupAdverseAgainst) {
      adjustedKelly *= 0.85;
      protectiveAdjustments.push("Stake ×0,85 por recálculo de xG no 11 inicial contra a seleção");
    }
    if (bestFatigueAgainst) {
      adjustedKelly *= 0.78;
      protectiveAdjustments.push("Stake ×0,78 por fadiga <72h");
    }
    if (bestRegressionAgainst) {
      adjustedKelly *= 0.82;
      protectiveAdjustments.push("Stake ×0,82 por regressão de finalização");
    }
    if (twoLegHoldRisk) {
      adjustedKelly *= 0.85;
      protectiveAdjustments.push("Stake ×0,85 por gestão de eliminatória confortável na 2.ª mão");
    }
    if (shortTeamSample) {
      adjustedKelly *= 0.75;
      protectiveAdjustments.push("Stake ×0,75 por amostra curta da equipa");
    }
    if (avgModelTvd !== null && avgModelTvd > 0.08) {
      const dispScale = Math.max(0.65, 1 / (1 + (avgModelTvd - 0.08) * 3));
      adjustedKelly *= dispScale;
      protectiveAdjustments.push(`Stake ×${dispScale.toFixed(2)} por dispersão inter-modelos`);
    }
  }
  const bestKelly = targetMarketDegraded
    ? 0
    : Number(Math.max(0, Math.min(0.05, adjustedKelly)).toFixed(4));
  const entropyRatio = probabilities ? shannonEntropyRatio(probabilities) : null;
  const overround = implied ? sum : null;

  // Transparent 5-pillar Reliability Score (0–100)
  const sampleScore = hasHistoricalStrength
    ? match.historicalMatches >= 60
      ? 20
      : match.historicalMatches >= 30
        ? 16
        : 10
    : hasForm
      ? 4
      : 0;
  const formScore = Math.min(20, (Math.min(5, formHome) + Math.min(5, formAway)) * 2);
  const marketScore = fair
    ? sum <= 1.06
      ? 20
      : sum <= 1.12
        ? 16
        : 11
    : 0;
  const coherenceScore =
    forecastAvailable && marketAudit.status === "coherent"
      ? 20
      : forecastAvailable && marketAudit.status === "warning"
        ? 6
        : 0;
  const contextSignalsCount =
    (context?.standings ? 1 : 0) +
    (context?.lastFive ? 1 : 0) +
    (context?.lineMovement ? 1 : 0) +
    (context?.availability ? 1 : 0) +
    (calibration && calibration.observations >= 20 ? 1 : 0);
  const contextScore = Math.min(20, contextSignalsCount * 4);
  const calibrationPenalty = targetMarketDegraded
    ? 12
    : calibration && calibration.observations >= 20 && ((calibration.brier ?? 0) > 0.22 || (calibration.logLoss ?? 0) > 0.68)
      ? 6
      : 0;
  const reliabilityTotal = Math.max(
    0,
    sampleScore + formScore + marketScore + coherenceScore + contextScore - calibrationPenalty
  );
  const reliabilityBreakdown: ReliabilityBreakdown = {
    sampleScore,
    formScore,
    marketScore,
    coherenceScore,
    contextScore,
    total: reliabilityTotal,
    grade:
      reliabilityTotal >= 72
        ? "Elevada"
        : reliabilityTotal >= 45
          ? "Moderada"
          : "Baixa",
  };

  const propBaseH =
    evoResult.diagnostics.lineupRecalc.status === "executed"
      ? evoResult.diagnostics.lineupRecalc.adjustedHomeXg
      : match.homeXg;
  const propBaseA =
    evoResult.diagnostics.lineupRecalc.status === "executed"
      ? evoResult.diagnostics.lineupRecalc.adjustedAwayXg
      : match.awayXg;
  const propRegH = (evoResult.diagnostics.finishingRegression?.regressionXgShiftHome ?? 0) * 0.3;
  const propRegA = (evoResult.diagnostics.finishingRegression?.regressionXgShiftAway ?? 0) * 0.3;
  const propWMult = evoResult.diagnostics.weather.totalGoalsMultiplier;
  const propAdjH = Math.max(0.18, Math.min(6, (propBaseH + propRegH) * propWMult));
  const propAdjA = Math.max(0.15, Math.min(6, (propBaseA + propRegA) * propWMult));

  let resolvedHistoryForProps: HistoricalMatchResult[] = options?.historicalResults ?? [];
  if (!resolvedHistoryForProps.length && typeof window !== "undefined") {
    try {
      resolvedHistoryForProps = loadHistoricalResults(window.localStorage);
    } catch {
      resolvedHistoryForProps = [];
    }
  }

  const propsForecast: MatchPropsForecast | null = buildMatchPropsForecast({
    match,
    historicalResults: resolvedHistoryForProps,
    adjustedXg: { home: propAdjH, away: propAdjA },
    lineups: options?.liveDetail?.lineups ?? context?.lineups ?? null,
    liveDetail: options?.liveDetail ?? null,
    scorerLeaders: context?.scorerLeaders ?? null,
    standings: context?.standings
      ? { homeRank: context.standings.homeRank, awayRank: context.standings.awayRank }
      : null,
    isDerby: evoResult.diagnostics.derby.isDerby,
  });

  const marketSpecialists = specialistFindings(
    match,
    forecastAvailable,
    resolvedLearning,
    context,
    evoResult.diagnostics.asianHandicaps,
    propsForecast
  );
  const over25Market =
    match.markets?.find((m) => m.name === "Over 2,5")?.probability ?? null;
  const bttsMarket =
    match.markets?.find((m) => m.name === "BTTS — Sim")?.probability ?? null;
  const goalProfile = {
    expectedTotal: +(match.homeXg + match.awayXg).toFixed(2),
    xgDiff: +(match.homeXg - match.awayXg).toFixed(2),
    over25Prob: over25Market,
    bttsProb: bttsMarket,
  };

  // Build rich multi-agent findings (no fake assumptions when context isn't loaded)
  const formDeltaNote =
    formHomeStats.ppg !== null && formAwayStats.ppg !== null
      ? `Casa ${formHomeStats.ppg.toFixed(2)} pts/j (${formHomeStats.streak}) vs Fora ${formAwayStats.ppg.toFixed(2)} pts/j (${formAwayStats.streak}).`
      : "";

  const lineMoveNote = (() => {
    const lm = context?.lineMovement;
    if (!lm) return "";
    const parts: string[] = [];
    if (lm.openHomeOdds && lm.closeHomeOdds) {
      const diff = lm.closeHomeOdds - lm.openHomeOdds;
      if (Math.abs(diff) >= 0.05) {
        parts.push(
          `Casa ${lm.openHomeOdds.toFixed(2)}→${lm.closeHomeOdds.toFixed(2)}`
        );
      }
    }
    if (lm.overUnderLine !== null && lm.overOdds && lm.underOdds) {
      parts.push(
        `Linha Golos ${lm.overUnderLine} (O ${lm.overOdds.toFixed(2)} / U ${lm.underOdds.toFixed(2)})`
      );
    }
    return parts.length ? ` Movimento/linhas: ${parts.join(" · ")}.` : "";
  })();

  const tacticsFinding: AgentFinding = context?.standings || context?.lastFive || context?.seasonStats
    ? {
        agent: "Tática e alinhamentos",
        status: "executed",
        summary: [
          context.standings
            ? `Tabela: Casa #${context.standings.homeRank ?? "?"} (${context.standings.homePoints ?? "?"} pts, DG ${context.standings.homeDiff ?? "—"}) vs Fora #${context.standings.awayRank ?? "?"} (${context.standings.awayPoints ?? "?"} pts, DG ${context.standings.awayDiff ?? "—"}).`
            : "",
          context.lastFive
            ? `Últimos 5 jogos reais: Casa ${context.lastFive.homeGoalsFor}:${context.lastFive.homeGoalsAgainst} golos · Fora ${context.lastFive.awayGoalsFor}:${context.lastFive.awayGoalsAgainst} golos.`
            : "",
          context.seasonStats?.homeGoals
            ? `Época: Casa ${context.seasonStats.homeGoals} GM/${context.seasonStats.homeConceded ?? "?"} GS · Fora ${context.seasonStats.awayGoals ?? "?"} GM/${context.seasonStats.awayConceded ?? "?"} GS.`
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      }
    : {
        agent: "Tática e alinhamentos",
        status: "waiting",
        summary:
          "Clique em 'Aprofundar análise ESPN' para carregar classificação oficial, últimos 5 marcadores e balanço ofensivo/defensivo.",
      };

  const lineupStatusReady = evoResult.diagnostics.lineupRecalc.status === "executed";
  const availabilityFinding: AgentFinding = context?.availability || lineupStatusReady
    ? {
        agent: "Jogadores e disponibilidade",
        status:
          lineupStatusReady ||
          (context?.availability?.homeRosterCount ?? 0) > 0 ||
          (context?.availability?.injuryNames.length ?? 0) > 0
            ? "executed"
            : "waiting",
        summary: [
          lineupStatusReady ? evoResult.diagnostics.lineupRecalc.note : "",
          context?.availability &&
          (context.availability.homeRosterCount > 0 || context.availability.injuryNames.length > 0)
            ? `Plantéis confirmados: ${context.availability.homeRosterCount} casa / ${context.availability.awayRosterCount} fora. Baixas/dúvidas: ${context.availability.homeInjuries} casa, ${context.availability.awayInjuries} fora${context.availability.injuryNames.length ? ` (${context.availability.injuryNames.join(", ")})` : ""}.`
            : !lineupStatusReady
              ? "Resumo ESPN consultado; onzes oficiais e lista médica ainda não publicados antes do jogo."
              : "",
        ]
          .filter(Boolean)
          .join(" "),
      }
    : {
        agent: "Jogadores e disponibilidade",
        status: "waiting",
        summary:
          "Lesões, suspensões e onzes oficiais ainda não consultados no resumo do jogo.",
      };

  const liveOrTempoFinding: AgentFinding =
    match.phase === "in"
      ? {
          agent: "Ritmo e estado live",
          status: "waiting",
          summary:
            "Em direto: monitorizar estatísticas live (xG observado, remates e marcador) para atualizar probabilidades.",
        }
      : {
          agent: "Ritmo e estado live",
          status: forecastAvailable ? "executed" : "blocked",
          summary: forecastAvailable
            ? `Projeção pré-jogo de ritmo: total esperado ${goalProfile.expectedTotal.toFixed(2)} golos (Over 2,5 ${over25Market !== null ? pct(over25Market) : "—"}, BTTS ${bttsMarket !== null ? pct(bttsMarket) : "—"}), entropia 1X2 ${(entropyRatio! * 100).toFixed(0)}%.`
            : "Sem projeção de ritmo até existir base de forma/histórico válida.",
        };

  const learningFinding: AgentFinding =
    calibration && calibration.observations > 0
      ? {
          agent: "Aprendizagem e validação",
          status: calibration.observations >= 20 ? "executed" : "waiting",
          summary: `Ledger local auditado com ${calibration.observations} jogos resolvidos${calibration.brier !== null ? `, Brier ${calibration.brier.toFixed(4)}` : ""}${calibration.logLoss !== null ? `, Log Loss ${calibration.logLoss.toFixed(4)}` : ""}${calibration.degradedMarkets?.length ? `. Alerta de degradação: ${calibration.degradedMarkets.join(", ")}` : "."}`,
        }
      : {
          agent: "Aprendizagem e validação",
          status: "waiting",
          summary:
            "A acumular previsões pré-jogo resolvidas localmente para auditoria Walk-Forward (sem treino autónomo cego).",
        };

  const findings: AgentFinding[] = [
    {
      agent: "Forma e contexto",
      status: hasUsableTeamData ? "executed" : "blocked",
      summary: hasHistoricalStrength
        ? `Força ofensiva/defensiva ajustada a ${match.historicalMatches} resultados históricos da liga. ${formDeltaNote}`.trim()
        : hasForm
          ? `Forma ESPN analisada (${formHome}j casa / ${formAway}j fora). ${formDeltaNote}`.trim()
          : "Sem forma recente nem histórico confirmado suficiente.",
    },
    {
      agent: "Modelo de golos",
      status: forecastAvailable ? "executed" : "blocked",
      summary: forecastAvailable
        ? `Ensemble 1X2 (${hasHistoricalStrength ? "Dixon–Coles histórico" : "forma recente"} + mercado sem margem): ${pct(probabilities!.home)} / ${pct(probabilities!.draw)} / ${pct(probabilities!.away)}; modelo bruto ${rawModelProbabilities ? `${pct(rawModelProbabilities.home)} / ${pct(rawModelProbabilities.draw)} / ${pct(rawModelProbabilities.away)}` : "—"} · xG ${match.homeXg.toFixed(2)} vs ${match.awayXg.toFixed(2)}.`
        : "Sem dados suficientes para sustentar probabilidades.",
    },
    {
      agent: "Mercado e preços",
      status: fair ? "executed" : "waiting",
      summary: fair
        ? `Mercado justo (margem ${((sum - 1) * 100).toFixed(1)}%): ${pct(fair.home)} / ${pct(fair.draw)} / ${pct(fair.away)}.${lineMoveNote}`
        : "A aguardar odds 1X2 completas e margem plausível; sem cálculo de valor.",
    },
    {
      agent: "Risco e decisão",
      status: "executed",
      summary: value
        ? `Edge ${pct(best.edge)} e EV ${pct(best.ev!)} em ${best.label}; fração conservadora ¼-Kelly ${pct(bestKelly)}.`
        : "Sem vantagem estatística verificada acima dos limiares; recomendação de não aposta.",
    },
    tacticsFinding,
    availabilityFinding,
    liveOrTempoFinding,
    learningFinding,
  ];

  const cautionNotes: string[] = [];
  if (targetMarketDegraded) {
    cautionNotes.push("Mercado alvo em degradação recente na calibração — aposta suspensa preventivamente.");
  }
  if (context?.availability && (context.availability.homeInjuries > 0 || context.availability.awayInjuries > 0)) {
    cautionNotes.push(
      `Baixas médicas registadas: ${context.availability.homeInjuries} na casa / ${context.availability.awayInjuries} no visitante${context.availability.injuryNames.length ? ` (${context.availability.injuryNames.slice(0, 3).join(", ")})` : ""}.`
    );
  }
  if (marketGapWarning) {
    cautionNotes.push("Divergência ≥ 20 p.p. entre modelo e mercado: possível informação externa não refletida.");
  }
  if (bestSteamAgainst) {
    cautionNotes.push("Pressão de mercado (steam) contra a seleção principal — stake reduzido a 50%.");
  }
  if (bestInjuryAgainst) {
    cautionNotes.push("Desequilíbrio relevante de baixas médicas contra o lado selecionado.");
  }
  if (bestFatigueAgainst) {
    cautionNotes.push("Equipa selecionada com descanso inferior a 72h face ao adversário.");
  }
  if (bestRegressionAgainst) {
    cautionNotes.push("Risco de regressão de finalização: ritmo recente de golos acima do xG estrutural.");
  }
  if (shortTeamSample) {
    cautionNotes.push("Amostra individual curta (<10 jogos na divisão) — aplicado encolhimento bayesiano.");
  }
  if (evoResult.diagnostics.weather.totalGoalsMultiplier < 1) {
    cautionNotes.push("Clima adverso detetado (chuva/vento forte) — maior variância de golos.");
  }
  if (!hasHistoricalStrength && forecastAvailable) {
    cautionNotes.push("Baseado apenas em forma recente (sem 8+ jogos históricos da liga sincronizados).");
  }
  const caution = cautionNotes.length ? cautionNotes.join(" ") : null;

  const contextReasons: string[] = [];
  if (hasHistoricalStrength) {
    contextReasons.push(
      `Força histórica (${match.historicalMatches} jogos da liga): xG esperado ${match.homeXg.toFixed(2)} – ${match.awayXg.toFixed(2)}.`
    );
  } else if (forecastAvailable) {
    contextReasons.push(
      `Forma recente (${formHome}j/${formAway}j): xG estimado ${match.homeXg.toFixed(2)} – ${match.awayXg.toFixed(2)}.`
    );
  }
  if (formHomeStats.ppg !== null && formAwayStats.ppg !== null) {
    contextReasons.push(
      `Momento: ${match.home} (${formHomeStats.ppg.toFixed(2)} pts/j · ${formHomeStats.streak}) vs ${match.away} (${formAwayStats.ppg.toFixed(2)} pts/j · ${formAwayStats.streak}).`
    );
  }
  if (context?.standings?.homeRank && context?.standings?.awayRank) {
    contextReasons.push(
      `Tabela oficial: #${context.standings.homeRank} (${context.standings.homePoints ?? "?"} pts, DG ${context.standings.homeDiff ?? "—"}) vs #${context.standings.awayRank} (${context.standings.awayPoints ?? "?"} pts, DG ${context.standings.awayDiff ?? "—"}).`
    );
  }

  const outcomeCode = (k: "home" | "draw" | "away"): "1" | "X" | "2" =>
    k === "home" ? "1" : k === "draw" ? "X" : "2";
  const outcomeName = (k: "home" | "draw" | "away") =>
    k === "home" ? match.home : k === "draw" ? "Empate" : match.away;

  const pickMaxCode = (h: number, d: number, a: number): "1" | "X" | "2" =>
    h >= d && h >= a ? "1" : d >= a ? "X" : "2";

  const topModelCode: "1" | "X" | "2" | null = rawModelProbabilities
    ? pickMaxCode(rawModelProbabilities.home, rawModelProbabilities.draw, rawModelProbabilities.away)
    : null;
  const drawPlausiblePre = Boolean(
    probabilities &&
      probabilities.draw >= 0.27 &&
      Math.abs(match.homeXg - match.awayXg) <= 0.28
  );

  // 12-agent multi-domain voting council for transparent >75% agent consensus detection
  const agentVotes: AgentConsensusVote[] = [
    (() => {
      if (!forecastAvailable || !probabilities || !hasHistoricalStrength || !topModelCode) {
        return {
          id: "hist-strength",
          agent: "Força Histórica Dixon–Coles",
          family: "Modelo de golos",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Requer ≥8 jogos históricos confirmados na liga.",
        };
      }
      const pTop = topModelCode === "1" ? rawModelProbabilities!.home : topModelCode === "X" ? rawModelProbabilities!.draw : rawModelProbabilities!.away;
      return {
        id: "hist-strength",
        agent: "Força Histórica Dixon–Coles",
        family: "Modelo de golos",
        status: "executed" as const,
        vote: topModelCode,
        confidence: pTop,
        reason: `Avaliou ${match.historicalMatches} jogos da liga (${pct(pTop)} em ${topModelCode}).`,
      };
    })(),
    (() => {
      if (!hasForm || formHomeStats.weightedFormScore === null || formAwayStats.weightedFormScore === null) {
        return {
          id: "weighted-form",
          agent: "Forma Ponderada (PPG)",
          family: "Forma e contexto",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Sem 3+ jogos recentes de forma para ambas as equipas.",
        };
      }
      const diff = formHomeStats.weightedFormScore - formAwayStats.weightedFormScore;
      const vote: "1" | "X" | "2" | "neutro" =
        diff >= 0.08 ? "1" : diff <= -0.08 ? "2" : drawPlausiblePre && Math.abs(diff) <= 0.04 ? "X" : "neutro";
      return {
        id: "weighted-form",
        agent: "Forma Ponderada (PPG)",
        family: "Forma e contexto",
        status: "executed" as const,
        vote,
        confidence: vote === "neutro" ? 0.48 : Math.min(0.9, 0.45 + Math.abs(diff) * 0.6),
        reason: `Momento recente casa ${(formHomeStats.weightedFormScore * 100).toFixed(0)}% vs fora ${(formAwayStats.weightedFormScore * 100).toFixed(0)}%.`,
      };
    })(),
    (() => {
      if (!forecastAvailable) {
        return {
          id: "xg-diff",
          agent: "Diferencial xG (Ataque/Defesa)",
          family: "Modelo de golos",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "xG indisponível fora da janela pré-jogo.",
        };
      }
      const xgGap = match.homeXg - match.awayXg;
      const vote: "1" | "X" | "2" | "neutro" =
        xgGap >= 0.25 ? "1" : xgGap <= -0.25 ? "2" : drawPlausiblePre && Math.abs(xgGap) <= 0.14 ? "X" : "neutro";
      return {
        id: "xg-diff",
        agent: "Diferencial xG (Ataque/Defesa)",
        family: "Modelo de golos",
        status: "executed" as const,
        vote,
        confidence: vote === "neutro" ? 0.48 : Math.min(0.92, 0.45 + Math.abs(xgGap) * 0.22),
        reason: `xG ${match.homeXg.toFixed(2)} – ${match.awayXg.toFixed(2)} (dif. ${xgGap >= 0 ? "+" : ""}${xgGap.toFixed(2)}).`,
      };
    })(),
    (() => {
      if (!fair) {
        return {
          id: "fair-market",
          agent: "Mercado Justo (Sem Margem)",
          family: "Mercados e preços",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Sem odds 1X2 completas e válidas.",
        };
      }
      const mCode = pickMaxCode(fair.home, fair.draw, fair.away);
      const mProb = mCode === "1" ? fair.home : mCode === "X" ? fair.draw : fair.away;
      return {
        id: "fair-market",
        agent: "Mercado Justo (Sem Margem)",
        family: "Mercados e preços",
        status: "executed" as const,
        vote: mCode,
        confidence: mProb,
        reason: `Mercado sem vig aponta ${mCode} (${pct(mProb)}).`,
      };
    })(),
    (() => {
      if (!match.consensus) {
        return {
          id: "log-pool",
          agent: "Consenso Log-Pool (Modelo+Mercado)",
          family: "Risco e decisão",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Requer modelo válido + odds 1X2 completas.",
        };
      }
      return {
        id: "log-pool",
        agent: "Consenso Log-Pool (Modelo+Mercado)",
        family: "Risco e decisão",
        status: "executed" as const,
        vote: match.consensus.topOutcome,
        confidence: match.consensus.topProbability,
        reason: `Acordo ${pct(match.consensus.marketAgreement)} · ${match.consensus.topOutcome} com ${pct(match.consensus.topProbability)}.`,
      };
    })(),
    (() => {
      if (!fair) {
        return {
          id: "ev-kelly",
          agent: "Valor Esperado (+EV & Kelly)",
          family: "Risco e decisão",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Sem odds para calcular EV.",
        };
      }
      if (!value || !best || !best.odds || best.odds <= 1.4 || marketGapWarning) {
        return {
          id: "ev-kelly",
          agent: "Valor Esperado (+EV & Kelly)",
          family: "Risco e decisão",
          status: "executed" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Sem +EV ≥ 2% com edge ≥ 3% e odd > 1,40.",
        };
      }
      return {
        id: "ev-kelly",
        agent: "Valor Esperado (+EV & Kelly)",
        family: "Risco e decisão",
        status: "executed" as const,
        vote: outcomeCode(best.key),
        confidence: best.probability,
        reason: `EV +${(best.ev! * 100).toFixed(1)}% em ${outcomeCode(best.key)} @ ${best.odds.toFixed(2)}.`,
      };
    })(),
    (() => {
      const st = context?.standings;
      if (!st || st.homeRank === null || st.awayRank === null) {
        return {
          id: "standings",
          agent: "Classificação Oficial (Tabela)",
          family: "Tática e alinhamentos",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Tabela ESPN Summary ainda não carregada.",
        };
      }
      const rankGap = st.awayRank - st.homeRank;
      const hasPpg =
        st.homePoints !== null &&
        st.awayPoints !== null &&
        st.homePlayed !== null &&
        st.awayPlayed !== null &&
        st.homePlayed > 0 &&
        st.awayPlayed > 0;
      const homePpg = hasPpg ? st.homePoints! / st.homePlayed! : null;
      const awayPpg = hasPpg ? st.awayPoints! / st.awayPlayed! : null;
      const ppgGap = homePpg !== null && awayPpg !== null ? homePpg - awayPpg : null;
      // Blend raw rank edge with PPG edge (neutralizing uneven games played, without static home offset)
      const compositeGap =
        ppgGap !== null ? rankGap * 0.55 + (ppgGap * 14) * 0.45 : rankGap;
      const vote: "1" | "X" | "2" | "neutro" =
        compositeGap >= 3.0 ? "1" : compositeGap <= -3.0 ? "2" : "neutro";
      return {
        id: "standings",
        agent: "Classificação Oficial (Tabela)",
        family: "Tática e alinhamentos",
        status: "executed" as const,
        vote,
        confidence: vote === "neutro" ? 0.48 : Math.min(0.88, 0.46 + Math.abs(compositeGap) * 0.025),
        reason:
          homePpg !== null && awayPpg !== null
            ? `#${st.homeRank} (${homePpg.toFixed(2)} pts/j) vs #${st.awayRank} (${awayPpg.toFixed(2)} pts/j).`
            : `#${st.homeRank} (${st.homePoints ?? "?"} pts) vs #${st.awayRank} (${st.awayPoints ?? "?"} pts).`,
      };
    })(),
    (() => {
      const l5 = context?.lastFive;
      if (!l5 || l5.homeGames === 0 || l5.awayGames === 0) {
        return {
          id: "last-five-goals",
          agent: "Golos Reais (Últimos 5)",
          family: "Forma e contexto",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Marcadores dos últimos 5 jogos ainda não carregados.",
        };
      }
      const hGd = (l5.homeGoalsFor - l5.homeGoalsAgainst) / l5.homeGames;
      const aGd = (l5.awayGoalsFor - l5.awayGoalsAgainst) / l5.awayGames;
      const sStats = context?.seasonStats;
      const sHomeNet =
        sStats?.homeGoals && sStats?.homeConceded
          ? (Number(sStats.homeGoals) - Number(sStats.homeConceded)) /
            Math.max(1, context?.standings?.homePlayed ?? 15)
          : null;
      const sAwayNet =
        sStats?.awayGoals && sStats?.awayConceded
          ? (Number(sStats.awayGoals) - Number(sStats.awayConceded)) /
            Math.max(1, context?.standings?.awayPlayed ?? 15)
          : null;
      const seasonDiff =
        sHomeNet !== null && sAwayNet !== null && Number.isFinite(sHomeNet - sAwayNet)
          ? sHomeNet - sAwayNet
          : null;
      const net =
        seasonDiff !== null
          ? (hGd - aGd) * 0.72 + seasonDiff * 0.28
          : hGd - aGd;
      const vote: "1" | "X" | "2" | "neutro" = net >= 0.35 ? "1" : net <= -0.35 ? "2" : "neutro";
      return {
        id: "last-five-goals",
        agent: "Golos Reais (Últimos 5)",
        family: "Forma e contexto",
        status: "executed" as const,
        vote,
        confidence: vote === "neutro" ? 0.48 : Math.min(0.85, 0.46 + Math.abs(net) * 0.16),
        reason: `Saldo últimos 5j: Casa ${l5.homeGoalsFor}:${l5.homeGoalsAgainst} vs Fora ${l5.awayGoalsFor}:${l5.awayGoalsAgainst}.`,
      };
    })(),
    (() => {
      const lm = context?.lineMovement;
      if (!lm || !lm.openHomeOdds || !lm.closeHomeOdds || !lm.openAwayOdds || !lm.closeAwayOdds) {
        return {
          id: "line-steam",
          agent: "Movimento de Linha (Steam)",
          family: "Mercados e preços",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Abertura vs fecho das odds indisponível.",
        };
      }
      const homeDrop = 1 / lm.closeHomeOdds - 1 / lm.openHomeOdds;
      const awayDrop = 1 / lm.closeAwayOdds - 1 / lm.openAwayOdds;
      const drawDrop =
        lm.openDrawOdds && lm.closeDrawOdds && lm.openDrawOdds > 1 && lm.closeDrawOdds > 1
          ? 1 / lm.closeDrawOdds - 1 / lm.openDrawOdds
          : 0;
      const vote: "1" | "X" | "2" | "neutro" =
        homeDrop >= 0.02
          ? "1"
          : awayDrop >= 0.02
            ? "2"
            : drawDrop >= 0.02
              ? "X"
              : "neutro";
      const maxMove = Math.max(Math.abs(homeDrop), Math.abs(awayDrop), Math.abs(drawDrop));
      const steamConfidence =
        vote === "neutro"
          ? 0.5
          : Number(Math.max(0.52, Math.min(0.92, 0.52 + maxMove * 4)).toFixed(3));
      return {
        id: "line-steam",
        agent: "Movimento de Linha (Steam)",
        family: "Mercados e preços",
        status: "executed" as const,
        vote,
        confidence: steamConfidence,
        reason:
          vote === "neutro"
            ? "Linha estável sem pressão forte de dinheiro."
            : `Dinheiro entrou em ${vote === "1" ? "Casa" : vote === "X" ? "Empate" : "Fora"} (abertura→fecho).`,
      };
    })(),
    (() => {
      const av = context?.availability;
      if (!av) {
        return {
          id: "availability",
          agent: "Plantel e Baixas Médicas",
          family: "Jogadores e disponibilidade",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Lista de lesões/suspensões não consultada.",
        };
      }
      const injDiff = av.awayInjuries - av.homeInjuries;
      const vote: "1" | "X" | "2" | "neutro" = injDiff >= 2 ? "1" : injDiff <= -2 ? "2" : "neutro";
      return {
        id: "availability",
        agent: "Plantel e Baixas Médicas",
        family: "Jogadores e disponibilidade",
        status: "executed" as const,
        vote,
        confidence: injDiff === 0 ? 0.5 : Math.min(0.8, 0.45 + Math.abs(injDiff) * 0.1),
        reason: `Baixas: ${av.homeInjuries} casa vs ${av.awayInjuries} fora.`,
      };
    })(),
    (() => {
      if (!forecastAvailable || !topModelCode || entropyRatio === null) {
        return {
          id: "coherence-entropy",
          agent: "Coerência & Entropia 1X2",
          family: "Risco e decisão",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Sem matriz de mercados válida.",
        };
      }
      if (marketAudit.status !== "coherent") {
        return {
          id: "coherence-entropy",
          agent: "Coerência & Entropia 1X2",
          family: "Risco e decisão",
          status: "executed" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Incoerência estrutural nos mercados.",
        };
      }
      const topP =
        topModelCode === "1"
          ? probabilities!.home
          : topModelCode === "X"
            ? probabilities!.draw
            : probabilities!.away;
      const vote: "1" | "X" | "2" | "neutro" =
        entropyRatio >= 0.94 || topP < 0.43 ? "neutro" : topModelCode;
      return {
        id: "coherence-entropy",
        agent: "Coerência & Entropia 1X2",
        family: "Risco e decisão",
        status: "executed" as const,
        vote,
        confidence: 1 - entropyRatio * 0.5,
        reason: `Mercados coerentes (${marketAudit.checks} checks) · entropia ${(entropyRatio * 100).toFixed(0)}%.`,
      };
    })(),
    (() => {
      if (!forecastAvailable || !topModelCode) {
        return {
          id: "calibration-audit",
          agent: "Auditoria & Calibração",
          family: "Aprendizagem e validação",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Aguardar distribuição válida.",
        };
      }
      if (marketGapWarning || reliabilityTotal < 62 || !hasHistoricalStrength || shortTeamSample || targetMarketDegraded) {
        return {
          id: "calibration-audit",
          agent: "Auditoria & Calibração",
          family: "Aprendizagem e validação",
          status: "executed" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: marketGapWarning
            ? "Veto preventivo por divergência ≥ 20 p.p. vs mercado."
            : !hasHistoricalStrength || shortTeamSample
              ? "Sem amostra histórica suficiente para confirmação direcional."
              : `Fiabilidade insuficiente (${reliabilityTotal}/100) para voto decisivo.`,
        };
      }
      return {
        id: "calibration-audit",
        agent: "Auditoria & Calibração",
        family: "Aprendizagem e validação",
        status: "executed" as const,
        vote: topModelCode,
        confidence: reliabilityTotal / 100,
        reason: `Fiabilidade ${reliabilityTotal}/100 validada sem divergência material.`,
      };
    })(),
    (() => {
      if (!forecastAvailable) {
        return {
          id: "goals-totals-master",
          agent: "Mestre de Totais & Ritmo de Golos",
          family: "Modelo de golos",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Sem matriz pré-jogo válida para avaliar totais.",
        };
      }
      const adjH =
        (evoResult.diagnostics.lineupRecalc.status === "executed"
          ? evoResult.diagnostics.lineupRecalc.adjustedHomeXg
          : match.homeXg) +
        (evoResult.diagnostics.finishingRegression?.regressionXgShiftHome ?? 0) * 0.3;
      const adjA =
        (evoResult.diagnostics.lineupRecalc.status === "executed"
          ? evoResult.diagnostics.lineupRecalc.adjustedAwayXg
          : match.awayXg) +
        (evoResult.diagnostics.finishingRegression?.regressionXgShiftAway ?? 0) * 0.3;
      const wMult = evoResult.diagnostics.weather.totalGoalsMultiplier;
      const adjTotal = Math.max(0.4, (adjH + adjA) * wMult);
      const adjDiff = (adjH - adjA) * wMult;
      const o25 = over25Market ?? 0.5;
      const lm = context?.lineMovement;
      const vote: "1" | "X" | "2" | "neutro" =
        adjTotal <= 2.12 && Math.abs(adjDiff) < 0.25
          ? "X"
          : adjDiff >= 0.42 && adjTotal >= 2.25
            ? "1"
            : adjDiff <= -0.42 && adjTotal >= 2.25
              ? "2"
              : "neutro";
      return {
        id: "goals-totals-master",
        agent: "Mestre de Totais & Ritmo de Golos",
        family: "Modelo de golos",
        status: "executed" as const,
        vote,
        confidence: Number(Math.max(o25, 1 - o25, 0.52).toFixed(3)),
        reason: `Total ajustado ${adjTotal.toFixed(2)}g (Over 2,5 ${pct(o25)}${lm?.overUnderLine != null ? ` · linha O/U ${lm.overUnderLine}` : ""}).`,
      };
    })(),
    (() => {
      if (!forecastAvailable) {
        return {
          id: "btts-clean-sheet",
          agent: "Especialista BTTS & Baliza Inviolada",
          family: "Modelo de golos",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Sem xG pré-jogo para calcular BTTS e baliza a zeros.",
        };
      }
      const homeCs = match.markets?.find((m) => m.name === "Casa sem sofrer")?.probability ?? 0;
      const awayCs = match.markets?.find((m) => m.name === "Fora sem sofrer")?.probability ?? 0;
      const bttsP = bttsMarket ?? 0.5;
      const vote: "1" | "X" | "2" | "neutro" =
        homeCs >= 0.45 && homeCs - awayCs >= 0.16
          ? "1"
          : awayCs >= 0.45 && awayCs - homeCs >= 0.16
            ? "2"
            : bttsP <= 0.4 && Math.abs(homeCs - awayCs) < 0.08
              ? "X"
              : "neutro";
      return {
        id: "btts-clean-sheet",
        agent: "Especialista BTTS & Baliza Inviolada",
        family: "Modelo de golos",
        status: "executed" as const,
        vote,
        confidence: Number(Math.max(bttsP, 1 - bttsP, homeCs, awayCs, 0.5).toFixed(3)),
        reason: `BTTS Sim ${pct(bttsP)} · Baliza inviolada Casa ${pct(homeCs)} / Fora ${pct(awayCs)}.`,
      };
    })(),
    (() => {
      const ahs = evoResult.diagnostics.asianHandicaps;
      const dnbHome = ahs.find((a) => a.line === "Casa 0.0 (DNB)");
      const dnbAway = ahs.find((a) => a.line === "Fora 0.0 (DNB)");
      if (!forecastAvailable || !dnbHome || !dnbAway) {
        return {
          id: "handicap-dnb-specialist",
          agent: "Especialista Handicap Asiático & DNB",
          family: "Mercados e preços",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Sem matriz para projetar linhas asiáticas DNB e handicaps.",
        };
      }
      const vote: "1" | "X" | "2" | "neutro" =
        dnbHome.effectiveProb >= 0.62
          ? "1"
          : dnbAway.effectiveProb >= 0.62
            ? "2"
            : Math.abs(dnbHome.effectiveProb - dnbAway.effectiveProb) <= 0.07
              ? "X"
              : "neutro";
      const spreadNote = context?.lineMovement?.spreadLine
        ? ` · Spread ESPN ${context.lineMovement.spreadLine}`
        : "";
      return {
        id: "handicap-dnb-specialist",
        agent: "Especialista Handicap Asiático & DNB",
        family: "Mercados e preços",
        status: "executed" as const,
        vote,
        confidence: Number(Math.max(dnbHome.effectiveProb, dnbAway.effectiveProb, 0.52).toFixed(3)),
        reason: `Casa 0.0 DNB ${pct(dnbHome.effectiveProb)} vs Fora 0.0 DNB ${pct(dnbAway.effectiveProb)}${spreadNote}.`,
      };
    })(),
    (() => {
      const lm = context?.lineMovement;
      const hasOu = Boolean(lm && lm.overUnderLine !== null && lm.overOdds && lm.underOdds && lm.overOdds > 1 && lm.underOdds > 1);
      if (!fair && !hasOu) {
        return {
          id: "market-efficiency-clv",
          agent: "Eficiência de Mercado, O/U & CLV",
          family: "Mercados e preços",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Aguardar odds 1X2 ou linha Over/Under da ESPN.",
        };
      }
      const bestSide = evaluated[0];
      const vote: "1" | "X" | "2" | "neutro" =
        bestSide && bestSide.edge >= 0.025 && (bestSide.ev ?? 0) >= 0.02 && !marketGapWarning
          ? outcomeCode(bestSide.key)
          : "neutro";
      return {
        id: "market-efficiency-clv",
        agent: "Eficiência de Mercado, O/U & CLV",
        family: "Mercados e preços",
        status: "executed" as const,
        vote,
        confidence: bestSide ? Number(Math.min(0.88, Math.max(0.5, bestSide.probability)).toFixed(3)) : 0.5,
        reason: fair
          ? `Margem bookmaker ${((sum - 1) * 100).toFixed(1)}%${hasOu ? ` · O/U ${lm!.overUnderLine} (${lm!.overOdds!.toFixed(2)}/${lm!.underOdds!.toFixed(2)})` : ""}${bestSide ? ` · melhor margem ${pct(bestSide.edge)}` : ""}.`
          : `Linha O/U ${lm!.overUnderLine} (${lm!.overOdds!.toFixed(2)} / ${lm!.underOdds!.toFixed(2)}).`,
      };
    })(),
  ];


  const autonomousPreVotes = buildAutonomousPreMatchAgents({
    match,
    context,
    formHomeStats,
    formAwayStats,
    hasForm,
    hasHistoricalStrength,
    forecastAvailable,
    rawModelProbabilities,
    probabilities,
    fair,
    overround,
    marketGapWarning,
    avgModelTvd,
    kellyFraction: bestKelly,
    reliability: reliabilityBreakdown,
    evoDiagnostics: evoResult.diagnostics,
    learningState: resolvedLearning,
    propsForecast,
  });

  const everyVote: AgentConsensusVote[] = [
    ...agentVotes,
    ...evoResult.evolutionAgents,
    ...autonomousPreVotes,
  ];
  const allVotes = everyVote.filter((v) => !isRetiredAgent(v.id));

  let resolvedFamilyWeights = options?.familyWeights;
  if (!resolvedFamilyWeights && resolvedLearning?.familyWeightsPre && Object.keys(resolvedLearning.familyWeightsPre).length > 0) {
    resolvedFamilyWeights = resolvedLearning.familyWeightsPre;
  } else if (!resolvedFamilyWeights && typeof window !== "undefined") {
    try {
      const famMap = buildFamilyReliabilityMap(window.localStorage);
      resolvedFamilyWeights = Object.fromEntries(
        Object.entries(famMap).map(([k, v]) => [k, Number((0.6 + v * 0.8).toFixed(3))])
      );
    } catch {
      resolvedFamilyWeights = undefined;
    }
  }
  const resolvedAgentWeights = withLearnedWeights(resolvedLearning?.agentWeightsPre);
  const decorrelatedConsensus = decorrelateAgentVotes(
    allVotes,
    resolvedFamilyWeights,
    resolvedAgentWeights
  );
  const precisionMeta = evaluatePrecisionMetaConsensus({
    votes: allVotes,
    decorrelatedConsensus,
    reliabilityTotal,
    marketGapWarning,
  });

  const autonomousPreRefinement =
    probabilities && forecastAvailable && !marketAnchored
      ? refinePreMatchProbabilitiesWithAutonomousAgents({
          baseProbabilities: probabilities,
          match,
          context,
          evoDiagnostics: evoResult.diagnostics,
          decorrelatedConsensus,
          learningState: resolvedLearning,
          marketGapWarning,
          blockingFlagsCount: blockingFlags.length,
        })
      : { probabilities, adjustmentNote: null };
  const operationalProbabilities = autonomousPreRefinement.probabilities;
  const operationalFair =
    fair && evoResult.diagnostics.shin
      ? {
          home: evoResult.diagnostics.shin.home,
          draw: evoResult.diagnostics.shin.draw,
          away: evoResult.diagnostics.shin.away,
        }
      : fair;
  const opOutcomes = operationalProbabilities
    ? [
        {
          key: "home" as const,
          label: `Vitória ${match.home}`,
          probability: operationalProbabilities.home,
          odds: match.odds?.home,
        },
        {
          key: "draw" as const,
          label: "Empate",
          probability: operationalProbabilities.draw,
          odds: match.odds?.draw,
        },
        {
          key: "away" as const,
          label: `Vitória ${match.away}`,
          probability: operationalProbabilities.away,
          odds: match.odds?.away,
        },
      ]
    : outcomes;
  const operationalTop = opOutcomes.length
    ? [...opOutcomes].sort((a, b) => b.probability - a.probability)[0]
    : top;
  const opEvaluated =
    operationalFair && operationalProbabilities
      ? opOutcomes
          .map((o) => ({
            ...o,
            edge: o.probability - operationalFair[o.key],
            ev: o.odds ? o.probability * o.odds - 1 : null,
          }))
          .sort((a, b) => b.edge - a.edge)
      : [];
  const opValueBets: ValueBetCandidate[] = opEvaluated.flatMap((candidate) => {
    if (!candidate.odds || !validOdds(candidate.odds) || candidate.ev === null) return [];
    const marketProbability = operationalFair![candidate.key];
    const modelFairOdds = 1 / candidate.probability;
    const minimumOddsForTwoPctEv = 1.02 / candidate.probability;
    const b = candidate.odds - 1;
    const fullKelly = (candidate.probability * candidate.odds - 1) / b;
    const quarterKellyPct = modelEdgeValidated ? Number(Math.max(0, Math.min(0.05, fullKelly * 0.25)).toFixed(4)) : 0;
    const mathematicallyQualified = candidate.edge >= 0.03 && candidate.ev >= 0.02;
    const outcome: ValueBetCandidate["outcome"] = candidate.key === "home" ? "1" : candidate.key === "draw" ? "X" : "2";
    const candidateDegraded = isTargetCodeDegraded(outcome);
    const actionable = modelEdgeValidated && mathematicallyQualified && confidenceEvidence && !marketGapWarning &&
      !candidateDegraded && blockingFlags.length === 0;
    const reasons = [
      `Edge de ${(candidate.edge * 100).toFixed(1)} p.p. face à probabilidade de mercado sem margem.`,
      `EV ${(candidate.ev * 100).toFixed(1)}% à odd ${candidate.odds.toFixed(2)}; odd mínima para EV +2%: ${minimumOddsForTwoPctEv.toFixed(2)}.`,
      ...(!confidenceEvidence ? ["Qualidade/amostra ainda não permite transformar o valor matemático em entrada acionável."] : []),
      ...(marketGapWarning ? ["Divergência excessiva entre modelo e mercado: entrada bloqueada."] : []),
      ...(candidateDegraded ? ["Calibração do mercado degradada: entrada bloqueada."] : []),
      ...(blockingFlags.length ? ["Existem bloqueios de qualidade de dados."] : []),
      ...(!modelEdgeValidated ? [UNVALIDATED_AGENT_NOTE] : []),
    ];
    return [{
      outcome,
      selection: candidate.label,
      modelProbability: candidate.probability,
      marketProbability,
      odds: candidate.odds,
      modelFairOdds,
      minimumOddsForTwoPctEv,
      edge: candidate.edge,
      expectedValue: candidate.ev,
      quarterKellyPct,
      mathematicallyQualified,
      actionable,
      reasons,
    }];
  }).sort((a, b) => b.expectedValue - a.expectedValue);

  const opBest = opEvaluated[0];
  const opValue = Boolean(
    opBest &&
      opBest.edge >= 0.03 &&
      opBest.ev !== null &&
      opBest.ev >= 0.02 &&
      confidenceEvidence &&
      !marketGapWarning
  );
  const opTargetBestCode: "1" | "X" | "2" | null = opBest
    ? opBest.key === "home"
      ? "1"
      : opBest.key === "draw"
        ? "X"
        : "2"
    : null;
  const opTargetMarketDegraded = isTargetCodeDegraded(opTargetBestCode);
  const opBestSteamMovePct = (() => {
    const lm = context?.lineMovement;
    if (!opBest || !lm) return 0;
    const open =
      opBest.key === "home"
        ? lm.openHomeOdds
        : opBest.key === "draw"
          ? lm.openDrawOdds
          : lm.openAwayOdds;
    const close =
      opBest.key === "home"
        ? lm.closeHomeOdds
        : opBest.key === "draw"
          ? lm.closeDrawOdds
          : lm.closeAwayOdds;
    if (!open || !close || open <= 1 || close <= 1) return 0;
    return (open - close) / open;
  })();
  const opBestSteamAgainst = opBestSteamMovePct <= -0.05;
  const opBestSevereSteamAgainst =
    opBestSteamMovePct <= -0.09 ||
    (opBestSteamMovePct <= -0.06 && Boolean(opBest && opBest.edge < 0.08));
  const opBestInjuryAgainst = Boolean(
    opBest &&
      context?.availability &&
      ((opBest.key === "home" &&
        context.availability.homeInjuries - context.availability.awayInjuries >= 3) ||
        (opBest.key === "away" &&
          context.availability.awayInjuries - context.availability.homeInjuries >= 3))
  );
  const opConsensusFracturedBlock =
    decorrelatedConsensus.fractured &&
    decorrelatedConsensus.weightedConsensusPct < 60 &&
    Boolean(opBest && opBest.edge < 0.07);
  const opInjuryUnconfirmedBlock =
    opBestInjuryAgainst &&
    evoResult.diagnostics.lineupRecalc.status !== "executed" &&
    Boolean(opBest && opBest.edge < 0.06);
  const opBestFatigueAgainst = Boolean(
    opBest &&
      ((opBest.key === "home" && restHomeUnder72 && !restAwayUnder72) ||
        (opBest.key === "away" && restAwayUnder72 && !restHomeUnder72))
  );
  const opBestRegressionAgainst = Boolean(
    opBest &&
      evoResult.diagnostics.finishingRegression &&
      ((opBest.key === "home" && evoResult.diagnostics.finishingRegression.regressionXgShiftHome <= -0.15) ||
        (opBest.key === "away" && evoResult.diagnostics.finishingRegression.regressionXgShiftAway <= -0.15))
  );
  const opLineupAdverseAgainst = Boolean(
    opBest &&
      evoResult.diagnostics.lineupRecalc.status === "executed" &&
      ((opBest.key === "home" &&
        evoResult.diagnostics.lineupRecalc.adjustedHomeXg - match.homeXg <= -0.12) ||
        (opBest.key === "away" &&
          evoResult.diagnostics.lineupRecalc.adjustedAwayXg - match.awayXg <= -0.12))
  );
  const opTwoLegHoldRisk = Boolean(
    opBest &&
      opBest.key !== "draw" &&
      evoResult.diagnostics.twoLeg.isSecondLeg &&
      evoResult.diagnostics.twoLeg.homeAggregateLead !== null &&
      ((opBest.key === "home" && evoResult.diagnostics.twoLeg.homeAggregateLead >= 2) ||
        (opBest.key === "away" && evoResult.diagnostics.twoLeg.homeAggregateLead <= -2))
  );

  const rawOpKelly = opValue && opBest?.odds ? quarterKelly(opBest.probability, opBest.odds) : 0;
  let adjustedOpKelly = rawOpKelly;
  const opProtectiveAdjustments: string[] = [...learnedCalib.appliedNotes];
  if (autonomousPreRefinement.adjustmentNote) {
    opProtectiveAdjustments.push(autonomousPreRefinement.adjustmentNote);
  }
  const opTargetBiasStat =
    opTargetBestCode && resolvedLearning?.leagueMarketBias[`${match.league}|${opTargetBestCode}`];
  if (rawOpKelly > 0) {
    if (opTargetBiasStat && opTargetBiasStat.status === "sobreconfiante") {
      adjustedOpKelly *= 0.8;
      opProtectiveAdjustments.push(`Stake ×0,80 por sobreconfiança histórica em ${match.league} (${opTargetBestCode})`);
    }
    if (opBestSteamAgainst) {
      adjustedOpKelly *= 0.5;
      opProtectiveAdjustments.push("Stake ×0,50 por steam contrário");
    }
    if (opBestInjuryAgainst) {
      adjustedOpKelly *= 0.5;
      opProtectiveAdjustments.push("Stake ×0,50 por baixas médicas");
    }
    if (opLineupAdverseAgainst) {
      adjustedOpKelly *= 0.85;
      opProtectiveAdjustments.push("Stake ×0,85 por recálculo de xG no 11 inicial contra a seleção");
    }
    if (opBestFatigueAgainst) {
      adjustedOpKelly *= 0.78;
      opProtectiveAdjustments.push("Stake ×0,78 por fadiga <72h");
    }
    if (opBestRegressionAgainst) {
      adjustedOpKelly *= 0.82;
      opProtectiveAdjustments.push("Stake ×0,82 por regressão de finalização");
    }
    if (opTwoLegHoldRisk) {
      adjustedOpKelly *= 0.85;
      opProtectiveAdjustments.push("Stake ×0,85 por gestão de eliminatória confortável na 2.ª mão");
    }
    if (shortTeamSample) {
      adjustedOpKelly *= 0.75;
      opProtectiveAdjustments.push("Stake ×0,75 por amostra curta da equipa");
    }
    if (avgModelTvd !== null && avgModelTvd > 0.08) {
      const dispScale = Math.max(0.65, 1 / (1 + (avgModelTvd - 0.08) * 3));
      adjustedOpKelly *= dispScale;
      opProtectiveAdjustments.push(`Stake ×${dispScale.toFixed(2)} por dispersão inter-modelos`);
    }
    if (precisionMeta.trapVetoes >= 2 && opBest && opBest.edge < 0.06) {
      adjustedOpKelly *= 0.72;
      opProtectiveAdjustments.push(`Stake ×0,72 por ${precisionMeta.trapVetoes} vetos anti-armadilha`);
    }
  }
  const opBestKelly = opTargetMarketDegraded || !modelEdgeValidated
    ? 0
    : Number(Math.max(0, Math.min(0.05, adjustedOpKelly)).toFixed(4));

  // Keep user-facing findings & caution synchronized with the operational probabilities and Shin fair odds
  if (findings[1]?.agent === "Modelo de golos" && forecastAvailable && operationalProbabilities) {
    findings[1] = {
      agent: "Modelo de golos",
      status: "executed",
      summary: `Ensemble 1X2 (${hasHistoricalStrength ? "Dixon–Coles histórico" : "forma recente"} + mercado sem margem): ${pct(operationalProbabilities.home)} / ${pct(operationalProbabilities.draw)} / ${pct(operationalProbabilities.away)}; modelo bruto ${rawModelProbabilities ? `${pct(rawModelProbabilities.home)} / ${pct(rawModelProbabilities.draw)} / ${pct(rawModelProbabilities.away)}` : "—"} · xG ${match.homeXg.toFixed(2)} vs ${match.awayXg.toFixed(2)}.`,
    };
  }
  if (findings[2]?.agent === "Mercado e preços" && operationalFair) {
    findings[2] = {
      agent: "Mercado e preços",
      status: "executed",
      summary: `Mercado justo (margem ${((sum - 1) * 100).toFixed(1)}%): ${pct(operationalFair.home)} / ${pct(operationalFair.draw)} / ${pct(operationalFair.away)}.${lineMoveNote}`,
    };
  }
  if (findings[3]?.agent === "Risco e decisão") {
    findings[3] = {
      agent: "Risco e decisão",
      status: "executed",
      summary: opValue && opBest
        ? `Edge ${pct(opBest.edge)} e EV ${pct(opBest.ev!)} em ${opBest.label}; fração conservadora ¼-Kelly ${pct(opBestKelly)}.`
        : "Sem vantagem estatística verificada acima dos limiares; recomendação de não aposta.",
    };
  }

  const opCautionNotes: string[] = [];
  if (opTargetMarketDegraded) {
    opCautionNotes.push("Mercado alvo em degradação recente na calibração — aposta suspensa preventivamente.");
  }
  if (context?.availability && (context.availability.homeInjuries > 0 || context.availability.awayInjuries > 0)) {
    opCautionNotes.push(
      `Baixas médicas registadas: ${context.availability.homeInjuries} na casa / ${context.availability.awayInjuries} no visitante${context.availability.injuryNames.length ? ` (${context.availability.injuryNames.slice(0, 3).join(", ")})` : ""}.`
    );
  }
  if (marketGapWarning) {
    opCautionNotes.push("Divergência ≥ 20 p.p. entre modelo e mercado: possível informação externa não refletida.");
  }
  if (opBestSteamAgainst) {
    opCautionNotes.push("Pressão de mercado (steam) contra a seleção principal — stake reduzido a 50%.");
  }
  if (opBestInjuryAgainst) {
    opCautionNotes.push("Desequilíbrio relevante de baixas médicas contra o lado selecionado.");
  }
  if (opBestFatigueAgainst) {
    opCautionNotes.push("Equipa selecionada com descanso inferior a 72h face ao adversário.");
  }
  if (opBestRegressionAgainst) {
    opCautionNotes.push("Risco de regressão de finalização: ritmo recente de golos acima do xG estrutural.");
  }
  if (shortTeamSample) {
    opCautionNotes.push("Amostra individual curta (<10 jogos na divisão) — aplicado encolhimento bayesiano.");
  }
  if (evoResult.diagnostics.weather.totalGoalsMultiplier < 1) {
    opCautionNotes.push("Clima adverso detetado (chuva/vento forte) — maior variância de golos.");
  }
  if (!hasHistoricalStrength && forecastAvailable) {
    opCautionNotes.push("Baseado apenas em forma recente (sem 8+ jogos históricos da liga sincronizados).");
  }
  const opCaution = opCautionNotes.length ? opCautionNotes.join(" ") : null;

  const breakdown = { "1": 0, X: 0, "2": 0, neutro: 0 };
  for (const v of allVotes) {
    if (v.status !== "executed") continue;
    // Value/stake detectors are not outcome predictors: count them as neutral in the 1X2 breakdown.
    breakdown[isOutcomeVoter(v) ? v.vote : "neutro"]++;
  }
  const executedAgents = allVotes.filter((v) => v.status === "executed").length;
  const decisiveVotes = breakdown["1"] + breakdown.X + breakdown["2"];

  // Family-decorrelated consensus drives decisions; raw votes remain available for audit.
  const topOutcomeConsensus = decorrelatedConsensus.topOutcome;
  const votesForTop = topOutcomeConsensus ? breakdown[topOutcomeConsensus] : 0;
  const consensusPct = decorrelatedConsensus.weightedConsensusPct;
  const meetsThreshold75 = decorrelatedConsensus.weightedMeetsThreshold75;
  const topSelectionConsensus =
    topOutcomeConsensus === "1"
      ? match.home
      : topOutcomeConsensus === "X"
        ? "Empate"
        : topOutcomeConsensus === "2"
          ? match.away
          : null;

  const agentConsensus: AgentConsensusSummary = {
    votes: allVotes,
    executedAgents,
    totalAgents: allVotes.length,
    decisiveVotes,
    breakdown,
    topOutcome: topOutcomeConsensus,
    topSelection: topSelectionConsensus,
    votesForTop,
    consensusPct,
    meetsThreshold75,
    summary:
      topOutcomeConsensus && decisiveVotes > 0
        ? decorrelatedConsensus.summary
        : "Sem quórum decisivo dos agentes para consenso.",
  };

  let recommendation: MatchBetRecommendation;
  if (!forecastAvailable || blockingFlags.length > 0 || !operationalProbabilities) {
    recommendation = {
      action: "nao_apostar",
      headline: "Não apostar — dados insuficientes",
      targetOutcome: null,
      targetPick: null,
      targetSelection: null,
      targetOdds: null,
      modelProbability: null,
      consensusProbability: null,
      edge: null,
      expectedValue: null,
      stakePct: 0,
      reasons: blockingFlags.length ? blockingFlags : ["Sem distribuição pré-jogo válida."],
      caution: opCaution,
    };
  } else if (!operationalFair || !match.odds) {
    if (meetsThreshold75 && topOutcomeConsensus && topSelectionConsensus) {
      const k = topOutcomeConsensus === "1" ? "home" : topOutcomeConsensus === "X" ? "draw" : "away";
      const modelProb = operationalProbabilities[k];
      recommendation = {
        action: "observar",
        headline: `Sem odds · ${topOutcomeConsensus === "X" ? "Empate" : `Vitória ${topSelectionConsensus}`}: ${pct(modelProb)} de probabilidade`,
        targetOutcome: topOutcomeConsensus,
        targetPick: `${topOutcomeConsensus} · ${topSelectionConsensus}`,
        targetSelection: topSelectionConsensus,
        targetOdds: null,
        modelProbability: modelProb,
        consensusProbability: null,
        edge: null,
        expectedValue: null,
        stakePct: 0,
        reasons: [
          agentConsensus.summary,
          ...contextReasons,
          "A ESPN não publicou odds 1X2 completas neste momento; validar preço antes de apostar.",
        ],
        caution: opCaution,
      };
    } else {
      const topKey = operationalTop ? operationalTop.key : null;
      recommendation = {
        action: "observar",
        headline: operationalTop ? `Sem odds · Tendência: ${operationalTop.label}` : "Observar — sem odds",
        targetOutcome: topKey ? outcomeCode(topKey) : null,
        targetPick: operationalTop?.label ?? null,
        targetSelection: operationalTop?.label ?? null,
        targetOdds: null,
        modelProbability: operationalTop?.probability ?? null,
        consensusProbability: null,
        edge: null,
        expectedValue: null,
        stakePct: 0,
        reasons: [
          ...contextReasons,
          "A ESPN não publicou odds 1X2 completas; sem preço verificado não há recomendação de aposta.",
        ],
        caution: opCaution,
      };
    }
  } else if (
    opValue &&
    opBest &&
    opBest.odds &&
    opBest.odds > 1.4 &&
    !marketGapWarning &&
    !opBestSevereSteamAgainst &&
    !opTargetMarketDegraded &&
    !opConsensusFracturedBlock &&
    !opInjuryUnconfirmedBlock
  ) {
    const code = outcomeCode(opBest.key);
    const consProb = match.consensus
      ? opBest.key === "home"
        ? match.consensus.home
        : opBest.key === "draw"
          ? match.consensus.draw
          : match.consensus.away
      : null;
    recommendation = {
      action: modelEdgeValidated ? "apostar" : "observar",
      headline: !modelEdgeValidated
        ? `Valor teórico por validar: ${opBest.label} (${code})`
        : meetsThreshold75 && topOutcomeConsensus === code
        ? `Apostar em: ${opBest.label} (${code}) · Consenso ${consensusPct.toFixed(0)}%`
        : `Apostar em: ${opBest.label} (${code})`,
      targetOutcome: code,
      targetPick: `${code} · ${opBest.label}`,
      targetSelection: outcomeName(opBest.key),
      targetOdds: opBest.odds,
      modelProbability: opBest.probability,
      consensusProbability: consProb,
      edge: opBest.edge,
      expectedValue: opBest.ev,
      stakePct: Number((opBestKelly * 100).toFixed(1)),
      reasons: [
        ...(meetsThreshold75 ? [agentConsensus.summary] : []),
        precisionMeta.summary,
        `Valor matemático (+EV): odd ${opBest.odds.toFixed(2)} oferece EV +${(opBest.ev! * 100).toFixed(1)}% (modelo ${pct(opBest.probability)} vs mercado justo ${pct(operationalFair[opBest.key])}, margem +${(opBest.edge * 100).toFixed(1)} p.p.).`,
        ...contextReasons,
        `${modelEdgeValidated ? `Gestão de banca: fração ¼-Kelly de ${(opBestKelly * 100).toFixed(1)}% · ` : ""}Fiabilidade dos agentes ${reliabilityTotal}/100 (${reliabilityBreakdown.grade}).`,
      ],
      caution: modelEdgeValidated ? opCaution : [UNVALIDATED_AGENT_NOTE, opCaution].filter(Boolean).join(" "),
    };
  } else if (meetsThreshold75 && topOutcomeConsensus && topSelectionConsensus && !marketGapWarning) {
    const key = topOutcomeConsensus === "1" ? "home" : topOutcomeConsensus === "X" ? "draw" : "away";
    const oddsVal = match.odds[key];
    const modelProb = operationalProbabilities[key];
    const edgeVal = modelProb - operationalFair[key];
    const evVal = modelProb * oddsVal - 1;
    const consProb = match.consensus ? match.consensus[key] : null;
    recommendation = {
      action: "observar",
      headline: `${topOutcomeConsensus === "X" ? "Empate" : `Vitória ${topSelectionConsensus}`}: ${pct(operationalProbabilities[topOutcomeConsensus === "1" ? "home" : topOutcomeConsensus === "X" ? "draw" : "away"])} de probabilidade · observar`,
      targetOutcome: topOutcomeConsensus,
      targetPick: `${topOutcomeConsensus} · ${topSelectionConsensus}`,
      targetSelection: topSelectionConsensus,
      targetOdds: oddsVal,
      modelProbability: modelProb,
      consensusProbability: consProb,
      edge: edgeVal,
      expectedValue: evVal,
      stakePct: 0,
      reasons: [
        agentConsensus.summary,
        ...contextReasons,
        `O consenso dos agentes é um sinal auxiliar, não prova de valor. Edge ${pct(edgeVal)} e EV ${pct(evVal)} foram calculados, mas os requisitos cumulativos de qualidade e entrada não foram todos satisfeitos; manter em observação.`,
      ],
      caution: opCaution,
    };
  } else if (
    match.consensus &&
    match.consensus.sameFavorite &&
    match.consensus.marketAgreement >= 0.78 &&
    match.consensus.topProbability >= 0.52
  ) {
    const c = match.consensus;
    const key = c.topOutcome === "1" ? "home" : c.topOutcome === "X" ? "draw" : "away";
    const oddsVal = match.odds[key];
    const modelProb = operationalProbabilities[key];
    const edgeVal = modelProb - operationalFair[key];
    const evVal = modelProb * oddsVal - 1;
    recommendation = {
      action: "observar",
      headline: `Mercado e modelo convergem — observar: ${c.topSelection}`,
      targetOutcome: c.topOutcome,
      targetPick: `${c.topOutcome} · ${c.topSelection}`,
      targetSelection: c.topSelection,
      targetOdds: oddsVal,
      modelProbability: modelProb,
      consensusProbability: c.topProbability,
      edge: edgeVal,
      expectedValue: evVal,
      stakePct: 0,
      reasons: [
        `Convergência modelo/mercado (${pct(c.marketAgreement)}), mas o consenso por si só não prova valor esperado positivo.`,
        ...contextReasons,
        `Preço atual @ ${oddsVal.toFixed(2)}: edge ${pct(edgeVal)} e EV ${pct(evVal)}. Manter como tendência até cumprir os critérios de entrada e qualidade de amostra.`,
      ],
      caution: opCaution,
    };
  } else {
    const topKey = opOutcomes.length
      ? [...opOutcomes].sort((a, b) => b.probability - a.probability)[0].key
      : "home";
    const topFair = operationalFair[topKey];
    recommendation = {
      action: "nao_apostar",
      headline: marketGapWarning
        ? "Evitar — divergência forte modelo vs mercado"
        : "Não apostar — jogo equilibrado / sem valor",
      targetOutcome: null,
      targetPick: null,
      targetSelection: null,
      targetOdds: null,
      modelProbability: operationalTop?.probability ?? null,
      consensusProbability: match.consensus?.topProbability ?? null,
      edge: opBest?.edge ?? null,
      expectedValue: opBest?.ev ?? null,
      stakePct: 0,
      reasons: [
        ...contextReasons,
        marketGapWarning
          ? `O modelo (${pct(operationalProbabilities[topKey])}) diverge em excesso do mercado justo (${pct(topFair)}) sem justificação confirmada.`
          : `Nenhuma seleção cumpriu cumulativamente os requisitos de qualidade da amostra, odd > 1,40, edge ≥ 3 p.p. e EV ≥ 2%.`,
      ],
      caution: opCaution,
    };
  }

  const contextAgeMin = context?.fetchedAt
    ? Math.max(0, (Date.now() - Date.parse(context.fetchedAt)) / 60_000)
    : null;
  const contextFreshness: AgentTrustDiagnostics["contextFreshness"] = !context
    ? "ausente"
    : contextAgeMin !== null && Number.isFinite(contextAgeMin) && contextAgeMin > 30
      ? "envelhecido"
      : "fresco";
  const calibrationHealth: AgentTrustDiagnostics["calibrationHealth"] = opTargetMarketDegraded
    ? "degradada"
    : calibration && calibration.observations >= 20
      ? (calibration.brier ?? 0) > 0.22 || (calibration.logLoss ?? 0) > 0.68
        ? "degradada"
        : "validada"
      : "provisória";
  const activeRisks = [
    ...(opTargetMarketDegraded ? ["Degradação ativa no mercado selecionado"] : []),
    ...(marketGapWarning ? ["Divergência material ≥20 p.p. modelo vs mercado"] : []),
    ...(opBestSteamAgainst ? ["Movimento de linha (steam) contrário"] : []),
    ...(opBestInjuryAgainst ? ["Assimetria de lesões/baixas"] : []),
    ...(opLineupAdverseAgainst ? ["Recálculo do 11 inicial desfavorável à seleção"] : []),
    ...(opBestFatigueAgainst ? ["Congestão de calendário <72h"] : []),
    ...(opBestRegressionAgainst ? ["Risco de regressão de finalização"] : []),
    ...(opTwoLegHoldRisk ? ["2.ª mão com vantagem agregada confortável"] : []),
    ...(evoResult.diagnostics.weather.totalGoalsMultiplier < 1 ? ["Clima adverso (chuva/vento)"] : []),
    ...(shortTeamSample ? ["Amostra curta da equipa na divisão"] : []),
    ...(decorrelatedConsensus.fractured && decisiveVotes >= 3 ? ["Consenso inter-agentes fragmentado"] : []),
  ];
  const overallTrustScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        reliabilityTotal * 0.65 +
          (crossModelAgreementPct ?? (hasForm ? 62 : 40)) * 0.2 +
          (calibrationHealth === "validada" ? 15 : calibrationHealth === "provisória" ? 8 : 0) -
          (activeRisks.length * 4)
      )
    )
  );
  const trustDiagnostics: AgentTrustDiagnostics = {
    overallTrustScore,
    trustGrade:
      overallTrustScore >= 72 ? "Elevada" : overallTrustScore >= 46 ? "Moderada" : "Baixa",
    crossModelAgreementPct,
    avgModelTvd,
    decisiveFamiliesCount: decorrelatedConsensus.decisiveFamiliesCount,
    consensusFractured: decorrelatedConsensus.fractured,
    targetMarketDegraded: opTargetMarketDegraded,
    calibrationHealth,
    contextFreshness,
    activeRisks,
    protectiveAdjustments: opProtectiveAdjustments,
  };

  const coordinatorReasons = [
    ...(decorrelatedConsensus.fractured ? ["Consenso fragmentado entre famílias independentes."] : []),
    ...(decorrelatedConsensus.decisiveFamiliesCount < 2 ? ["Menos de duas famílias independentes emitiram voto decisivo."] : []),
    ...(decorrelatedConsensus.weightedConsensusPct < 60 ? ["Acordo ponderado inferior a 60%."] : []),
    ...(opTargetMarketDegraded ? ["O mercado selecionado apresenta calibração degradada."] : []),
    ...(marketGapWarning ? ["Divergência material entre modelo e mercado."] : []),
  ];
  const coordinator: AgentCoordinatorDiagnostics = {
    status: executedAgents === 0 || decorrelatedConsensus.decisiveFamiliesCount < 2
      ? "insuficiente"
      : decorrelatedConsensus.fractured || decorrelatedConsensus.weightedConsensusPct < 60
        ? "divergência"
        : "consenso",
    action: blockingFlags.length > 0 ? "abster"
      : opTargetMarketDegraded || marketGapWarning || decorrelatedConsensus.fractured
        ? "observar"
        : "prosseguir",
    agreementPct: decorrelatedConsensus.weightedConsensusPct,
    decisiveFamilies: decorrelatedConsensus.decisiveFamiliesCount,
    fractured: decorrelatedConsensus.fractured,
    reasons: coordinatorReasons.length ? coordinatorReasons : ["Famílias independentes sem conflito material detetado; aplicar os restantes controlos de valor e risco."],
  };

  const evaluatePreMatchStudy = (): PreMatchMultiMarketStudy | null => {
    if (!forecastAvailable || !probabilities) return null;
    if (blockingFlags.length > 0) {
      return {
        status: "bloqueado",
        blockedReason: blockingFlags[0],
        adjustedXg: {
          home: Number(match.homeXg.toFixed(2)),
          away: Number(match.awayXg.toFixed(2)),
          total: Number((match.homeXg + match.awayXg).toFixed(2)),
        },
        tacticalProfile: "Bloqueado por qualidade de dados insuficiente",
        bestPick: null,
        topOpportunities: [],
        studySummary: `Estudo pré-jogo bloqueado: ${blockingFlags[0]}`,
        keyDrivers: blockingFlags,
        ouEvaluation: null,
      };
    }

    const adjH = propAdjH;
    const adjA = propAdjA;
    const wMult = propWMult;
    const adjTotal = adjH + adjA;
    const adjMatrix = scoreMatrix(adjH, adjA, -0.1, 10);
    const adjMarkets = calculateMarketProbabilities(adjMatrix);
    const adjMap = new Map(adjMarkets.map((m) => [m.name, m.probability]));

    const matrixOuLine = (line: number): { over: number; under: number } => {
      const frac = Number((line - Math.floor(line)).toFixed(2));
      const evalWhole = (k: number) => {
        let pOver = 0;
        let pUnder = 0;
        for (let h = 0; h < adjMatrix.length; h++) {
          for (let a = 0; a < adjMatrix[h].length; a++) {
            const p = adjMatrix[h][a];
            if (h + a > k) pOver += p;
            else if (h + a < k) pUnder += p;
          }
        }
        const nonPush = pOver + pUnder;
        return nonPush > 0.05 ? { over: pOver / nonPush, under: pUnder / nonPush } : { over: 0.5, under: 0.5 };
      };
      const evalHalf = (halfFloor: number) => {
        let pOver = 0;
        for (let h = 0; h < adjMatrix.length; h++) {
          for (let a = 0; a < adjMatrix[h].length; a++) {
            if (h + a > halfFloor) pOver += adjMatrix[h][a];
          }
        }
        return { over: pOver, under: 1 - pOver };
      };
      if (Math.abs(frac - 0.5) < 0.05) return evalHalf(Math.floor(line));
      if (frac < 0.05) return evalWhole(Math.round(line));
      if (Math.abs(frac - 0.25) < 0.05) {
        const w = evalWhole(Math.floor(line));
        const h = evalHalf(Math.floor(line));
        return { over: (w.over + h.over) * 0.5, under: (w.under + h.under) * 0.5 };
      }
      // .75 quarter line
      const h = evalHalf(Math.floor(line));
      const w = evalWhole(Math.ceil(line));
      return { over: (h.over + w.over) * 0.5, under: (h.under + w.under) * 0.5 };
    };

    const lm = context?.lineMovement;
    let ouEvaluation: PreMatchMultiMarketStudy["ouEvaluation"] = null;
    if (lm && lm.overUnderLine !== null && lm.overOdds && lm.underOdds && lm.overOdds > 1 && lm.underOdds > 1) {
      const probsOu = matrixOuLine(lm.overUnderLine);
      const ouInv = 1 / lm.overOdds + 1 / lm.underOdds;
      if (ouInv >= 0.98 && ouInv <= 1.2) {
        ouEvaluation = {
          line: lm.overUnderLine,
          overProb: Number(probsOu.over.toFixed(4)),
          underProb: Number(probsOu.under.toFixed(4)),
          overOdds: lm.overOdds,
          underOdds: lm.underOdds,
          overEv: Number((probsOu.over * lm.overOdds - 1).toFixed(4)),
          underEv: Number((probsOu.under * lm.underOdds - 1).toFixed(4)),
        };
      }
    }

    type PreCand = PreMatchMarketOpportunity & { eqKey: string; conflictKey: string };
    const candidates: PreCand[] = [];
    const steamAgainstSide = (side: "home" | "draw" | "away") => {
      if (!lm) return false;
      const open = side === "home" ? lm.openHomeOdds : side === "draw" ? lm.openDrawOdds : lm.openAwayOdds;
      const close = side === "home" ? lm.closeHomeOdds : side === "draw" ? lm.closeDrawOdds : lm.closeAwayOdds;
      if (!open || !close || open <= 1 || close <= 1) return false;
      return (open - close) / open <= -0.05;
    };
    const steamSupportSide = (side: "home" | "draw" | "away") => {
      if (!lm) return false;
      const open = side === "home" ? lm.openHomeOdds : side === "draw" ? lm.openDrawOdds : lm.openAwayOdds;
      const close = side === "home" ? lm.closeHomeOdds : side === "draw" ? lm.closeDrawOdds : lm.closeAwayOdds;
      if (!open || !close || open <= 1 || close <= 1) return false;
      return (open - close) / open >= 0.04;
    };

    const computePreAgentStatsBacking = (
      category: PreMatchMarketCategory,
      eqKey: string,
      marketName: string,
    ): { delta: number; alignedCount: number; avgHitRate: number | null; tag: string | null } => {
      const executed = allVotes.filter((v) => v.status === "executed");
      const wantHome = eqKey.includes("home") || eqKey.includes("dnb-home") || eqKey.includes("ah-home") || /^Casa\b/i.test(marketName);
      const wantAway = eqKey.includes("away") || eqKey.includes("dnb-away") || eqKey.includes("ah-away") || /^Fora\b/i.test(marketName);
      const specialistIdsByCat: Record<PreMatchMarketCategory, Set<string>> = {
        "Resultado": new Set(["auto-multi-model-quorum", "auto-consensus-convergence-audit", "auto-agent-stats-family-router", "auto-espn-total-line-ev"]),
        "Dupla hipótese": new Set(["auto-double-chance-draw-shield", "auto-double-chance-safety", "auto-loss-resistance-index"]),
        "Handicap asiático": new Set(["handicap-dnb-specialist", "auto-handicap-spread-value", "auto-asian-ah-quarter-split", "auto-spread-implied-dominance", "auto-skellam-win-margin"]),
        "Handicap europeu": new Set(["handicap-dnb-specialist", "auto-handicap-spread-value", "auto-european-handicap-ceiling", "auto-blowout-margin"]),
        "Total de golos": new Set(["goals-totals-master", "auto-multi-market-goals-bias", "auto-ou-implied-tempo", "auto-espn-total-line-ev", "auto-scoring-floor", "auto-dixon-coles-lowscore"]),
        "Ambas marcam": new Set(["btts-clean-sheet", "auto-btts-symmetry-profile", "auto-both-score-chaos-guard", "auto-home-clean-sheet-shield"]),
        "Golos por equipa": new Set(["goals-totals-master", "auto-team-total-over15-edge", "auto-scoring-floor", "auto-attack-defense-mismatch"]),
        "Baliza inviolada": new Set(["btts-clean-sheet", "auto-win-to-nil-specialist", "auto-home-clean-sheet-shield", "auto-clean-sheet-l5-trend"]),
        "Cantos": new Set(["auto-corners-setpiece-pace", "auto-corner-differential-pressure", "auto-corners-line-over-under"]),
        "Remates enquadrados": new Set(["auto-sot-finishing-volume", "auto-sot-efficiency-edge", "xg-diff", "auto-attack-defense-mismatch"]),
        "Cartões": new Set(["auto-cards-discipline-tension", "auto-card-referee-derby-multiplier", "auto-cards-foul-aggression-pre"]),
        "Jogador a marcar": new Set(["auto-goalscorer-xg-concentration", "auto-scorer-anytime-value", "auto-lineup-xg-recalc-delta", "auto-finishing-regression-guard", "availability"]),
      };
      const catSpecSet = specialistIdsByCat[category] ?? new Set<string>();
      const aligned = executed.filter((v) => {
        if (catSpecSet.has(v.id)) {
          if (wantHome) return v.vote === "1" || v.vote === "neutro";
          if (wantAway) return v.vote === "2" || v.vote === "neutro";
          return true;
        }
        if (category === "Dupla hipótese") {
          if (marketName === "1X") return v.vote === "1" || v.vote === "X";
          if (marketName === "X2") return v.vote === "2" || v.vote === "X";
          if (marketName === "12") return v.vote === "1" || v.vote === "2";
        }
        if (wantHome) return v.vote === "1";
        if (wantAway) return v.vote === "2";
        return false;
      });
      if (!aligned.length) {
        return { delta: 0, alignedCount: 0, avgHitRate: null, tag: null };
      }
      const statEntries = aligned
        .map((v) => ({
          vote: v,
          stat: resolvedLearning?.agentStats?.[`pre:${v.id}`],
          weight: resolvedAgentWeights[v.id] ?? 1,
          famWeight: resolvedLearning?.familyWeightsPre?.[(v.family || "geral").toLowerCase()] ?? 1,
        }));
      const empirical = statEntries.filter((e) => e.stat && e.stat.resolved >= 3);
      let delta = 0;
      let avgHitRate: number | null = null;
      if (empirical.length > 0) {
        const wSum = empirical.reduce((s, e) => s + Math.min(1, (e.stat!.resolved) / 10), 0) || 1;
        const hitWeighted = empirical.reduce((s, e) => s + e.stat!.hitRate * Math.min(1, e.stat!.resolved / 10), 0) / wSum;
        const brierWeighted = empirical.reduce((s, e) => s + e.stat!.brier * Math.min(1, e.stat!.resolved / 10), 0) / wSum;
        avgHitRate = Number(hitWeighted.toFixed(4));
        const brierScoreDelta = (0.225 - brierWeighted) * 42;
        const hitScoreDelta = (hitWeighted - 0.52) * 28;
        delta = Math.max(-7, Math.min(7, Math.round(brierScoreDelta * 0.55 + hitScoreDelta * 0.45)));
      } else {
        const avgCombinedW = statEntries.reduce((s, e) => s + e.weight * 0.6 + e.famWeight * 0.4, 0) / statEntries.length;
        delta = Math.max(-3, Math.min(3, Math.round((avgCombinedW - 1) * 14)));
      }
      const tag =
        avgHitRate !== null
          ? `Agentes ${aligned.length} (${(avgHitRate * 100).toFixed(0)}% acerto empírico)`
          : aligned.length >= 4
            ? `${aligned.length} agentes alinhados`
            : null;
      return { delta, alignedCount: aligned.length, avgHitRate, tag };
    };

    const pushCand = (cfg: {
      id: string;
      market: string;
      selection: string;
      category: PreMatchMarketCategory;
      probability: number;
      bookOdds: number | null;
      marketImpliedProbability: number | null;
      eqKey: string;
      conflictKey: string;
      specificity?: number;
      evidenceBonus?: number;
      minProbability?: number;
      thesis: string;
      backingFactors: string[];
      cautionFlags?: string[];
    }) => {
      const lmBias = resolvedLearning?.leagueMarketBias?.[`${match.league}|${cfg.market}`];
      const calBiasMult =
        lmBias && (lmBias.status === "sobreconfiante" || lmBias.status === "subavaliado")
          ? lmBias.probMultiplier
          : 1;
      const matchingSpecialists = Object.values(
        resolvedLearning?.marketSpecialistStats ?? {}
      ).filter(
        (s) => s.phase === "pre" && s.league === match.league && s.market === cfg.market
      );
      if (matchingSpecialists.some((s) => s.status === "degradada")) {
        return;
      }
      const validatedSpecialists = matchingSpecialists.filter((s) => s.status === "validada");
      const avgSpecWeight = validatedSpecialists.length
        ? validatedSpecialists.reduce((sum, s) => sum + s.learnedWeight, 0) /
          validatedSpecialists.length
        : 1;
      const specDelta = validatedSpecialists.length
        ? Math.max(-6, Math.min(6, Math.round((avgSpecWeight - 1) * 45)))
        : 0;
      const agentStatsBacking = computePreAgentStatsBacking(cfg.category, cfg.eqKey, cfg.market);

      const prob = Math.max(0.01, Math.min(0.95, cfg.probability * calBiasMult));
      const minProb = cfg.minProbability ?? 0.44;
      if (!Number.isFinite(prob) || prob < minProb || prob > 0.89) return;
      const edge =
        cfg.marketImpliedProbability !== null ? prob - cfg.marketImpliedProbability : null;
      const expectedValue = cfg.bookOdds !== null ? prob * cfg.bookOdds - 1 : null;
      const degraded = Boolean(
        calibration?.degradedMarkets?.some(
          (d) =>
            d.trim() === cfg.market ||
            (d.includes(`(${cfg.market})`) && d.toLowerCase().includes(match.league.toLowerCase()))
        )
      );
      if (degraded) return;
      const kellyPct =
        modelEdgeValidated && !marketGapWarning && cfg.bookOdds && expectedValue !== null && expectedValue >= 0.02 && (edge ?? 0) >= 0.025
          ? Number((quarterKelly(prob, cfg.bookOdds) * 100).toFixed(1))
          : 0;

      const convPts =
        prob <= 0.78
          ? 24 + ((prob - 0.44) / 0.34) * 18
          : Math.max(18, 42 - ((prob - 0.78) / 0.11) * 14);
      const evPts =
        expectedValue !== null && expectedValue > 0 && (edge ?? 0) >= 0.02
          ? Math.min(18, expectedValue * 110)
          : expectedValue !== null && expectedValue < -0.04
            ? -8
            : 0;
      const samplePts = hasHistoricalStrength
        ? match.historicalMatches >= 60
          ? 14
          : match.historicalMatches >= 30
            ? 11
            : 7
        : -6;
      const consensusSideAlign =
        (cfg.eqKey.includes("home") && meetsThreshold75 && topOutcomeConsensus === "1") ||
        (cfg.eqKey.includes("away") && meetsThreshold75 && topOutcomeConsensus === "2") ||
        (cfg.eqKey.includes("draw") && meetsThreshold75 && topOutcomeConsensus === "X")
          ? 8
          : 0;
      const trustPts = reliabilityTotal >= 72 ? 8 : reliabilityTotal >= 50 ? 4 : -4;
      const trapPenalty =
        (shortTeamSample ? 7 : 0) +
        (marketGapWarning ? 14 : 0) +
        (lmBias?.status === "sobreconfiante" ? 8 : 0) +
        ((cfg.cautionFlags?.length ?? 0) * 4);

      const studyScore = Math.max(
        20,
        Math.min(
          98,
          Math.round(
            convPts +
              evPts +
              samplePts +
              (cfg.specificity ?? 8) +
              (cfg.evidenceBonus ?? 0) +
              consensusSideAlign +
              trustPts +
              specDelta +
              agentStatsBacking.delta -
              trapPenalty
          )
        )
      );
      const confidenceLabel: PreMatchMarketOpportunity["confidenceLabel"] =
        studyScore >= 78 && (prob >= 0.62 || (expectedValue ?? 0) >= 0.05)
          ? "Elite"
          : studyScore >= 68
            ? "Forte"
            : studyScore >= 56
              ? "Consistente"
              : "Moderado";

      candidates.push({
        id: cfg.id,
        market: cfg.market,
        selection: cfg.selection,
        category: cfg.category,
        probability: Number(prob.toFixed(4)),
        fairOdds: Number((1 / prob).toFixed(2)),
        bookOdds: cfg.bookOdds,
        marketImpliedProbability:
          cfg.marketImpliedProbability !== null ? Number(cfg.marketImpliedProbability.toFixed(4)) : null,
        edge: edge !== null ? Number(edge.toFixed(4)) : null,
        expectedValue: expectedValue !== null ? Number(expectedValue.toFixed(4)) : null,
        kellyPct,
        studyScore,
        confidenceLabel,
        thesis: cfg.thesis,
        backingFactors: [
          ...cfg.backingFactors,
          ...(agentStatsBacking.tag ? [agentStatsBacking.tag] : []),
          ...(specDelta >= 2 ? [`Especialista validado (+${specDelta} pts)`] : []),
        ].slice(0, 4),
        cautionFlags: [
          ...(cfg.cautionFlags ?? []),
          ...(lmBias?.status === "sobreconfiante" ? [`Calibração histórica em cautela (${cfg.market})`] : []),
          ...(agentStatsBacking.delta <= -4 ? ["Agentes desta categoria com acerto recente abaixo do ideal"] : []),
        ].slice(0, 3),
        supportingAgentsCount: agentStatsBacking.alignedCount,
        supportingAgentHitRate: agentStatsBacking.avgHitRate,
        eqKey: cfg.eqKey,
        conflictKey: cfg.conflictKey,
      });
    };

    // 1. 1X2 & Double Chance (using operational ensemble when odds exist, plus model/Shin EV)
    const studyProbs = operationalProbabilities ?? probabilities;
    const p1 = studyProbs.home;
    const pX = studyProbs.draw;
    const p2 = studyProbs.away;
    const fair1X = fair ? fair.home + fair.draw : null;
    const fairX2 = fair ? fair.draw + fair.away : null;
    const fair12 = fair ? fair.home + fair.away : null;

    pushCand({
      id: "pre-1",
      market: "1",
      selection: `Vitória ${match.home}`,
      category: "Resultado",
      probability: p1,
      bookOdds: match.odds?.home ?? null,
      marketImpliedProbability: evoResult.diagnostics.shin?.home ?? fair?.home ?? null,
      eqKey: "side-home-win",
      conflictKey: "side-outcome",
      specificity: 12,
      evidenceBonus:
        (steamSupportSide("home") ? 5 : steamAgainstSide("home") ? -6 : 0) +
        (restAwayUnder72 && !restHomeUnder72 ? 4 : restHomeUnder72 && !restAwayUnder72 ? -5 : 0) +
        (lineupAdverseAgainst && best?.key === "home" ? -5 : 0),
      thesis: `${match.home} projeta ${adjH.toFixed(2)} xG vs ${adjA.toFixed(2)} com força em casa e consenso alinhado.`,
      backingFactors: [
        `xG ajustado ${adjH.toFixed(2)}–${adjA.toFixed(2)}`,
        ...(hasHistoricalStrength ? [`Histórico ${match.historicalMatches}j`] : []),
        ...(steamSupportSide("home") ? ["Steam favorável casa"] : []),
      ],
      cautionFlags: [
        ...(steamAgainstSide("home") ? ["Steam contra vitória da casa"] : []),
        ...(restHomeUnder72 && !restAwayUnder72 ? ["Fadiga <72h na casa"] : []),
      ],
    });

    pushCand({
      id: "pre-2",
      market: "2",
      selection: `Vitória ${match.away}`,
      category: "Resultado",
      probability: p2,
      bookOdds: match.odds?.away ?? null,
      marketImpliedProbability: evoResult.diagnostics.shin?.away ?? fair?.away ?? null,
      eqKey: "side-away-win",
      conflictKey: "side-outcome",
      specificity: 12,
      evidenceBonus:
        (steamSupportSide("away") ? 5 : steamAgainstSide("away") ? -6 : 0) +
        (restHomeUnder72 && !restAwayUnder72 ? 4 : restAwayUnder72 && !restHomeUnder72 ? -5 : 0) +
        (lineupAdverseAgainst && best?.key === "away" ? -5 : 0),
      thesis: `${match.away} apresenta superioridade fora (${adjA.toFixed(2)} xG vs ${adjH.toFixed(2)}) para assegurar os 3 pontos.`,
      backingFactors: [
        `xG ajustado ${adjH.toFixed(2)}–${adjA.toFixed(2)}`,
        ...(hasHistoricalStrength ? [`Histórico ${match.historicalMatches}j`] : []),
        ...(steamSupportSide("away") ? ["Steam favorável fora"] : []),
      ],
      cautionFlags: [
        ...(steamAgainstSide("away") ? ["Steam contra vitória visitante"] : []),
        ...(restAwayUnder72 && !restHomeUnder72 ? ["Fadiga <72h fora"] : []),
      ],
    });

    pushCand({
      id: "pre-1x",
      market: "1X",
      selection: `${match.home} ou Empate`,
      category: "Dupla hipótese",
      probability: p1 + pX,
      bookOdds: null,
      marketImpliedProbability: fair1X,
      eqKey: "side-home-dc",
      conflictKey: "side-outcome",
      specificity: 9,
      evidenceBonus: (evoResult.diagnostics.derby.isDerby && p1 >= p2 ? 4 : 0) + (steamAgainstSide("home") ? -4 : 0),
      thesis: `${match.home} protege vitória e empate (${pct(p1 + pX)}) face a um visitante com produção ofensiva limitada (${adjA.toFixed(2)} xG).`,
      backingFactors: [`Probabilidade combinada ${pct(p1 + pX)}`, `xG ${adjH.toFixed(2)}–${adjA.toFixed(2)}`],
      cautionFlags: steamAgainstSide("home") ? ["Queda de confiança na linha casa"] : [],
    });

    pushCand({
      id: "pre-x2",
      market: "X2",
      selection: `Empate ou ${match.away}`,
      category: "Dupla hipótese",
      probability: pX + p2,
      bookOdds: null,
      marketImpliedProbability: fairX2,
      eqKey: "side-away-dc",
      conflictKey: "side-outcome",
      specificity: 9,
      evidenceBonus: (evoResult.diagnostics.derby.isDerby && p2 >= p1 ? 4 : 0) + (steamAgainstSide("away") ? -4 : 0),
      thesis: `${match.away} evita a derrota com boa margem (${pct(pX + p2)}), cobrindo equilíbrio e triunfo visitante.`,
      backingFactors: [`Probabilidade combinada ${pct(pX + p2)}`, `xG ${adjH.toFixed(2)}–${adjA.toFixed(2)}`],
      cautionFlags: steamAgainstSide("away") ? ["Queda de confiança na linha fora"] : [],
    });

    pushCand({
      id: "pre-12",
      market: "12",
      selection: `${match.home} ou ${match.away} (Sem empate)`,
      category: "Dupla hipótese",
      probability: p1 + p2,
      bookOdds: null,
      marketImpliedProbability: fair12,
      eqKey: "side-12",
      conflictKey: "side-outcome",
      specificity: 7,
      evidenceBonus: adjTotal >= 2.8 ? 3 : -4,
      thesis: `Tendência aberta (${adjTotal.toFixed(2)} xG) reduz probabilidade de igualdade até final.`,
      backingFactors: [`Probabilidade 12: ${pct(p1 + p2)}`],
    });

    // 2. Asian Handicaps (DNB 0.0 & +/- 1.0)
    const dnbHome = evoResult.diagnostics.asianHandicaps.find((a) => a.line === "Casa 0.0 (DNB)");
    const dnbAway = evoResult.diagnostics.asianHandicaps.find((a) => a.line === "Fora 0.0 (DNB)");
    const ahHomeMinus1 = evoResult.diagnostics.asianHandicaps.find((a) => a.line === "Casa -1.0");
    const ahHomePlus1 = evoResult.diagnostics.asianHandicaps.find((a) => a.line === "Casa +1.0");
    const ahAwayMinus1 = evoResult.diagnostics.asianHandicaps.find((a) => a.line === "Fora -1.0");
    const ahAwayPlus1 = evoResult.diagnostics.asianHandicaps.find((a) => a.line === "Fora +1.0");
    if (dnbHome) {
      pushCand({
        id: "pre-dnb-home",
        market: "Casa 0.0 (DNB)",
        selection: `${match.home} (Empate devolve)`,
        category: "Handicap asiático",
        probability: dnbHome.effectiveProb,
        bookOdds: null,
        marketImpliedProbability: fair && (fair.home + fair.away) > 0 ? fair.home / (fair.home + fair.away) : null,
        eqKey: "dnb-home",
        conflictKey: "side-outcome",
        specificity: 11,
        evidenceBonus: (steamSupportSide("home") ? 4 : 0) + (evoResult.diagnostics.elo?.eligible && evoResult.diagnostics.elo.eloDiff >= 70 ? 4 : 0),
        thesis: `Excluindo o empate, ${match.home} detém ${pct(dnbHome.effectiveProb)} de superioridade estrutural no encontro.`,
        backingFactors: [`DNB Casa ${pct(dnbHome.effectiveProb)}`, `xG ${adjH.toFixed(2)}–${adjA.toFixed(2)}`],
      });
    }
    if (dnbAway) {
      pushCand({
        id: "pre-dnb-away",
        market: "Fora 0.0 (DNB)",
        selection: `${match.away} (Empate devolve)`,
        category: "Handicap asiático",
        probability: dnbAway.effectiveProb,
        bookOdds: null,
        marketImpliedProbability: fair && (fair.home + fair.away) > 0 ? fair.away / (fair.home + fair.away) : null,
        eqKey: "dnb-away",
        conflictKey: "side-outcome",
        specificity: 11,
        evidenceBonus: (steamSupportSide("away") ? 4 : 0) + (evoResult.diagnostics.elo?.eligible && evoResult.diagnostics.elo.eloDiff <= -70 ? 4 : 0),
        thesis: `No cenário DNB (empate anulado), ${match.away} lidera com ${pct(dnbAway.effectiveProb)} de probabilidade.`,
        backingFactors: [`DNB Fora ${pct(dnbAway.effectiveProb)}`, `xG ${adjH.toFixed(2)}–${adjA.toFixed(2)}`],
      });
    }
    if (ahHomeMinus1 && ahHomeMinus1.effectiveProb >= 0.48) {
      pushCand({
        id: "pre-ah-home-m1",
        market: "Casa -1.0 (AH)",
        selection: `${match.home} vence por 2+ (1 golo devolve)`,
        category: "Handicap asiático",
        probability: ahHomeMinus1.effectiveProb,
        bookOdds: null,
        marketImpliedProbability: null,
        eqKey: "ah-home-m1",
        conflictKey: "side-outcome",
        specificity: 12,
        evidenceBonus: (adjH - adjA >= 1.1 ? 5 : 0) + (steamSupportSide("home") ? 3 : 0),
        thesis: `Diferencial ofensivo (${adjH.toFixed(2)} vs ${adjA.toFixed(2)} xG) projeta triunfo confortável com proteção de reembolso na margem mínima.`,
        backingFactors: [`AH -1.0 efetivo ${pct(ahHomeMinus1.effectiveProb)}`, `Justa @${ahHomeMinus1.fairOdds.toFixed(2)}`],
      });
    }
    if (ahHomePlus1 && ahHomePlus1.effectiveProb >= 0.56 && ahHomePlus1.effectiveProb <= 0.86) {
      pushCand({
        id: "pre-ah-home-p1",
        market: "Casa +1.0 (AH)",
        selection: `${match.home} +1.0 (derrota por 1 devolve)`,
        category: "Handicap asiático",
        probability: ahHomePlus1.effectiveProb,
        bookOdds: null,
        marketImpliedProbability: null,
        eqKey: "ah-home-p1",
        conflictKey: "side-outcome",
        specificity: 9,
        evidenceBonus: p1 + pX >= 0.65 ? 3 : 0,
        thesis: `Proteção asiática Casa +1.0 oferece margem defensiva sólida (${pct(ahHomePlus1.effectiveProb)} efetiva).`,
        backingFactors: [`AH +1.0 efetivo ${pct(ahHomePlus1.effectiveProb)}`, `Justa @${ahHomePlus1.fairOdds.toFixed(2)}`],
      });
    }
    if (ahAwayMinus1 && ahAwayMinus1.effectiveProb >= 0.48) {
      pushCand({
        id: "pre-ah-away-m1",
        market: "Fora -1.0 (AH)",
        selection: `${match.away} vence por 2+ (1 golo devolve)`,
        category: "Handicap asiático",
        probability: ahAwayMinus1.effectiveProb,
        bookOdds: null,
        marketImpliedProbability: null,
        eqKey: "ah-away-m1",
        conflictKey: "side-outcome",
        specificity: 12,
        evidenceBonus: (adjA - adjH >= 1.0 ? 5 : 0) + (steamSupportSide("away") ? 3 : 0),
        thesis: `Superioridade visitante (${adjA.toFixed(2)} vs ${adjH.toFixed(2)} xG) projeta margem de 2+ golos com reembolso na vitória pela mínima.`,
        backingFactors: [`AH Fora -1.0 efetivo ${pct(ahAwayMinus1.effectiveProb)}`, `Justa @${ahAwayMinus1.fairOdds.toFixed(2)}`],
      });
    }
    if (ahAwayPlus1 && ahAwayPlus1.effectiveProb >= 0.56 && ahAwayPlus1.effectiveProb <= 0.86) {
      pushCand({
        id: "pre-ah-away-p1",
        market: "Fora +1.0 (AH)",
        selection: `${match.away} +1.0 (derrota por 1 devolve)`,
        category: "Handicap asiático",
        probability: ahAwayPlus1.effectiveProb,
        bookOdds: null,
        marketImpliedProbability: null,
        eqKey: "ah-away-p1",
        conflictKey: "side-outcome",
        specificity: 9,
        evidenceBonus: pX + p2 >= 0.65 ? 3 : 0,
        thesis: `Proteção asiática Fora +1.0 oferece margem defensiva sólida (${pct(ahAwayPlus1.effectiveProb)} efetiva).`,
        backingFactors: [`AH Fora +1.0 efetivo ${pct(ahAwayPlus1.effectiveProb)}`, `Justa @${ahAwayPlus1.fairOdds.toFixed(2)}`],
      });
    }

    // 3. Totals (1.5, 2.5, 3.5 + ESPN Over/Under Line +EV when available)
    if (ouEvaluation) {
      const ouLabel = String(ouEvaluation.line).replace(".", ",");
      const invTotal = 1 / ouEvaluation.overOdds + 1 / ouEvaluation.underOdds;
      const fairOver = (1 / ouEvaluation.overOdds) / invTotal;
      const fairUnder = (1 / ouEvaluation.underOdds) / invTotal;
      pushCand({
        id: "pre-espn-over",
        market: `Over ${ouLabel} (ESPN)`,
        selection: `Mais de ${ouLabel} golos @ ${ouEvaluation.overOdds.toFixed(2)}`,
        category: "Total de golos",
        probability: ouEvaluation.overProb,
        bookOdds: ouEvaluation.overOdds,
        marketImpliedProbability: fairOver,
        eqKey: `total-${ouLabel}-over`,
        conflictKey: `total-${ouLabel}`,
        specificity: 13,
        evidenceBonus: (ouEvaluation.overEv >= 0.03 ? 8 : 0) + (wMult < 0.94 ? -6 : 0),
        thesis: `Projeção de ${adjTotal.toFixed(2)} golos vs linha ESPN ${ouLabel} gera ${ouEvaluation.overEv >= 0 ? `EV +${(ouEvaluation.overEv * 100).toFixed(1)}%` : `prob. ${pct(ouEvaluation.overProb)}`}.`,
        backingFactors: [`Total ajustado ${adjTotal.toFixed(2)}g`, `Fair @${(1 / ouEvaluation.overProb).toFixed(2)} vs Book @${ouEvaluation.overOdds.toFixed(2)}`],
        cautionFlags: wMult < 0.94 ? ["Clima adverso reduz ritmo de golos"] : [],
      });
      pushCand({
        id: "pre-espn-under",
        market: `Under ${ouLabel} (ESPN)`,
        selection: `Menos de ${ouLabel} golos @ ${ouEvaluation.underOdds.toFixed(2)}`,
        category: "Total de golos",
        probability: ouEvaluation.underProb,
        bookOdds: ouEvaluation.underOdds,
        marketImpliedProbability: fairUnder,
        eqKey: `total-${ouLabel}-under`,
        conflictKey: `total-${ouLabel}`,
        specificity: 13,
        evidenceBonus: (ouEvaluation.underEv >= 0.03 ? 8 : 0) + (wMult < 0.95 ? 4 : 0),
        thesis: `Produção contida (${adjTotal.toFixed(2)} xG) abaixo da linha ESPN ${ouLabel} oferece ${ouEvaluation.underEv >= 0 ? `EV +${(ouEvaluation.underEv * 100).toFixed(1)}%` : `prob. ${pct(ouEvaluation.underProb)}`}.`,
        backingFactors: [`Total ajustado ${adjTotal.toFixed(2)}g`, `Fair @${(1 / ouEvaluation.underProb).toFixed(2)} vs Book @${ouEvaluation.underOdds.toFixed(2)}`],
      });
    }

    const h2hGoalsBias =
      evoResult.diagnostics.h2h.total >= 3 && evoResult.diagnostics.h2h.avgGoals !== null
        ? evoResult.diagnostics.h2h.avgGoals >= 3.0
          ? 1
          : evoResult.diagnostics.h2h.avgGoals <= 1.9
            ? -1
            : 0
        : 0;

    for (const tCfg of [
      { name: "Over 1,5", sel: "Mais de 1,5 golos", conflict: "total-1.5", spec: 8 },
      { name: "Over 2,5", sel: "Mais de 2,5 golos", conflict: "total-2.5", spec: 11 },
      { name: "Under 2,5", sel: "Menos de 2,5 golos", conflict: "total-2.5", spec: 11 },
      { name: "Under 3,5", sel: "Menos de 3,5 golos", conflict: "total-3.5", spec: 8 },
    ]) {
      const p = adjMap.get(tCfg.name);
      if (p === undefined) continue;
      const isOver = tCfg.name.startsWith("Over");
      pushCand({
        id: `pre-${tCfg.conflict}-${isOver ? "o" : "u"}`,
        market: tCfg.name,
        selection: tCfg.sel,
        category: "Total de golos",
        probability: p,
        bookOdds: null,
        marketImpliedProbability: null,
        eqKey: `total-${tCfg.name}`,
        conflictKey: tCfg.conflict,
        specificity: tCfg.spec,
        evidenceBonus: isOver
          ? (adjTotal >= 2.85 && wMult >= 0.97 ? 4 : wMult < 0.93 ? -5 : 0) + (h2hGoalsBias > 0 ? 2 : 0)
          : (adjTotal <= 2.15 || wMult < 0.94 ? 4 : 0) + (h2hGoalsBias < 0 ? 2 : 0),
        thesis: isOver
          ? `Cadência ofensiva (${adjTotal.toFixed(2)} xG total ajustado) sustenta ${tCfg.name}.`
          : `Estrutura defensiva e teto de golos (${adjTotal.toFixed(2)} xG) apoiam ${tCfg.name}.`,
        backingFactors: [`xG total ajustado ${adjTotal.toFixed(2)}`, `Modelo ${pct(p)}`],
        cautionFlags: isOver && wMult < 0.93 ? ["Chuva/vento pode travar finalizações"] : [],
      });
    }

    // 4. BTTS & Clean Sheet & Team Goals
    const pBttsYes = adjMap.get("BTTS — Sim");
    const pBttsNo = adjMap.get("BTTS — Não");
    if (pBttsYes !== undefined) {
      pushCand({
        id: "pre-btts-yes",
        market: "BTTS — Sim",
        selection: "Ambas as equipas marcam",
        category: "Ambas marcam",
        probability: pBttsYes,
        bookOdds: null,
        marketImpliedProbability: null,
        eqKey: "btts-yes",
        conflictKey: "btts",
        specificity: 11,
        evidenceBonus: (adjH >= 1.15 && adjA >= 1.05 ? 5 : 0) + (h2hGoalsBias > 0 ? 2 : 0),
        thesis: `Ambas com produção relevante (${adjH.toFixed(2)} vs ${adjA.toFixed(2)} xG) favorecem golos nas duas balizas.`,
        backingFactors: [`xG ${adjH.toFixed(2)}–${adjA.toFixed(2)}`, `Prob. BTTS ${pct(pBttsYes)}`],
      });
    }
    if (pBttsNo !== undefined) {
      pushCand({
        id: "pre-btts-no",
        market: "BTTS — Não",
        selection: "Pelo menos uma baliza a zeros",
        category: "Ambas marcam",
        probability: pBttsNo,
        bookOdds: null,
        marketImpliedProbability: null,
        eqKey: "btts-no",
        conflictKey: "btts",
        specificity: 10,
        evidenceBonus: Math.min(adjH, adjA) <= 0.78 ? 5 : -2,
        thesis: `Assimetria ofensiva/defensiva reduz probabilidade de golo simultâneo das duas equipas.`,
        backingFactors: [`Menor xG ${Math.min(adjH, adjA).toFixed(2)}`, `Prob. BTTS Não ${pct(pBttsNo)}`],
      });
    }

    const pHomeOver05 = adjMap.get("Casa over 0,5");
    const pHomeOver15 = adjMap.get("Casa over 1,5");
    const pAwayOver05 = adjMap.get("Fora over 0,5");
    const pAwayOver15 = adjMap.get("Fora over 1,5");
    const pHomeCs = adjMap.get("Casa sem sofrer");
    const pAwayCs = adjMap.get("Fora sem sofrer");

    if (pHomeOver05 !== undefined && adjH >= 1.1) {
      pushCand({
        id: "pre-home-o05",
        market: "Casa over 0,5",
        selection: `${match.home} marca ≥1 golo`,
        category: "Golos por equipa",
        probability: pHomeOver05,
        bookOdds: null,
        marketImpliedProbability: null,
        eqKey: "home-scores",
        conflictKey: "away-cs",
        specificity: 8,
        thesis: `${match.home} gera ${adjH.toFixed(2)} xG esperados, alta probabilidade de faturar em casa.`,
        backingFactors: [`xG casa ${adjH.toFixed(2)}`, `Prob. ${pct(pHomeOver05)}`],
      });
    }
    if (pHomeOver15 !== undefined && adjH >= 1.45) {
      pushCand({
        id: "pre-home-o15",
        market: "Casa over 1,5",
        selection: `${match.home} marca 2+ golos`,
        category: "Golos por equipa",
        probability: pHomeOver15,
        bookOdds: null,
        marketImpliedProbability: null,
        eqKey: "home-2plus",
        conflictKey: "home-goals-cap",
        specificity: 10,
        thesis: `Caudal ofensivo da casa (${adjH.toFixed(2)} xG) projeta 2 ou mais golos.`,
        backingFactors: [`xG casa ${adjH.toFixed(2)}`, `Prob. ${pct(pHomeOver15)}`],
      });
    }
    if (pAwayOver05 !== undefined && adjA >= 1.05) {
      pushCand({
        id: "pre-away-o05",
        market: "Fora over 0,5",
        selection: `${match.away} marca ≥1 golo`,
        category: "Golos por equipa",
        probability: pAwayOver05,
        bookOdds: null,
        marketImpliedProbability: null,
        eqKey: "away-scores",
        conflictKey: "home-cs",
        specificity: 8,
        thesis: `${match.away} com produção (${adjA.toFixed(2)} xG) sólida para marcar fora de casa.`,
        backingFactors: [`xG fora ${adjA.toFixed(2)}`, `Prob. ${pct(pAwayOver05)}`],
      });
    }
    if (pAwayOver15 !== undefined && adjA >= 1.45) {
      pushCand({
        id: "pre-away-o15",
        market: "Fora over 1,5",
        selection: `${match.away} marca 2+ golos`,
        category: "Golos por equipa",
        probability: pAwayOver15,
        bookOdds: null,
        marketImpliedProbability: null,
        eqKey: "away-2plus",
        conflictKey: "away-goals-cap",
        specificity: 10,
        thesis: `Visitante com forte produção (${adjA.toFixed(2)} xG) sustenta 2 ou mais golos.`,
        backingFactors: [`xG fora ${adjA.toFixed(2)}`, `Prob. ${pct(pAwayOver15)}`],
      });
    }
    if (pHomeCs !== undefined && pHomeCs >= 0.44) {
      pushCand({
        id: "pre-home-cs",
        market: "Casa sem sofrer",
        selection: `${match.home} mantém baliza inviolada`,
        category: "Baliza inviolada",
        probability: pHomeCs,
        bookOdds: null,
        marketImpliedProbability: null,
        eqKey: "home-cs",
        conflictKey: "home-cs",
        specificity: 10,
        evidenceBonus: adjA <= 0.72 ? 5 : 0,
        thesis: `Visitante com baixa ameaça (${adjA.toFixed(2)} xG) favorece baliza a zeros de ${match.home}.`,
        backingFactors: [`xG sofrido est. ${adjA.toFixed(2)}`, `Prob. ${pct(pHomeCs)}`],
      });
    }
    if (pAwayCs !== undefined && pAwayCs >= 0.44) {
      pushCand({
        id: "pre-away-cs",
        market: "Fora sem sofrer",
        selection: `${match.away} mantém baliza inviolada`,
        category: "Baliza inviolada",
        probability: pAwayCs,
        bookOdds: null,
        marketImpliedProbability: null,
        eqKey: "away-cs",
        conflictKey: "away-cs",
        specificity: 10,
        evidenceBonus: adjH <= 0.72 ? 5 : 0,
        thesis: `Ataque caseiro travado (${adjH.toFixed(2)} xG) sustenta baliza inviolada de ${match.away}.`,
        backingFactors: [`xG casa est. ${adjH.toFixed(2)}`, `Prob. ${pct(pAwayCs)}`],
      });
    }

    // Props markets: Corners, Shots on Target, Yellow Cards & Goalscorer (strict real ESPN telemetry)
    if (propsForecast) {
      for (const prop of propsForecast.allHighlights) {
        const isScorer = prop.category === "Jogador a marcar";
        if (!isScorer && prop.probability < 0.58) continue;
        if (isScorer && prop.probability < 0.34) continue;
        pushCand({
          id: `pre-prop-${prop.id}`,
          market: prop.market,
          selection: prop.selection,
          category: prop.category,
          probability: prop.probability,
          bookOdds: null,
          marketImpliedProbability: null,
          eqKey: `prop-${prop.category}-${prop.scope}`,
          conflictKey:
            prop.category === "Jogador a marcar"
              ? `prop-scorer-${prop.playerInfo?.side ?? "x"}`
              : `prop-${prop.category}-${prop.scope}`,
          specificity: isScorer ? 9 : 10,
          minProbability: isScorer ? 0.34 : 0.58,
          evidenceBonus: prop.probability >= 0.68 ? 4 : 1,
          thesis: `${prop.selection} · média projetada ${prop.expectedValueMean.toFixed(2)} (${prop.basis}).`,
          backingFactors: [prop.basis, `Justa @${prop.fairOdds.toFixed(2)}`],
        });
      }
    }

    const sorted = candidates
      .slice()
      .sort((a, b) => b.studyScore - a.studyScore || (b.expectedValue ?? -1) - (a.expectedValue ?? -1) || b.probability - a.probability);

    const picked: PreCand[] = [];
    const usedEq = new Set<string>();
    const usedConflict = new Set<string>();
    const usedCats = new Set<PreMatchMarketCategory>();

    for (const c of sorted) {
      if (usedEq.has(c.eqKey) || usedConflict.has(c.conflictKey)) continue;
      if (picked.length > 0 && usedCats.has(c.category)) continue;
      picked.push(c);
      usedEq.add(c.eqKey);
      usedConflict.add(c.conflictKey);
      usedCats.add(c.category);
      if (picked.length >= 4) break;
    }
    if (picked.length < 4) {
      for (const c of sorted) {
        if (picked.some((p) => p.id === c.id)) continue;
        if (usedEq.has(c.eqKey) || usedConflict.has(c.conflictKey)) continue;
        picked.push(c);
        usedEq.add(c.eqKey);
        usedConflict.add(c.conflictKey);
        if (picked.length >= 4) break;
      }
    }

    const topOpportunities: PreMatchMarketOpportunity[] = picked.map(({ eqKey: _e, conflictKey: _c, ...rest }) => {
      const corrected = calibrateMarketProbability("study", rest.market, rest.probability, impliedTotalGoals(match.marketTotal) !== null);
      if (corrected === null) return { ...rest, calibrated: false };
      const expectedValue = rest.bookOdds !== null ? Number((corrected * rest.bookOdds - 1).toFixed(4)) : null;
      return {
        ...rest,
        calibrated: true,
        probability: Number(corrected.toFixed(4)),
        fairOdds: Number((1 / corrected).toFixed(2)),
        edge: rest.marketImpliedProbability !== null ? Number((corrected - rest.marketImpliedProbability).toFixed(4)) : null,
        expectedValue,
        kellyPct: expectedValue !== null && expectedValue >= 0.02 ? rest.kellyPct : 0,
      };
    });
    const bestPick = topOpportunities[0] ?? null;

    const tacticalProfile =
      adjTotal >= 2.95
        ? `Perfil aberto e ofensivo (${adjTotal.toFixed(2)} xG)`
        : adjTotal <= 2.1
          ? `Perfil fechado e tático (${adjTotal.toFixed(2)} xG)`
          : Math.abs(adjH - adjA) >= 0.65
            ? `Desequilíbrio claro a favor de ${adjH > adjA ? match.home : match.away}`
            : `Equilíbrio competitivo (${adjH.toFixed(2)} vs ${adjA.toFixed(2)} xG)`;

    const keyDrivers: string[] = [
      `xG ajustado ${adjH.toFixed(2)} – ${adjA.toFixed(2)} (total ${adjTotal.toFixed(2)})`,
      ...(ouEvaluation ? [`Linha ESPN ${ouEvaluation.line}: O ${ouEvaluation.overOdds.toFixed(2)} / U ${ouEvaluation.underOdds.toFixed(2)}`] : []),
      ...(evoResult.diagnostics.lineupRecalc.status === "executed" ? ["Onzes iniciais integrados"] : []),
      ...(evoResult.diagnostics.elo?.eligible ? [`Elo ${evoResult.diagnostics.elo.homeElo} vs ${evoResult.diagnostics.elo.awayElo}`] : []),
      ...(restHomeUnder72 && !restAwayUnder72 ? [`Fadiga <72h em ${match.home}`] : restAwayUnder72 && !restHomeUnder72 ? [`Fadiga <72h em ${match.away}`] : []),
      ...(evoResult.diagnostics.weather.totalGoalsMultiplier < 1 ? ["Clima adverso ajustado"] : []),
    ].slice(0, 5);

    const status: PreMatchMultiMarketStudy["status"] =
      marketGapWarning || reliabilityTotal < 52 || activeRisks.length >= 3
        ? "cautela"
        : "ativo";

    return {
      status,
      blockedReason: null,
      adjustedXg: {
        home: Number(adjH.toFixed(2)),
        away: Number(adjA.toFixed(2)),
        total: Number(adjTotal.toFixed(2)),
      },
      tacticalProfile,
      bestPick,
      topOpportunities,
      studySummary: bestPick
        ? `${tacticalProfile}. Principal oportunidade: ${bestPick.market} (${pct(bestPick.probability)}${bestPick.expectedValue !== null ? `, EV ${bestPick.expectedValue >= 0 ? "+" : ""}${(bestPick.expectedValue * 100).toFixed(1)}%` : ""}).`
        : `${tacticalProfile}. Sem mercado pré-jogo com margem suficiente acima dos filtros.`,
      keyDrivers,
      ouEvaluation,
    };
  };

  const preMatchStudy = evaluatePreMatchStudy();

  return {
    matchId: match.id,
    match: `${match.home} vs ${match.away}`,
    league: match.league,
    kickoff: match.kickoff,
    modelSource: hasHistoricalStrength ? "historical-strength" : "recent-form",
    historicalMatches: hasHistoricalStrength ? match.historicalMatches : 0,
    forecastAvailable,
    probabilities: operationalProbabilities,
    rawModelProbabilities,
    topPick: operationalTop ? { label: operationalTop.label, probability: operationalTop.probability } : null,
    confidence: confidenceEvidence ? "moderada" : "baixa",
    reliabilityScore: reliabilityTotal,
    reliabilityBreakdown,
    entropyRatio,
    overround,
    kellyFraction: opBestKelly,
    formAnalysis: {
      home: formHomeStats,
      away: formAwayStats,
    },
    goalProfile,
    dataQuality,
    blockingFlags,
    agentConsensus,
    recommendation,
    findings,
    marketSpecialists,
    coordinator,
    valueBets: opValueBets,
    marketAudit,
    market: {
      fairHome: operationalFair?.home ?? null,
      fairDraw: operationalFair?.draw ?? null,
      fairAway: operationalFair?.away ?? null,
      bestEdge: opBest?.edge ?? null,
      bestSelection: opBest?.label ?? null,
      expectedReturn: opBest?.ev ?? null,
    },
    decision: opValue && !marketGapWarning && !opTargetMarketDegraded
      ? "valor potencial"
      : operationalFair && forecastAvailable
        ? "observar"
        : "sem aposta",
    activeModules:
      findings.filter((x) => x.status === "executed").length +
      marketSpecialists.filter((x) => x.status === "executed").length +
      allVotes.filter((x) => x.status === "executed").length,
    enriched: Boolean(context),
    decorrelatedConsensus,
    evolutionDiagnostics: evoResult.diagnostics,
    trustDiagnostics,
    preMatchStudy,
    propsForecast,
    precisionMeta,
  };
}

type CachedPreReport = {
  ts: number;
  ctx: MatchAgentContext | null;
  liveDet: MatchDetail | null;
  calSig: string;
  learnSig: string;
  histSig: string;
  famSig: string;
  report: MatchAgentReport;
};

const preMatchReportCache = new WeakMap<MatchView, CachedPreReport>();

function fingerprintHistoricalResults(results: HistoricalMatchResult[] | undefined): string {
  if (!results?.length) return "0";
  let hash = 2166136261;
  for (const result of results) {
    const values = [
      result.leagueId,
      result.kickoff,
      result.home,
      result.away,
      result.homeGoals,
      result.awayGoals,
      result.homeCorners,
      result.awayCorners,
      result.homeYellowCards,
      result.awayYellowCards,
      result.homeRedCards,
      result.awayRedCards,
      result.homeShotsOnTarget,
      result.awayShotsOnTarget,
      result.homeTotalShots,
      result.awayTotalShots,
    ];
    for (const value of values) {
      const text = value === undefined ? "" : String(value);
      for (let i = 0; i < text.length; i++) {
        hash = Math.imul(hash ^ text.charCodeAt(i), 16777619) >>> 0;
      }
      hash = Math.imul(hash ^ 0, 16777619) >>> 0;
    }
  }
  return `${results.length}:${hash.toString(36)}`;
}

export function runAgentsForBoard(
  matches: MatchView[],
  contexts?: Record<string, MatchAgentContext | null>,
  calibration?: CalibrationSnapshot | null,
  options?: {
    historicalResults?: HistoricalMatchResult[];
    liveDetails?: Record<string, MatchDetail>;
    familyWeights?: Record<string, number>;
    learningState?: AgentLearningState | null;
  }
): MatchAgentReport[] {
  let hist = options?.historicalResults;
  if (!hist && typeof window !== "undefined") {
    try {
      hist = loadHistoricalResults(window.localStorage);
    } catch {
      hist = [];
    }
  }
  let learningState = options?.learningState ?? null;
  if (!learningState && typeof window !== "undefined") {
    try {
      learningState = loadAgentLearningState(window.localStorage);
    } catch {
      learningState = null;
    }
  }
  const indexedHistory = hist && hist.length > 0 ? indexHistoricalRecordsByLeague(hist) : undefined;
  let familyWeights = options?.familyWeights ?? (
    learningState && Object.keys(learningState.familyWeightsPre).length > 0
      ? learningState.familyWeightsPre
      : undefined
  );
  if (!familyWeights && typeof window !== "undefined") {
    try {
      const famMap = buildFamilyReliabilityMap(window.localStorage);
      familyWeights = Object.fromEntries(
        Object.entries(famMap).map(([k, v]) => [k, Number((0.6 + v * 0.8).toFixed(3))])
      );
    } catch {
      familyWeights = undefined;
    }
  }

  const calSig = calibration
    ? `${calibration.observations}|${calibration.brier ?? ""}|${calibration.logLoss ?? ""}|${calibration.degradedMarkets?.join(",") ?? ""}`
    : "";
  const learnSig = `${learnedVersion()}|${learningState
    ? `${learningState.updatedAt}|${learningState.settledCount}|${learningState.temperature}`
    : ""}`;
  const histSig = fingerprintHistoricalResults(hist);
  const famSig = familyWeights
    ? Object.entries(familyWeights).map(([k, v]) => `${k}:${v}`).join(",")
    : "";
  const nowMs = Date.now();

  return matches
    .filter((m) => m.phase === "pre")
    .map((m) => {
      const ctx = contexts?.[m.id] ?? null;
      const liveDet = options?.liveDetails?.[m.id] ?? null;
      const cached = preMatchReportCache.get(m);
      if (
        cached &&
        nowMs >= cached.ts &&
        nowMs - cached.ts < 25_000 &&
        cached.ctx === ctx &&
        cached.liveDet === liveDet &&
        cached.calSig === calSig &&
        cached.learnSig === learnSig &&
        cached.histSig === histSig &&
        cached.famSig === famSig
      ) {
        return cached.report;
      }
      const report = runMatchAgents(m, ctx, calibration, {
        historicalResults: hist,
        indexedHistory,
        liveDetail: liveDet,
        familyWeights,
        learningState,
      });
      preMatchReportCache.set(m, {
        ts: nowMs,
        ctx,
        liveDet,
        calSig,
        learnSig,
        histSig,
        famSig,
        report,
      });
      return report;
    });
}

export type PhaseOperationalStatus = {
  phaseId: AgentPhase;
  phaseName: string;
  supervisor: string;
  totalAgents: number;
  activeAgents: number;
  matchingFixtures: number;
  status: "ativo" | "em espera" | "sem jogos";
  summary: string;
};

export type LiveReliabilityBreakdown = {
  telemetryScore: number;
  priorScore: number;
  maturityScore: number;
  syncScore: number;
  integrityScore: number;
  total: number;
  grade: "Baixa" | "Moderada" | "Elevada";
};

export type LiveSupervisorDecision = {
  decision: "abster" | "observar" | "acompanhar";
  headline: string;
  reason: string;
  blockers: string[];
  cautions: string[];
  recommendedAction: string;
};

export type LiveMarketCategory =
  | "Resultado"
  | "Dupla hipótese"
  | "Total de golos"
  | "Golos restantes"
  | "Ambas marcam"
  | "Golos por equipa"
  | "Baliza inviolada"
  | "Handicap europeu"
  | "Restante do jogo"
  | "Próximo golo"
  | "Cantos"
  | "Remates enquadrados"
  | "Cartões"
  | "Jogador a marcar";

export type LiveMarketOpportunity = {
  id: string;
  market: string;
  selection: string;
  category: LiveMarketCategory;
  probability: number;
  fairOdds: number | null;
  baselineProbability: number;
  liveShiftPp: number;
  studyScore: number;
  confidenceLabel: "Forte" | "Consistente" | "Moderado";
  thesis: string;
  backingFactors: string[];
  supportingAgentsCount?: number;
  supportingAgentHitRate?: number | null;
};

export type LiveMatchStudy = {
  status: "ativo" | "cautela" | "bloqueado";
  blockedReason: string | null;
  tacticalState: string;
  paceLabel: "Frenético" | "Aberto" | "Equilibrado" | "Fechado";
  paceRatio: number;
  bestPick: LiveMarketOpportunity | null;
  topOpportunities: LiveMarketOpportunity[];
  studySummary: string;
  keyDrivers: string[];
};

export type LiveMatchAgentReport = {
  matchId: string;
  match: string;
  league: string;
  detail: string;
  minute: number | null;
  phaseId: AgentPhase;
  forecast: LiveForecast | null;
  modelSource: MatchView["modelSource"];
  historicalMatches: number;
  votes: AgentConsensusVote[];
  executedAgents: number;
  totalAgents: number;
  consensus: ReturnType<typeof decorrelateAgentVotes>;
  reliabilityBreakdown: LiveReliabilityBreakdown;
  reliabilityScore: number;
  supervisor: LiveSupervisorDecision;
  liveStudy: LiveMatchStudy | null;
  propsForecast?: MatchPropsForecast | null;
  fairLiveMarkets: Array<{
    name: string;
    probability: number;
    fairOdds: number | null;
    tag: string;
  }>;
};

export type LiveAgentOptions = {
  previousTelemetry?: LiveTelemetrySnapshot | null;
  degradedLiveCategories?: string[];
  learningState?: AgentLearningState | null;
};

export function runLiveMatchAgents(
  match: MatchView,
  detail?: MatchDetail | null,
  _context?: MatchAgentContext | null,
  familyWeights?: Record<string, number>,
  options?: LiveAgentOptions
): LiveMatchAgentReport {
  let resolvedLearning: AgentLearningState | null = options?.learningState ?? null;
  if (!resolvedLearning && typeof window !== "undefined") {
    try {
      resolvedLearning = loadAgentLearningState(window.localStorage);
    } catch {
      resolvedLearning = null;
    }
  }
  const phaseId = detectLiveAgentPhase(match.detail);
  const fc = calculateLiveForecast(
    match,
    detail?.statistics,
    detail?.timeline,
    detail?.lineups,
    options?.previousTelemetry
  );
  const tel = fc?.telemetrySummary;
  const minute = fc?.minute ?? null;
  const degradedLiveCategories = options?.degradedLiveCategories ?? [];

  const hasForm =
    analyzeForm(match.formHome).games >= 3 && analyzeForm(match.formAway).games >= 3;
  const hasHist = match.modelSource === "historical-strength" && match.historicalMatches >= 8;

  const pick1X2 = (h: number, d: number, a: number): "1" | "X" | "2" =>
    h >= d && h >= a ? "1" : d >= a ? "X" : "2";
  const scoreDiff = fc ? fc.score.home - fc.score.away : 0;
  const canVoteLiveWin = (side: "1" | "2"): boolean => {
    if (!fc || fc.varFreezeAlert || fc.scoreReconciled === false) return false;
    if (side === "1") {
      if (scoreDiff <= -2) return false;
      if (fc.minute >= 60 && scoreDiff < 0 && fc.probabilities.home < 0.18) return false;
      return fc.probabilities.home >= 0.14;
    }
    if (scoreDiff >= 2) return false;
    if (fc.minute >= 60 && scoreDiff > 0 && fc.probabilities.away < 0.18) return false;
    return fc.probabilities.away >= 0.14;
  };
  const gateLiveVote = (v: "1" | "X" | "2" | "neutro"): "1" | "X" | "2" | "neutro" => {
    if (!fc || fc.varFreezeAlert || fc.scoreReconciled === false) return "neutro";
    if (v === "1" || v === "2") return canVoteLiveWin(v) ? v : "neutro";
    if (v === "X" && Math.abs(scoreDiff) >= 2 && fc.probabilities.draw < 0.18) return "neutro";
    return v;
  };

  let liveHistForProps: HistoricalMatchResult[] = [];
  if (typeof window !== "undefined") {
    try {
      liveHistForProps = loadHistoricalResults(window.localStorage);
    } catch {
      liveHistForProps = [];
    }
  }
  const livePropsForecast: MatchPropsForecast | null = buildMatchPropsForecast({
    match,
    historicalResults: liveHistForProps,
    adjustedXg: fc ? fc.remainingXg : null,
    lineups: detail?.lineups ?? _context?.lineups ?? null,
    liveDetail: detail ?? null,
    scorerLeaders: _context?.scorerLeaders ?? null,
    standings: _context?.standings
      ? { homeRank: _context.standings.homeRank, awayRank: _context.standings.awayRank }
      : null,
  });

  const everyVote: AgentConsensusVote[] = [
    (() => {
      if (!hasHist && !hasForm && match.priorSource !== "odds") {
        return {
          id: "live-prior",
          agent: "Prior Pré-Jogo (Dixon–Coles)",
          family: "Modelo de golos",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Sem histórico nem forma mínima para sustentar o prior pré-jogo.",
        };
      }
      const prior = match.priorSource === "odds" ? match.model : match.modelRaw;
      const pCode = pick1X2(prior.home, prior.draw, prior.away);
      const xgDiff = match.homeXg - match.awayXg;
      const st = _context?.standings;
      const priorRaw: "1" | "X" | "2" | "neutro" =
        Math.abs(xgDiff) < 0.2 ? (prior.draw >= 0.27 ? "X" : "neutro") : pCode;
      const stalePre =
        Boolean(fc && fc.minute >= 60 && ((scoreDiff >= 2 && priorRaw !== "1") || (scoreDiff <= -2 && priorRaw !== "2")));
      const priorVote = stalePre ? ("neutro" as const) : fc ? gateLiveVote(priorRaw) : priorRaw;
      const rankAdvantageHome =
        st?.homeRank != null && st?.awayRank != null ? st.awayRank - st.homeRank : 0;
      const alignedWithTable =
        (priorVote === "1" && rankAdvantageHome >= 4) ||
        (priorVote === "2" && rankAdvantageHome <= -4);
      const tableStr =
        st?.homeRank != null && st?.awayRank != null ? ` · Tabela #${st.homeRank} vs #${st.awayRank}` : "";
      return {
        id: "live-prior",
        agent: "Prior Pré-Jogo (Dixon–Coles)",
        family: "Modelo de golos",
        status: "executed" as const,
        vote: priorVote,
        confidence: priorVote === "neutro" ? 0.45 : Math.min(0.84, (hasHist ? 0.72 : 0.52) + (alignedWithTable ? 0.04 : 0)),
        reason: match.priorSource === "odds"
          ? `Odds antes do jogo: golos esperados ${match.homeXg.toFixed(2)}–${match.awayXg.toFixed(2)}${tableStr}.`
          : hasHist
          ? `Base histórica (${match.historicalMatches}j): xG ${match.homeXg.toFixed(2)}–${match.awayXg.toFixed(2)}${tableStr}.`
          : `Base de forma recente: xG ${match.homeXg.toFixed(2)}–${match.awayXg.toFixed(2)}${tableStr}.`,
      };
    })(),
    (() => {
      if (!fc || !tel || (!tel.hasLiveXg && !tel.hasShotsOnTarget && !tel.hasTotalShots)) {
        return {
          id: "live-xg-pace",
          agent: "Ritmo Ofensivo Live (xG / Remates)",
          family: "Ritmo live",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "A aguardar xG ao vivo ou remates publicados pela ESPN.",
        };
      }
      const pair = tel.liveXg ?? tel.shotsOnTarget ?? tel.totalShots!;
      const scale = tel.liveXg ? 1 : tel.shotsOnTarget ? 0.3 : 0.1;
      const diff = (pair.home - pair.away) * scale;
      const vote = gateLiveVote(
        diff >= 0.35
          ? "1"
          : diff <= -0.35
            ? "2"
            : scoreDiff === 0 && fc.probabilities.draw >= 0.27 && Math.abs(diff) <= 0.14
              ? "X"
              : "neutro"
      );
      const label = tel.liveXg
        ? `xG ${pair.home.toFixed(2)}–${pair.away.toFixed(2)}`
        : tel.shotsOnTarget
          ? `Rem. enquadrados ${pair.home}–${pair.away}`
          : `Remates ${pair.home}–${pair.away}`;
      return {
        id: "live-xg-pace",
        agent: "Ritmo Ofensivo Live (xG / Remates)",
        family: "Ritmo live",
        status: "executed" as const,
        vote,
        confidence: vote === "neutro" ? 0.48 : Math.min(0.9, (tel.liveXg ? 0.62 : 0.54) + Math.min(0.26, Math.abs(diff) * 0.22)),
        reason: `${label} ao min. ${fc.minute}'.`,
      };
    })(),
    (() => {
      const pressure = detail?.pressure ?? null;
      if (fc && pressure?.recentTilt != null && pressure.lastMinute >= 10) {
        const recent = pressure.recentTilt;
        const xgGap = pressure.recentXg.home - pressure.recentXg.away;
        const vote = gateLiveVote(recent >= 0.62 && xgGap > -0.1 ? "1" : recent <= 0.38 && xgGap < 0.1 ? "2" : "neutro");
        return {
          id: "live-pressure",
          agent: "Pressão Territorial & Cantos",
          family: "Ritmo live",
          status: "executed" as const,
          vote,
          confidence: vote === "neutro" ? 0.5 : Math.min(0.84, 0.5 + Math.abs(recent - 0.5) * 0.7),
          reason: `${describePressure(pressure, match.home, match.away)}. Golos esperados nesse período: ${pressure.recentXg.home.toFixed(2)}–${pressure.recentXg.away.toFixed(2)}. Bolas recuperadas no campo adversário: ${pressure.home.highRegains}–${pressure.away.highRegains}.`,
        };
      }
      if (!fc || !tel || (!tel.hasCorners && !tel.hasPossession)) {
        return {
          id: "live-pressure",
          agent: "Pressão Territorial & Cantos",
          family: "Ritmo live",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Cantos e posse ainda indisponíveis.",
        };
      }
      const cornerGap = tel.corners ? tel.corners.home - tel.corners.away : 0;
      const possGap = tel.possession ? (tel.possession.home - tel.possession.away) / 10 : 0;
      const recentMomShift =
        fc.recentMomentum?.dominantSide === "home"
          ? 0.9
          : fc.recentMomentum?.dominantSide === "away"
            ? -0.9
            : 0;
      const pressureScore = cornerGap * 0.65 + possGap * 0.5 + recentMomShift;
      const vote = gateLiveVote(
        pressureScore >= 2.2 ? "1" : pressureScore <= -2.2 ? "2" : "neutro"
      );
      return {
        id: "live-pressure",
        agent: "Pressão Territorial & Cantos",
        family: "Ritmo live",
        status: "executed" as const,
        vote,
        confidence: vote === "neutro" ? 0.5 : Math.min(0.84, 0.55 + Math.abs(pressureScore) * 0.05),
        reason: [
          tel.corners ? `Cantos ${tel.corners.home}–${tel.corners.away}` : "",
          tel.possession ? `Posse ${tel.possession.home}%–${tel.possession.away}%` : "",
          fc.recentMomentum ? fc.recentMomentum.summary : fc.momentumNote ?? "",
        ]
          .filter(Boolean)
          .join(" · "),
      };
    })(),
    (() => {
      if (!fc) {
        return {
          id: "live-gamestate",
          agent: "Estado do Marcador & Prob. 1X2",
          family: "Risco e decisão",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Marcador ou relógio oficial indisponível.",
        };
      }
      const pCode = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
      const pTop = Math.max(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
      return {
        id: "live-gamestate",
        agent: "Estado do Marcador & Prob. 1X2",
        family: "Risco e decisão",
        status: "executed" as const,
        vote: pCode,
        confidence: pTop,
        reason: `${fc.score.home}–${fc.score.away} (${fc.minute}') · Poisson condicionado aponta ${pCode} (${pct(pTop)}).`,
      };
    })(),
    (() => {
      if (!fc) {
        return {
          id: "live-discipline",
          agent: "Disciplina & Risco 2.º Amarelo",
          family: "Jogadores e disponibilidade",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "A aguardar estado disciplinar.",
        };
      }
      const redFactorHome = fc.liveFactors?.some((f) => f.includes("Expulsão casa"));
      const redFactorAway = fc.liveFactors?.some((f) => f.includes("Expulsão fora"));
      const riskH = fc.secondYellowRisk?.home ?? 0;
      const riskA = fc.secondYellowRisk?.away ?? 0;
      if (redFactorHome) {
        return {
          id: "live-discipline",
          agent: "Disciplina & Risco 2.º Amarelo",
          family: "Jogadores e disponibilidade",
          status: "executed" as const,
          vote: gateLiveVote("2"),
          confidence: 0.76,
          reason: "Superioridade numérica do visitante por expulsão da casa.",
        };
      }
      if (redFactorAway) {
        return {
          id: "live-discipline",
          agent: "Disciplina & Risco 2.º Amarelo",
          family: "Jogadores e disponibilidade",
          status: "executed" as const,
          vote: gateLiveVote("1"),
          confidence: 0.76,
          reason: "Superioridade numérica da casa por expulsão do visitante.",
        };
      }
      if (riskH >= 3 && riskA < 2) {
        return {
          id: "live-discipline",
          agent: "Disciplina & Risco 2.º Amarelo",
          family: "Jogadores e disponibilidade",
          status: "executed" as const,
          vote: gateLiveVote("2"),
          confidence: 0.6,
          reason: `${riskH} titulares da casa amarelados em campo (risco 2.º amarelo).`,
        };
      }
      if (riskA >= 3 && riskH < 2) {
        return {
          id: "live-discipline",
          agent: "Disciplina & Risco 2.º Amarelo",
          family: "Jogadores e disponibilidade",
          status: "executed" as const,
          vote: gateLiveVote("1"),
          confidence: 0.6,
          reason: `${riskA} titulares do visitante amarelados em campo (risco 2.º amarelo).`,
        };
      }
      const hasDisciplineEvidence = Boolean(tel?.hasLineups || tel?.hasTimeline);
      return {
        id: "live-discipline",
        agent: "Disciplina & Risco 2.º Amarelo",
        family: "Jogadores e disponibilidade",
        status: hasDisciplineEvidence ? ("executed" as const) : ("waiting" as const),
        vote: "neutro" as const,
        confidence: hasDisciplineEvidence ? 0.5 : 0,
        reason:
          hasDisciplineEvidence
            ? `Sem expulsões; amarelados ativos ${riskH} casa / ${riskA} fora.`
            : "Sem eventos disciplinares carregados.",
      };
    })(),
    (() => {
      if (!fc || !tel || (!tel.hasLineups && !tel.hasTimeline)) {
        return {
          id: "live-tactics-subs",
          agent: "Substituições Táticas & Banco",
          family: "Tática e alinhamentos",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Onzes ou substituições ainda indisponíveis.",
        };
      }
      const subPushHome = fc.liveFactors?.some((f) => f.includes("Subs ofensivas casa"));
      const subPushAway = fc.liveFactors?.some((f) => f.includes("Subs ofensivas fora"));
      const vote = gateLiveVote(subPushHome ? "1" : subPushAway ? "2" : "neutro");
      return {
        id: "live-tactics-subs",
        agent: "Substituições Táticas & Banco",
        family: "Tática e alinhamentos",
        status: "executed" as const,
        vote,
        confidence: vote === "neutro" ? 0.5 : 0.62,
        reason:
          fc.liveFactors?.filter((f) => f.includes("Subs") || f.includes("fecha")).join(" · ") ||
          `Banco e substituições monitorizadas ao min. ${fc.minute}'.`,
      };
    })(),
    (() => {
      if (!fc || !fc.nextGoal) {
        return {
          id: "live-next-goal",
          agent: "Modelo de Próximo Golo (Hazard)",
          family: "Modelo de golos",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "A aguardar intensidade restante.",
        };
      }
      const ng = fc.nextGoal;
      const leaderCode = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
      const nextVote = gateLiveVote(
        ng.drawNone >= 0.52
          ? leaderCode
          : ng.home >= ng.away + 0.08
            ? "1"
            : ng.away >= ng.home + 0.08
              ? "2"
              : "neutro"
      );
      return {
        id: "live-next-goal",
        agent: "Modelo de Próximo Golo (Hazard)",
        family: "Modelo de golos",
        status: "executed" as const,
        vote: nextVote,
        confidence: nextVote === "neutro" ? 0.5 : Math.max(0.55, Math.min(0.88, Math.max(ng.home, ng.away, ng.drawNone))),
        reason: `Próx. golo: Casa ${pct(ng.home)} · Sem golo ${pct(ng.drawNone)} · Fora ${pct(ng.away)}.`,
      };
    })(),
    (() => {
      if (!fc) {
        return {
          id: "live-integrity-var",
          agent: "Auditoria VAR & Telemetria Live",
          family: "Aprendizagem e validação",
          status: "executed" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Bloqueado: relógio não numérico ou marcador em falta.",
        };
      }
      if (fc.varFreezeAlert || fc.scoreReconciled === false || fc.minute >= 90) {
        return {
          id: "live-integrity-var",
          agent: "Auditoria VAR & Telemetria Live",
          family: "Aprendizagem e validação",
          status: "executed" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: fc.varFreezeAlert
            ? "Veto preventivo: revisão VAR recente ativa."
            : fc.scoreReconciled === false
              ? "Veto preventivo: marcador em dessincronização com a timeline."
              : "Tempo regulamentar atingido (90'+).",
        };
      }
      const pCode = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
      const trust = fc.liveTrustScore ?? 50;
      return {
        id: "live-integrity-var",
        agent: "Auditoria VAR & Telemetria Live",
        family: "Aprendizagem e validação",
        status: "executed" as const,
        vote: trust >= 48 ? pCode : "neutro",
        confidence: trust / 100,
        reason: `Telemetria ${trust}/100 (${fc.liveTrustGrade ?? "Moderada"}) · ${fc.volatilityLevel ?? "Controlada"}.`,
      };
    })(),
    (() => {
      if (!fc || !tel || (!tel.hasLiveXg && !tel.hasShotsOnTarget && !tel.hasTotalShots)) {
        return {
          id: "live-shots-efficiency",
          agent: "Eficiência de Remates & Perigo Real",
          family: "Ritmo live",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "A aguardar remates ou xG ao vivo para avaliar eficiência.",
        };
      }
      const hShots = Math.max(1, tel.totalShots?.home ?? tel.shotsOnTarget?.home ?? 1);
      const aShots = Math.max(1, tel.totalShots?.away ?? tel.shotsOnTarget?.away ?? 1);
      const hQual = tel.liveXg ? tel.liveXg.home / hShots : (tel.shotsOnTarget?.home ?? 0) / hShots;
      const aQual = tel.liveXg ? tel.liveXg.away / aShots : (tel.shotsOnTarget?.away ?? 0) / aShots;
      const effDiff = (tel.shotsOnTarget ? (tel.shotsOnTarget.home - tel.shotsOnTarget.away) * 0.14 : 0) + (hQual - aQual);
      const vote = gateLiveVote(effDiff >= 0.25 ? "1" : effDiff <= -0.25 ? "2" : "neutro");
      return {
        id: "live-shots-efficiency",
        agent: "Eficiência de Remates & Perigo Real",
        family: "Ritmo live",
        status: "executed" as const,
        vote,
        confidence: vote === "neutro" ? 0.5 : Number(Math.min(0.84, 0.54 + Math.abs(effDiff) * 0.22).toFixed(3)),
        reason: tel.liveXg
          ? `Perigo/remate: Casa ${(tel.liveXg.home / hShots).toFixed(2)} xG/rem vs Fora ${(tel.liveXg.away / aShots).toFixed(2)}.`
          : `Enquadramento ${tel.shotsOnTarget?.home ?? 0}/${hShots} vs ${tel.shotsOnTarget?.away ?? 0}/${aShots}.`,
      };
    })(),
    (() => {
      if (!fc) {
        return {
          id: "live-goals-window",
          agent: "Especialista de Totais & Janela de Golos",
          family: "Modelo de golos",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "A aguardar projeção restante ao vivo.",
        };
      }
      const remTotal = fc.remainingXg.home + fc.remainingXg.away;
      const goalGap = fc.remainingXg.home - fc.remainingXg.away;
      const over05Rem = fc.remainingMarkets?.over05Remaining ?? 0.5;
      const vote = gateLiveVote(
        over05Rem <= 0.42 && fc.score.home === fc.score.away
          ? "X"
          : goalGap >= 0.35 && remTotal >= 1.05
            ? "1"
            : goalGap <= -0.35 && remTotal >= 1.05
              ? "2"
              : "neutro"
      );
      return {
        id: "live-goals-window",
        agent: "Especialista de Totais & Janela de Golos",
        family: "Modelo de golos",
        status: "executed" as const,
        vote,
        confidence: Number(Math.max(over05Rem, 1 - over05Rem, 0.52).toFixed(3)),
        reason: `Janela restante: ${remTotal.toFixed(2)} xG · +0,5 golos rest. ${pct(over05Rem)}${fc.addedMinutesEstimate ? ` (+${fc.addedMinutesEstimate}' est.)` : ""}.`,
      };
    })(),
    (() => {
      if (!fc || !tel || (!tel.hasCorners && !tel.hasFouls)) {
        return {
          id: "live-setpiece-corners",
          agent: "Bolas Paradas & Pressão de Cantos",
          family: "Tática e alinhamentos",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "Cantos e faltas ainda indisponíveis.",
        };
      }
      const cH = tel.corners?.home ?? 0;
      const cA = tel.corners?.away ?? 0;
      const cDiff = cH - cA;
      const vote = gateLiveVote(cDiff >= 3 ? "1" : cDiff <= -3 ? "2" : "neutro");
      return {
        id: "live-setpiece-corners",
        agent: "Bolas Paradas & Pressão de Cantos",
        family: "Tática e alinhamentos",
        status: "executed" as const,
        vote,
        confidence: vote === "neutro" ? 0.5 : Number(Math.min(0.82, 0.54 + Math.abs(cDiff) * 0.04).toFixed(3)),
        reason: `Cantos ${cH}–${cA}${tel.fouls ? ` · faltas ${tel.fouls.home}–${tel.fouls.away}` : ""}.`,
      };
    })(),
    (() => {
      if (!fc) {
        return {
          id: "live-btts-cleansheet",
          agent: "Especialista Live BTTS & Baliza a Zeros",
          family: "Modelo de golos",
          status: "waiting" as const,
          vote: "neutro" as const,
          confidence: 0,
          reason: "A aguardar matriz ao vivo para BTTS e baliza a zeros.",
        };
      }
      const hCs = fc.markets.find((m) => m.name === "Casa sem sofrer")?.probability ?? 0;
      const aCs = fc.markets.find((m) => m.name === "Fora sem sofrer")?.probability ?? 0;
      const bttsP = fc.markets.find((m) => m.name === "BTTS — Sim")?.probability ?? 0;
      const vote: "1" | "X" | "2" | "neutro" =
        fc.score.home >= fc.score.away && hCs >= 0.6 && fc.remainingXg.away <= 0.42
          ? "1"
          : fc.score.away >= fc.score.home && aCs >= 0.6 && fc.remainingXg.home <= 0.42
            ? "2"
            : "neutro";
      return {
        id: "live-btts-cleansheet",
        agent: "Especialista Live BTTS & Baliza a Zeros",
        family: "Modelo de golos",
        status: "executed" as const,
        vote,
        confidence: Number(Math.max(bttsP, hCs, aCs, 0.52).toFixed(3)),
        reason: `BTTS live ${pct(bttsP)} · Baliza zeros Casa ${pct(hCs)} / Fora ${pct(aCs)}.`,
      };
    })(),
    ...buildAutonomousLiveAgents({
      match,
      fc,
      detail,
      context: _context,
      hasHist,
      hasForm,
      learningState: resolvedLearning,
      livePropsForecast,
    }),
  ];
  const votes = everyVote.filter((v) => !isRetiredAgent(v.id));

  const liveFamilyWeights =
    familyWeights ??
    (resolvedLearning && Object.keys(resolvedLearning.familyWeightsLive).length > 0
      ? resolvedLearning.familyWeightsLive
      : undefined);
  const liveAgentWeights = resolvedLearning?.agentWeightsLive;
  const consensus = decorrelateAgentVotes(votes, liveFamilyWeights, liveAgentWeights);
  const executedAgents = votes.filter((v) => v.status === "executed").length;
  // Os votos explicam o jogo; a probabilidade é a do modelo medido (docs/AGENT_ARCHITECTURE.md).
  const effectiveFc = fc;

  const telemetryScore = !fc || !tel
    ? 0
    : tel.hasLiveXg
      ? 30
      : tel.hasShotsOnTarget
        ? 22
        : tel.hasTotalShots || tel.hasCorners || tel.hasPossession
          ? 14
          : 6;
  const priorScore = hasHist ? (match.historicalMatches >= 30 ? 20 : 14) : hasForm ? 7 : 0;
  const maturityScore =
    minute === null
      ? 0
      : minute >= 90
        ? 10
        : fc?.isHalfTime || (minute >= 25 && minute <= 85)
          ? 20
          : minute >= 15
            ? 14
            : 7;
  const syncScore = (tel?.hasLineups ? 8 : 0) + (tel?.hasTimeline ? 7 : 0);
  const integrityScore = !fc
    ? 0
    : (fc.scoreReconciled !== false ? 8 : 0) + (!fc.varFreezeAlert ? 7 : 0);
  const reliabilityTotal = Math.max(
    0,
    Math.min(100, telemetryScore + priorScore + maturityScore + syncScore + integrityScore)
  );
  const reliabilityBreakdown: LiveReliabilityBreakdown = {
    telemetryScore,
    priorScore,
    maturityScore,
    syncScore,
    integrityScore,
    total: reliabilityTotal,
    grade:
      reliabilityTotal >= 72 ? "Elevada" : reliabilityTotal >= 48 ? "Moderada" : "Baixa",
  };

  const blockers: string[] = [];
  const cautions: string[] = [];
  if (!fc) blockers.push("Relógio oficial ou marcador inválido para projeção Poisson.");
  if (fc?.varFreezeAlert) blockers.push("Congelamento VAR ativo nos últimos minutos.");
  if (fc?.scoreReconciled === false) blockers.push("Marcador e timeline de golos em dessincronização.");
  if (fc && fc.minute >= 90) blockers.push("Jogo em descontos finais / concluído.");

  if (fc && fc.minute < 15) cautions.push("Amostra inicial (<15') sujeita a elevada variância.");
  if (fc && !tel?.hasLiveXg && !tel?.hasShotsOnTarget) {
    cautions.push("Sem xG nem remates enquadrados ao vivo; modelo depende do prior pré-jogo.");
  }
  if (!hasHist) cautions.push("Prior baseado apenas em forma recente (<8 jogos históricos).");
  if (consensus.fractured) cautions.push("Consenso live dividido entre agentes.");
  if (fc && (fc.secondYellowRisk?.home ?? 0) >= 3) cautions.push("Equipa da casa com ≥3 amarelados em campo.");
  if (fc && (fc.secondYellowRisk?.away ?? 0) >= 3) cautions.push("Equipa visitante com ≥3 amarelados em campo.");

  let supervisor: LiveSupervisorDecision;
  if (blockers.length > 0) {
    supervisor = {
      decision: "abster",
      headline: "Abster ao vivo — integridade / janela encerrada",
      reason: blockers[0],
      blockers,
      cautions,
      recommendedAction: "Não executar entrada enquanto existir revisão VAR, dessincronização ou fim de jogo.",
    };
  } else if (
    reliabilityTotal < 55 ||
    (!tel?.hasLiveXg && !tel?.hasShotsOnTarget) ||
    consensus.fractured ||
    !fc
  ) {
    supervisor = {
      decision: "observar",
      headline: "Observar ao vivo — aguardar confirmação",
      reason:
        !tel?.hasLiveXg && !tel?.hasShotsOnTarget
          ? "Telemetria ofensiva ao vivo insuficiente; manter acompanhamento."
          : consensus.fractured
            ? "Agentes live sem maioria clara; aguardar consolidação do ritmo."
            : `Fiabilidade live ${reliabilityTotal}/100 abaixo do limiar para acompanhamento ativo.`,
      blockers,
      cautions,
      recommendedAction: "Comparar probabilidades justas com mercado externo antes de qualquer ação.",
    };
  } else {
    supervisor = {
      decision: "acompanhar",
      headline: consensus.topOutcome
        ? `Os agentes apontam para ${consensus.topOutcome === "1" ? match.home : consensus.topOutcome === "2" ? match.away : "o empate"} (${consensus.weightedConsensusPct.toFixed(0)}% de acordo)`
        : "Os agentes não estão de acordo",
      reason: `Fiabilidade dos dados: ${reliabilityTotal} em 100. Marcador e acontecimentos confirmados.`,
      blockers,
      cautions,
      recommendedAction: "Referência justa do modelo ativa (sem odds live de bookmaker verificadas no feed).",
    };
  }

  type CandidateInternal = LiveMarketOpportunity & {
    eqKey: string;
    conflictKey: string;
  };

  const evaluateLiveMatchStudy = (): LiveMatchStudy | null => {
    if (!fc) return null;
    const h = fc.score.home;
    const a = fc.score.away;
    const totalScore = h + a;
    const goalDiff = h - a;
    const min = fc.minute;

    const blockersList = blockers.slice();
    if (blockersList.length > 0) {
      return {
        status: "bloqueado",
        blockedReason: blockersList[0],
        tacticalState: fc.varFreezeAlert
          ? "Revisão VAR em curso"
          : fc.scoreReconciled === false
            ? "Dessincronização marcador/timeline"
            : "Reta final regulamentar (90'+)",
        paceLabel: "Equilibrado",
        paceRatio: 1,
        bestPick: null,
        topOpportunities: [],
        studySummary: `Estudo live em pausa: ${blockersList[0]}`,
        keyDrivers: blockersList,
      };
    }

    const baseHomeRem = fc.baselineRemainingXg?.home ?? Math.max(0.01, match.homeXg * (fc.remainingCurveFraction ?? 0.5));
    const baseAwayRem = fc.baselineRemainingXg?.away ?? Math.max(0.01, match.awayXg * (fc.remainingCurveFraction ?? 0.5));
    const baseFuture = scoreMatrix(baseHomeRem, baseAwayRem, -0.1, 10);
    const baseFinal = Array.from({ length: h + 11 }, () => Array.from({ length: a + 11 }, () => 0));
    let baseOver05Rem = 0;
    let baseOver15Rem = 0;
    let baseHomeGoalRem = 0;
    let baseAwayGoalRem = 0;
    let baseHomeRestWin = 0;
    let baseDrawRest = 0;
    let baseAwayRestWin = 0;
    baseFuture.forEach((row, hg) =>
      row.forEach((p, ag) => {
        baseFinal[h + hg][a + ag] += p;
        if (hg + ag >= 1) baseOver05Rem += p;
        if (hg + ag >= 2) baseOver15Rem += p;
        if (hg >= 1) baseHomeGoalRem += p;
        if (ag >= 1) baseAwayGoalRem += p;
        if (hg > ag) baseHomeRestWin += p;
        else if (hg === ag) baseDrawRest += p;
        else baseAwayRestWin += p;
      })
    );
    const baseMarkets = calculateMarketProbabilities(baseFinal);
    const baseMap = new Map(baseMarkets.map((m) => [m.name, m.probability]));
    const baseTotalRem = Math.max(0.05, baseHomeRem + baseAwayRem);
    const liveTotalRem = fc.remainingXg.home + fc.remainingXg.away;
    const paceRatio = fc.attackPace ?? 1;
    const paceLabel: LiveMatchStudy["paceLabel"] =
      paceRatio >= 1.24 ? "Frenético" : paceRatio >= 1.07 ? "Aberto" : paceRatio <= 0.84 ? "Fechado" : "Equilibrado";

    const homeAdvantageLive = fc.remainingXg.home - fc.remainingXg.away;
    const redHome = Boolean(fc.liveFactors?.some((f) => f.includes("Expulsão casa")));
    const redAway = Boolean(fc.liveFactors?.some((f) => f.includes("Expulsão fora")));
    const defLockHome = Boolean(fc.liveFactors?.some((f) => f.includes("Casa fecha com subs")));
    const defLockAway = Boolean(fc.liveFactors?.some((f) => f.includes("Fora fecha com subs")));
    const shotsPair = tel?.shotsOnTarget ?? tel?.totalShots ?? null;
    const xgRatioText = tel?.liveXg
      ? `xG live ${tel.liveXg.home.toFixed(2)}–${tel.liveXg.away.toFixed(2)}`
      : tel?.shotsOnTarget
        ? `remates enquadrados ${tel.shotsOnTarget.home}–${tel.shotsOnTarget.away}`
        : tel?.totalShots
          ? `remates ${tel.totalShots.home}–${tel.totalShots.away}`
          : "sem telemetria detalhada de remates";

    const tacticalState =
      goalDiff === 0
        ? h === 0
          ? paceLabel === "Fechado" && min >= 50
            ? "Nulo tático fechado com baixa produção ofensiva"
            : Math.abs(homeAdvantageLive) >= 0.25
              ? `${homeAdvantageLive > 0 ? match.home : match.away} domina o 0–0 (${xgRatioText})`
              : `Empate sem golos em ritmo ${paceLabel.toLowerCase()} (${xgRatioText})`
          : `Empate com golos (${h}–${a}) e tendência ${paceLabel.toLowerCase()} (${xgRatioText})`
        : Math.abs(goalDiff) === 1
          ? goalDiff > 0
            ? homeAdvantageLive >= 0.15
              ? `${match.home} controla vantagem mínima (${h}–${a}) e cria mais (${xgRatioText})`
              : `${match.away} em desvantagem mínima a pressionar pelo empate (${xgRatioText})`
            : homeAdvantageLive <= -0.15
              ? `${match.away} controla vantagem mínima (${h}–${a}) fora (${xgRatioText})`
              : `${match.home} em desvantagem mínima a empurrar o jogo (${xgRatioText})`
          : goalDiff >= 2
            ? `${match.home} com vantagem confortável (${h}–${a}) · ${defLockHome || paceLabel === "Fechado" ? "gestão de ritmo" : "jogo aberto"}`
            : `${match.away} com vantagem confortável (${h}–${a}) · ${defLockAway || paceLabel === "Fechado" ? "gestão de ritmo" : "jogo aberto"}`;

    const hRank = _context?.standings?.homeRank ?? null;
    const aRank = _context?.standings?.awayRank ?? null;
    const rankGapHome = hRank !== null && aRank !== null ? aRank - hRank : 0; // positive => home higher in table
    const injDiffHome = _context?.availability
      ? _context.availability.awayInjuries - _context.availability.homeInjuries
      : 0; // positive => away has more injuries
    const recentMom = fc.recentMomentum ?? null;

    const keyDrivers: string[] = [
      `Ritmo ${paceLabel.toLowerCase()} (×${paceRatio.toFixed(2)} vs o esperado antes do jogo)`,
      ...(recentMom ? [recentMom.summary] : []),
      ...(tel?.liveXg ? [`xG ao vivo: ${tel.liveXg.home.toFixed(2)} – ${tel.liveXg.away.toFixed(2)}`] : []),
      ...(tel?.shotsOnTarget ? [`Remates enquadrados: ${tel.shotsOnTarget.home} – ${tel.shotsOnTarget.away}`] : []),
      ...(tel?.corners ? [`Cantos: ${tel.corners.home} – ${tel.corners.away}`] : []),
      ...(hRank && aRank && Math.abs(rankGapHome) >= 5
        ? [`Tabela oficial: #${hRank} vs #${aRank}`]
        : []),
      ...(Math.abs(injDiffHome) >= 2 && _context?.availability
        ? [`Baixas: ${_context.availability.homeInjuries} casa / ${_context.availability.awayInjuries} fora`]
        : []),
      ...(fc.liveFactors?.filter((f) => !f.includes("VAR") && !f.includes("sincronização") && !f.startsWith("Últimos ")) ?? []),
    ].slice(0, 6);

    const voteHome = votes.filter((v) => v.status === "executed" && v.vote === "1").length;
    const voteDraw = votes.filter((v) => v.status === "executed" && v.vote === "X").length;
    const voteAway = votes.filter((v) => v.status === "executed" && v.vote === "2").length;
    const sideVotesLeader =
      consensus.topOutcome && consensus.weightedConsensusPct >= 55 ? consensus.topOutcome : null;

    const computeLiveAgentStatsBacking = (
      category: LiveMarketCategory,
      eqKey: string,
      marketName: string,
    ): { delta: number; alignedCount: number; avgHitRate: number | null; tag: string | null } => {
      const executed = votes.filter((v) => v.status === "executed");
      const wantHome = eqKey.includes("-1") || eqKey.includes("home") || eqKey.includes("h1") || /^Casa\b/i.test(marketName);
      const wantAway = eqKey.includes("-2") || eqKey.includes("away") || eqKey.includes("a1") || /^Fora\b/i.test(marketName);
      const liveSpecByCat: Partial<Record<LiveMarketCategory, Set<string>>> = {
        "Total de golos": new Set(["live-goals-window", "auto-live-over-remaining", "auto-live-over15-rem-pace", "auto-live-btts-remaining-window"]),
        "Ambas marcam": new Set(["live-btts-cleansheet", "auto-live-btts-remaining-window", "auto-live-clean-sheet-hold"]),
        "Cantos": new Set(["auto-live-corners-velocity", "auto-live-corners-race-advantage", "live-setpiece-corners", "auto-live-box-pressure", "auto-live-danger-ratio"]),
        "Remates enquadrados": new Set(["auto-live-sot-conversion-gap", "auto-live-sot-precision", "auto-live-shot-volume"]),
        "Cartões": new Set(["auto-live-cards-escalation", "auto-live-cards-over-threshold", "auto-live-discipline-card-trap", "auto-live-foul-aggression", "auto-live-disciplinary-suspension-risk"]),
        "Jogador a marcar": new Set(["auto-live-scorer-threat-active", "auto-live-goalscorer-on-pitch", "auto-live-sub-offensive-delta"]),
        "Handicap europeu": new Set(["auto-live-handicap-margin-hold", "auto-live-asian-handicap-cover", "auto-live-cushion-lock", "auto-live-projected-margin"]),
        "Dupla hipótese": new Set(["auto-live-draw-decay-clock", "auto-live-clean-sheet-hold", "auto-live-asian-handicap-cover", "auto-live-cushion-lock"]),
      };
      const catSet = liveSpecByCat[category];
      const aligned = executed.filter((v) => {
        if (catSet?.has(v.id)) {
          if (wantHome) return v.vote === "1" || v.vote === "neutro";
          if (wantAway) return v.vote === "2" || v.vote === "neutro";
          return true;
        }
        if (wantHome) return v.vote === "1";
        if (wantAway) return v.vote === "2";
        return v.id === "auto-live-agent-stats-gate" || v.id === "auto-live-category-calibrator";
      });
      if (!aligned.length) return { delta: 0, alignedCount: 0, avgHitRate: null, tag: null };
      const emp = aligned
        .map((v) => resolvedLearning?.agentStats?.[`live:${v.id}`])
        .filter((st): st is NonNullable<typeof st> => Boolean(st && st.resolved >= 2));
      let delta = 0;
      let avgHitRate: number | null = null;
      if (emp.length > 0) {
        const hit = emp.reduce((s, st) => s + st.hitRate, 0) / emp.length;
        avgHitRate = Number(hit.toFixed(4));
        delta = Math.max(-6, Math.min(6, Math.round((hit - 0.52) * 32)));
      }
      const tag =
        avgHitRate !== null
          ? `Agentes live ${aligned.length} (${(avgHitRate * 100).toFixed(0)}% acerto)`
          : aligned.length >= 3
            ? `${aligned.length} agentes live alinhados`
            : null;
      return { delta, alignedCount: aligned.length, avgHitRate, tag };
    };

    const addCandidate = (
      list: CandidateInternal[],
      cfg: {
        id: string;
        market: string;
        selection: string;
        category: LiveMarketCategory;
        probability: number;
        baselineProbability: number;
        eqKey: string;
        conflictKey: string;
        specificity?: number;
        minProbability?: number;
        thesis: string;
        backingFactors: string[];
        evidenceBonus?: number;
      }
    ) => {
      const catBias = resolvedLearning?.liveCategoryBias?.[cfg.category];
      const lmBias = resolvedLearning?.leagueMarketBias?.[`${match.league}|${cfg.market}`];
      const liveSpecStats = Object.values(resolvedLearning?.marketSpecialistStats ?? {}).filter(
        (stat) =>
          stat.phase === "live" &&
          stat.league === match.league &&
          stat.market === cfg.market
      );
      const specDegraded = liveSpecStats.some((stat) => stat.status === "degradada");
      if (specDegraded && !["1", "X", "2"].includes(cfg.market)) return;
      const bestValidatedSpec = liveSpecStats
        .filter((stat) => stat.status === "validada")
        .sort((a, b) => b.learnedWeight - a.learnedWeight)[0];
      const agentStatsBacking = computeLiveAgentStatsBacking(cfg.category, cfg.eqKey, cfg.market);
      const combinedMult =
        (catBias ? catBias.probMultiplier : 1) *
        (lmBias && (lmBias.status === "sobreconfiante" || lmBias.status === "subavaliado")
          ? lmBias.probMultiplier
          : 1);
      const p = cfg.probability * combinedMult;
      const minProb = cfg.minProbability ?? 0.42;
      if (!Number.isFinite(p) || p < minProb || p > 0.89) return;
      const shift = p - cfg.baselineProbability;
      // Sweet spot around 0.56-0.78 balances strong hit likelihood with meaningful non-trivial pricing
      const convictionPts =
        p <= 0.78
          ? 20 + ((p - 0.42) / 0.36) * 18
          : Math.max(15, 38 - ((p - 0.78) / 0.11) * 14);
      const shiftPts = Math.max(-7, Math.min(18, shift * 115));
      const specPts = cfg.specificity ?? 8;
      const evidencePts = Math.max(-6, Math.min(18, cfg.evidenceBonus ?? 0));
      const maturityPts = min >= 25 ? 8 : min >= 15 ? 4 : 0;
      const isDegradedCat = degradedLiveCategories.includes(cfg.category);
      const degradationPenalty = (isDegradedCat ? 14 : 0) + (specDegraded ? 10 : 0);
      const learnedCatAdj = catBias ? catBias.scoreAdjustment : 0;
      const learnedSpecAdj = bestValidatedSpec ? (bestValidatedSpec.learnedWeight - 1) * 45 : 0;
      const lateGoalFreezeAdj =
        min >= 68 &&
        recentMom?.paceShift === "travou" &&
        (cfg.market.startsWith("Over") || cfg.market.startsWith("Mais "))
          ? -5
          : min >= 68 &&
              recentMom?.paceShift === "travou" &&
              (cfg.market.startsWith("Under") || cfg.market.startsWith("Menos ") || cfg.id === "rem-no-more")
            ? 4
            : 0;
      const totalRaw =
        convictionPts +
        shiftPts +
        specPts +
        evidencePts +
        maturityPts +
        learnedCatAdj +
        learnedSpecAdj +
        agentStatsBacking.delta +
        lateGoalFreezeAdj -
        degradationPenalty;
      const studyScore = Math.max(20, Math.min(98, Math.round(totalRaw)));
      const confidenceLabel: LiveMarketOpportunity["confidenceLabel"] =
        studyScore >= 72 && p >= 0.56 ? "Forte" : studyScore >= 58 ? "Consistente" : "Moderado";

      const learnedTag = [
        ...(catBias?.status === "penalizado"
          ? [`Categoria "${cfg.category}" penalizada por histórico de erros`]
          : catBias?.status === "reforçado"
            ? [`Categoria "${cfg.category}" reforçada por acerto live`]
            : []),
        ...(bestValidatedSpec
          ? [`Especialista live validado em ${match.league}`]
          : []),
      ];

      list.push({
        id: cfg.id,
        market: cfg.market,
        selection: cfg.selection,
        category: cfg.category,
        probability: Number(p.toFixed(4)),
        fairOdds: p > 0.02 ? Number((1 / p).toFixed(2)) : null,
        baselineProbability: Number(cfg.baselineProbability.toFixed(4)),
        liveShiftPp: Number((shift * 100).toFixed(1)),
        studyScore,
        confidenceLabel,
        thesis: cfg.thesis,
        backingFactors: [
          ...cfg.backingFactors,
          ...(agentStatsBacking.tag ? [agentStatsBacking.tag] : []),
          ...(isDegradedCat ? [`Categoria ${cfg.category} em cautela live`] : []),
          ...learnedTag,
        ].slice(0, 4),
        supportingAgentsCount: agentStatsBacking.alignedCount,
        supportingAgentHitRate: agentStatsBacking.avgHitRate,
        eqKey: cfg.eqKey,
        conflictKey: cfg.conflictKey,
      });
    };

    const candidates: CandidateInternal[] = [];

    // 1. Full-Time 1X2 & Double Chance
    const side1Prob = fc.probabilities.home;
    const sideXProb = fc.probabilities.draw;
    const side2Prob = fc.probabilities.away;
    const side1Base = baseMap.get("1") ?? side1Prob;
    const sideXBase = baseMap.get("X") ?? sideXProb;
    const side2Base = baseMap.get("2") ?? side2Prob;

    addCandidate(candidates, {
      id: "ft-1",
      market: "1",
      selection: `Vitória ${match.home}`,
      category: "Resultado",
      probability: side1Prob,
      baselineProbability: side1Base,
      eqKey: "res-1",
      conflictKey: "side-outcome",
      specificity: 12,
      evidenceBonus:
        (homeAdvantageLive >= 0.2 ? 6 : homeAdvantageLive <= -0.15 ? -5 : 0) +
        (redAway ? 6 : redHome ? -8 : 0) +
        (recentMom?.dominantSide === "home" ? 4 : recentMom?.dominantSide === "away" ? -3 : 0) +
        (rankGapHome >= 6 ? 2 : rankGapHome <= -6 ? -2 : 0) +
        (injDiffHome >= 2 ? 2 : injDiffHome <= -2 ? -2 : 0) +
        (sideVotesLeader === "1" || voteHome >= 3 ? 5 : 0),
      thesis:
        goalDiff > 0
          ? `${match.home} lidera ${h}–${a} aos ${min}' e mantém superioridade nas projeções finais (${xgRatioText}).`
          : `${match.home} gera maior perigo restante (xG rest. ${fc.remainingXg.home.toFixed(2)} vs ${fc.remainingXg.away.toFixed(2)}) para assegurar os 3 pontos.`,
      backingFactors: [
        xgRatioText,
        ...(recentMom?.dominantSide === "home" ? [recentMom.summary] : []),
        ...(hRank && aRank && rankGapHome >= 5 ? [`Tabela #${hRank} vs #${aRank}`] : []),
        ...(redAway ? ["Superioridade numérica"] : []),
        ...(fc.momentumNote?.includes("casa") && !recentMom ? [fc.momentumNote] : []),
      ].slice(0, 3),
    });

    addCandidate(candidates, {
      id: "ft-2",
      market: "2",
      selection: `Vitória ${match.away}`,
      category: "Resultado",
      probability: side2Prob,
      baselineProbability: side2Base,
      eqKey: "res-2",
      conflictKey: "side-outcome",
      specificity: 12,
      evidenceBonus:
        (homeAdvantageLive <= -0.2 ? 6 : homeAdvantageLive >= 0.15 ? -5 : 0) +
        (redHome ? 6 : redAway ? -8 : 0) +
        (recentMom?.dominantSide === "away" ? 4 : recentMom?.dominantSide === "home" ? -3 : 0) +
        (rankGapHome <= -6 ? 2 : rankGapHome >= 6 ? -2 : 0) +
        (injDiffHome <= -2 ? 2 : injDiffHome >= 2 ? -2 : 0) +
        (sideVotesLeader === "2" || voteAway >= 3 ? 5 : 0),
      thesis:
        goalDiff < 0
          ? `${match.away} vence ${h}–${a} aos ${min}' e tem ${pct(fc.probabilities.away)} de hipótese de segurar o resultado (${xgRatioText}).`
          : `${match.away} tem ${pct(fc.probabilities.away)} de hipótese de vencer (${xgRatioText}).`,
      backingFactors: [
        xgRatioText,
        ...(recentMom?.dominantSide === "away" ? [recentMom.summary] : []),
        ...(hRank && aRank && rankGapHome <= -5 ? [`Tabela #${hRank} vs #${aRank}`] : []),
        ...(redHome ? ["Superioridade numérica"] : []),
        ...(fc.momentumNote?.includes("fora") && !recentMom ? [fc.momentumNote] : []),
      ].slice(0, 3),
    });

    addCandidate(candidates, {
      id: "ft-x",
      market: "X",
      selection: "Empate",
      category: "Resultado",
      probability: sideXProb,
      baselineProbability: sideXBase,
      eqKey: "res-x",
      conflictKey: "side-outcome",
      specificity: 11,
      evidenceBonus:
        (goalDiff === 0 && paceLabel === "Fechado" ? 8 : goalDiff === 0 ? 4 : -2) +
        (min >= 60 && goalDiff === 0 ? 4 : 0) +
        (sideVotesLeader === "X" || voteDraw >= 3 ? 4 : 0),
      thesis:
        goalDiff === 0
          ? `Igualdade ${h}–${a} aos ${min}' com ritmo ${paceLabel.toLowerCase()} e baixa probabilidade de rutura até ao apito final.`
          : `Tendência de equilíbrio no período restante pode reconduzir o encontro ao empate.`,
      backingFactors: [`Relógio ${min}'`, `Ritmo ${paceLabel.toLowerCase()}`, xgRatioText],
    });

    // Double Chance (only when NOT practically guaranteed by a 2-goal lead)
    const dc1x = side1Prob + sideXProb;
    const dcx2 = sideXProb + side2Prob;
    if (goalDiff <= 0 && dc1x <= 0.87) {
      addCandidate(candidates, {
        id: "ft-1x",
        market: "1X",
        selection: `${match.home} ou Empate`,
        category: "Dupla hipótese",
        probability: dc1x,
        baselineProbability: baseMap.get("1X") ?? dc1x,
        eqKey: "dc-1x",
        conflictKey: "side-outcome",
        specificity: 8,
        evidenceBonus: (homeAdvantageLive >= 0.08 ? 4 : 0) + (redAway ? 4 : 0),
        thesis: `${match.home} sustenta segurança defensiva/ofensiva para não perder nos minutos restantes (${xgRatioText}).`,
        backingFactors: [xgRatioText, `xG rest. ${fc.remainingXg.home.toFixed(2)}–${fc.remainingXg.away.toFixed(2)}`],
      });
    }
    if (goalDiff >= 0 && dcx2 <= 0.87) {
      addCandidate(candidates, {
        id: "ft-x2",
        market: "X2",
        selection: `Empate ou ${match.away}`,
        category: "Dupla hipótese",
        probability: dcx2,
        baselineProbability: baseMap.get("X2") ?? dcx2,
        eqKey: "dc-x2",
        conflictKey: "side-outcome",
        specificity: 8,
        evidenceBonus: (homeAdvantageLive <= -0.08 ? 4 : 0) + (redHome ? 4 : 0),
        thesis: `${match.away} divide ou domina a iniciativa live (${xgRatioText}) e protege bem os dois cenários (X ou 2).`,
        backingFactors: [xgRatioText, `xG rest. ${fc.remainingXg.home.toFixed(2)}–${fc.remainingXg.away.toFixed(2)}`],
      });
    }

    // 2. Dynamic Open Total Goals Lines (NEVER settled lines, NEVER trivial Over 0,5 / Under 4,5)
    for (const line of [1.5, 2.5, 3.5, 4.5]) {
      const lineStr = line.toFixed(1).replace(".", ",");
      const overName = `Over ${lineStr}`;
      const underName = `Under ${lineStr}`;
      const overMarket = fc.markets.find((m) => m.name === overName);
      const underMarket = fc.markets.find((m) => m.name === underName);
      const goalsNeeded = Math.floor(line) + 1 - totalScore;

      if (overMarket && !isFullTimeMarketSettled(overName, h, a) && goalsNeeded >= 1 && goalsNeeded <= 3) {
        const isTooEarly = line === 1.5 && totalScore === 0 && min < 30;
        if (!isTooEarly) {
          const baseP = baseMap.get(overName) ?? overMarket.probability;
          addCandidate(candidates, {
            id: `ft-over-${line}`,
            market: overName,
            selection: `Mais de ${lineStr} golos no jogo`,
            category: "Total de golos",
            probability: overMarket.probability,
            baselineProbability: baseP,
            eqKey: goalsNeeded === 1 ? "next-total-goal" : `total-${line}`,
            conflictKey: `total-${line}`,
            specificity: goalsNeeded === 1 ? 12 : 11,
            evidenceBonus:
              (paceRatio >= 1.15 ? 7 : paceRatio <= 0.85 ? -6 : 1) +
              (recentMom?.paceShift === "acelerou" ? 4 : recentMom?.paceShift === "travou" ? -4 : 0) +
              (goalsNeeded === 1 && liveTotalRem >= 0.85 ? 5 : 0) +
              (min >= 72 && (fc.addedMinutesEstimate ?? 0) >= 7 ? 3 : 0) +
              (redHome || redAway ? 3 : 0),
            thesis: `Com ${h}–${a} aos ${min}', faltam ${goalsNeeded} golo(s) num jogo em ritmo ${paceLabel.toLowerCase()} (${liveTotalRem.toFixed(2)} xG restante).`,
            backingFactors: [`Ritmo ×${paceRatio.toFixed(2)}`, `xG rest. total ${liveTotalRem.toFixed(2)}`, xgRatioText],
          });
        }
      }

      if (underMarket && !isFullTimeMarketSettled(underName, h, a) && !(line === 4.5 && totalScore <= 2)) {
        const baseP = baseMap.get(underName) ?? underMarket.probability;
        const margin = Math.floor(line) - totalScore;
        addCandidate(candidates, {
          id: `ft-under-${line}`,
          market: underName,
          selection: `Menos de ${lineStr} golos no jogo`,
          category: "Total de golos",
          probability: underMarket.probability,
          baselineProbability: baseP,
          eqKey: margin === 0 ? "no-more-goals" : margin === 1 ? "rem-under-15" : `total-${line}`,
          conflictKey: `total-${line}`,
          specificity: margin <= 1 ? 11 : 7,
          evidenceBonus:
            (paceRatio <= 0.88 ? 7 : paceRatio >= 1.18 ? -6 : 0) +
            (recentMom?.paceShift === "travou" ? 4 : recentMom?.paceShift === "acelerou" ? -4 : 0) +
            (defLockHome || defLockAway ? 5 : 0),
          thesis: `Produção restante contida (${liveTotalRem.toFixed(2)} xG) favorece controlo até final abaixo de ${lineStr} golos.`,
          backingFactors: [`Ritmo ${paceLabel.toLowerCase()}`, `xG rest. ${liveTotalRem.toFixed(2)}`, xgRatioText],
        });
      }
    }

    // 3. Rest-of-Match Goals & Tempo Markets (specifically tailored to live window!)
    const rem = fc.remainingMarkets;
    if (rem) {
      if (min >= 45 || rem.over05Remaining <= 0.82) {
        addCandidate(candidates, {
          id: "rem-over05",
          market: "Mais 0,5 golos restantes",
          selection: "Pelo menos +1 golo até ao apito final",
          category: "Golos restantes",
          probability: rem.over05Remaining,
          baselineProbability: baseOver05Rem,
          eqKey: "next-total-goal",
          conflictKey: "rem-goals",
          // Slightly lower specificity early on so Over 0,5/Mais 0,5 doesn't win by default when 1X2 or Over 2,5 is clearer
          specificity: min >= 55 ? 10 : 5,
          evidenceBonus:
            (paceRatio >= 1.16 ? 7 : paceRatio <= 0.86 ? -6 : 0) +
            (Math.abs(goalDiff) === 1 && min >= 62 ? 4 : 0),
          thesis: `Projeção de ${liveTotalRem.toFixed(2)} xG nos últimos ${Math.max(1, 90 - min)}' sustenta novo golo até ao fim.`,
          backingFactors: [`Ritmo ×${paceRatio.toFixed(2)}`, xgRatioText, ...(fc.addedMinutesEstimate ? [`+${fc.addedMinutesEstimate}' descontos est.`] : [])],
        });
      }

      if (rem.over15Remaining >= 0.46) {
        addCandidate(candidates, {
          id: "rem-over15",
          market: "Mais 1,5 golos restantes",
          selection: "+2 golos no tempo restante",
          category: "Golos restantes",
          probability: rem.over15Remaining,
          baselineProbability: baseOver15Rem,
          eqKey: `total-${totalScore + 1.5}`,
          conflictKey: "rem-goals",
          specificity: 10,
          evidenceBonus: paceRatio >= 1.25 ? 8 : -2,
          thesis: `Jogo partido (${paceLabel.toLowerCase()}, ${liveTotalRem.toFixed(2)} xG rest.) com margem clara para 2+ golos adicionais.`,
          backingFactors: [`Ritmo ×${paceRatio.toFixed(2)}`, xgRatioText],
        });
      }

      if (min >= 52 && rem.under15Remaining <= 0.87) {
        addCandidate(candidates, {
          id: "rem-under15",
          market: "Menos 1,5 golos restantes",
          selection: "Máximo 1 golo até ao fim",
          category: "Golos restantes",
          probability: rem.under15Remaining,
          baselineProbability: 1 - baseOver15Rem,
          eqKey: "rem-under-15",
          conflictKey: "rem-goals",
          specificity: 11,
          evidenceBonus:
            (paceRatio <= 0.9 ? 7 : paceRatio >= 1.2 ? -6 : 0) +
            (defLockHome || defLockAway || Math.abs(goalDiff) >= 3 ? 5 : 0),
          thesis: `Tempo restante curto (${90 - min}') e intensidade controlada (${liveTotalRem.toFixed(2)} xG) limitam o teto de golos restantes.`,
          backingFactors: [`xG rest. ${liveTotalRem.toFixed(2)}`, `Ritmo ${paceLabel.toLowerCase()}`],
        });
      }

      if (min >= 68 && rem.under05Remaining >= 0.45 && rem.under05Remaining <= 0.86) {
        addCandidate(candidates, {
          id: "rem-no-more",
          market: "Sem mais golos até ao fim",
          selection: `Mantém ${h}–${a} até ao apito final`,
          category: "Golos restantes",
          probability: rem.under05Remaining,
          baselineProbability: 1 - baseOver05Rem,
          eqKey: "no-more-goals",
          conflictKey: "rem-goals",
          specificity: 12,
          evidenceBonus:
            (paceLabel === "Fechado" ? 8 : paceRatio <= 0.9 ? 4 : -6) +
            (defLockHome || defLockAway ? 5 : 0),
          thesis: `Baixa ameaça ofensiva após os ${min}' (${liveTotalRem.toFixed(2)} xG rest.) aponta para bloqueio do marcador em ${h}–${a}.`,
          backingFactors: [`Minuto ${min}'`, `xG rest. ${liveTotalRem.toFixed(2)}`, xgRatioText],
        });
      }

      // Winner of Rest of Match (resets current score virtually to 0-0)
      addCandidate(candidates, {
        id: "rest-home",
        market: "Casa vence o resto do jogo",
        selection: `${match.home} faz melhor parcial daqui até ao fim`,
        category: "Restante do jogo",
        probability: rem.homeRestWin,
        baselineProbability: baseHomeRestWin,
        eqKey: "rest-1",
        conflictKey: "rest-side",
        specificity: 11,
        evidenceBonus:
          (homeAdvantageLive >= 0.25 ? 7 : 0) + (redAway ? 6 : 0) + (goalDiff < 0 && homeAdvantageLive > 0.15 ? 4 : 0),
        thesis: `${match.home} tem nítida vantagem de criação no momento (${fc.remainingXg.home.toFixed(2)} vs ${fc.remainingXg.away.toFixed(2)} xG rest.), mesmo descontando o placar atual.`,
        backingFactors: [xgRatioText, ...(redAway ? ["Expulsão adversária"] : [])],
      });

      addCandidate(candidates, {
        id: "rest-away",
        market: "Fora vence o resto do jogo",
        selection: `${match.away} faz melhor parcial daqui até ao fim`,
        category: "Restante do jogo",
        probability: rem.awayRestWin,
        baselineProbability: baseAwayRestWin,
        eqKey: "rest-2",
        conflictKey: "rest-side",
        specificity: 11,
        evidenceBonus:
          (homeAdvantageLive <= -0.25 ? 7 : 0) + (redHome ? 6 : 0) + (goalDiff > 0 && homeAdvantageLive < -0.15 ? 4 : 0),
        thesis: `${match.away} produz mais perigo nesta fase (${fc.remainingXg.away.toFixed(2)} vs ${fc.remainingXg.home.toFixed(2)} xG rest.) para vencer o parcial restante.`,
        backingFactors: [xgRatioText, ...(redHome ? ["Expulsão da casa"] : [])],
      });
    }

    // 4. BTTS (only when still unsettled!)
    const bttsYes = fc.markets.find((m) => m.name === "BTTS — Sim");
    const bttsNo = fc.markets.find((m) => m.name === "BTTS — Não");
    if (bttsYes && !isFullTimeMarketSettled("BTTS — Sim", h, a)) {
      addCandidate(candidates, {
        id: "ft-btts-yes",
        market: "BTTS — Sim",
        selection: "Ambas as equipas marcam",
        category: "Ambas marcam",
        probability: bttsYes.probability,
        baselineProbability: baseMap.get("BTTS — Sim") ?? bttsYes.probability,
        eqKey: h > 0 ? "away-scores" : a > 0 ? "home-scores" : "btts-yes",
        conflictKey: "btts",
        specificity: 12,
        evidenceBonus:
          (fc.remainingXg.home >= 0.45 && fc.remainingXg.away >= 0.45 ? 6 : 0) +
          (h === 1 && a === 0 && fc.remainingXg.away >= 0.55 ? 6 : 0) +
          (a === 1 && h === 0 && fc.remainingXg.home >= 0.55 ? 6 : 0),
        thesis:
          h > 0 && a === 0
            ? `${match.home} já marcou e ${match.away} mantém perigo vivo (${fc.remainingXg.away.toFixed(2)} xG rest.) para responder.`
            : a > 0 && h === 0
              ? `${match.away} já faturou e ${match.home} pressiona forte (${fc.remainingXg.home.toFixed(2)} xG rest.) pelo golo.`
              : `Duas equipas com ameaça ofensiva ativa (${xgRatioText}) favorecem golos nos dois lados.`,
        backingFactors: [xgRatioText, `xG rest. ${fc.remainingXg.home.toFixed(2)}–${fc.remainingXg.away.toFixed(2)}`],
      });
    }
    if (bttsNo && !isFullTimeMarketSettled("BTTS — Não", h, a)) {
      addCandidate(candidates, {
        id: "ft-btts-no",
        market: "BTTS — Não",
        selection: "Pelo menos uma baliza a zeros",
        category: "Ambas marcam",
        probability: bttsNo.probability,
        baselineProbability: baseMap.get("BTTS — Não") ?? bttsNo.probability,
        eqKey: h > 0 && a === 0 ? "home-cs" : a > 0 && h === 0 ? "away-cs" : "btts-no",
        conflictKey: "btts",
        specificity: 10,
        evidenceBonus:
          (Math.min(fc.remainingXg.home, fc.remainingXg.away) <= 0.35 ? 6 : -3) +
          (paceLabel === "Fechado" ? 4 : 0),
        thesis: `Uma das equipas cria muito pouco (${Math.min(fc.remainingXg.home, fc.remainingXg.away).toFixed(2)} xG rest.), protegendo o Ambas Não Marcam.`,
        backingFactors: [xgRatioText, `xG rest. ${fc.remainingXg.home.toFixed(2)}–${fc.remainingXg.away.toFixed(2)}`],
      });
    }

    // 5. Team Goals & Clean Sheet (open only)
    const teamMarkets = [
      {
        name: "Casa over 0,5",
        selection: `${match.home} marca pelo menos 1 golo`,
        category: "Golos por equipa" as const,
        eqKey: "home-scores",
        conflictKey: "away-clean",
        baseP: baseMap.get("Casa over 0,5"),
        ev: fc.remainingXg.home >= 0.75 ? 5 : 0,
        thesis: `${match.home} com produção ofensiva clara (${fc.remainingXg.home.toFixed(2)} xG rest.) para chegar ao golo.`,
      },
      {
        name: "Casa over 1,5",
        selection: `${match.home} marca 2+ golos`,
        category: "Golos por equipa" as const,
        eqKey: "home-2plus",
        conflictKey: "home-goals-high",
        baseP: baseMap.get("Casa over 1,5"),
        ev: (h === 1 && fc.remainingXg.home >= 0.65) || fc.remainingXg.home >= 1.2 ? 6 : 0,
        thesis:
          h === 1
            ? `${match.home} já tem 1 golo e mantém bom caudal (${xgRatioText}) para marcar o segundo.`
            : `Superioridade ofensiva da casa (${fc.remainingXg.home.toFixed(2)} xG rest.) aponta para 2+ golos.`,
      },
      {
        name: "Fora over 0,5",
        selection: `${match.away} marca pelo menos 1 golo`,
        category: "Golos por equipa" as const,
        eqKey: "away-scores",
        conflictKey: "home-clean",
        baseP: baseMap.get("Fora over 0,5"),
        ev: fc.remainingXg.away >= 0.75 ? 5 : 0,
        thesis: `${match.away} cria oportunidades suficientes (${fc.remainingXg.away.toFixed(2)} xG rest.) para faturar fora.`,
      },
      {
        name: "Fora over 1,5",
        selection: `${match.away} marca 2+ golos`,
        category: "Golos por equipa" as const,
        eqKey: "away-2plus",
        conflictKey: "away-goals-high",
        baseP: baseMap.get("Fora over 1,5"),
        ev: (a === 1 && fc.remainingXg.away >= 0.65) || fc.remainingXg.away >= 1.2 ? 6 : 0,
        thesis:
          a === 1
            ? `${match.away} já marcou e explora bem os espaços (${xgRatioText}) rumo ao segundo golo.`
            : `Forte ritmo atacante do visitante (${fc.remainingXg.away.toFixed(2)} xG rest.).`,
      },
      {
        name: "Casa sem sofrer",
        selection: `${match.home} mantém baliza inviolada`,
        category: "Baliza inviolada" as const,
        eqKey: "home-cs",
        conflictKey: "home-clean",
        baseP: baseMap.get("Casa sem sofrer"),
        ev: fc.remainingXg.away <= 0.35 || (shotsPair ? shotsPair.away <= 1 : false) ? 7 : -2,
        thesis: `Ataque visitante muito travado (${fc.remainingXg.away.toFixed(2)} xG rest. · ${xgRatioText}) sustenta baliza a zeros da casa.`,
      },
      {
        name: "Fora sem sofrer",
        selection: `${match.away} mantém baliza inviolada`,
        category: "Baliza inviolada" as const,
        eqKey: "away-cs",
        conflictKey: "away-clean",
        baseP: baseMap.get("Fora sem sofrer"),
        ev: fc.remainingXg.home <= 0.35 || (shotsPair ? shotsPair.home <= 1 : false) ? 7 : -2,
        thesis: `Equipa da casa com pouca profundidade (${fc.remainingXg.home.toFixed(2)} xG rest. · ${xgRatioText}) favorece baliza inviolada visitante.`,
      },
      {
        name: "Casa vence sem sofrer",
        selection: `${match.home} vence sem sofrer golos`,
        category: "Baliza inviolada" as const,
        eqKey: "home-win-cs",
        conflictKey: "side-outcome",
        baseP: baseMap.get("Casa vence sem sofrer"),
        ev: (a === 0 && fc.remainingXg.away <= 0.38 && fc.remainingXg.home >= 0.45) ? 7 : 0,
        thesis: `${match.home} controla sem conceder (${fc.remainingXg.away.toFixed(2)} xG sofrido rest.) para vencer a zero.`,
      },
      {
        name: "Fora vence sem sofrer",
        selection: `${match.away} vence sem sofrer golos`,
        category: "Baliza inviolada" as const,
        eqKey: "away-win-cs",
        conflictKey: "side-outcome",
        baseP: baseMap.get("Fora vence sem sofrer"),
        ev: (h === 0 && fc.remainingXg.home <= 0.38 && fc.remainingXg.away >= 0.45) ? 7 : 0,
        thesis: `${match.away} domina sem sofrer ameaça clara (${fc.remainingXg.home.toFixed(2)} xG rest.) rumo ao triunfo sem golos sofridos.`,
      },
    ];

    for (const tm of teamMarkets) {
      const mObj = fc.markets.find((m) => m.name === tm.name);
      if (!mObj || isFullTimeMarketSettled(tm.name, h, a)) continue;
      addCandidate(candidates, {
        id: `tm-${tm.eqKey}`,
        market: tm.name,
        selection: tm.selection,
        category: tm.category,
        probability: mObj.probability,
        baselineProbability: tm.baseP ?? mObj.probability,
        eqKey: tm.eqKey,
        conflictKey: tm.conflictKey,
        specificity: 10,
        evidenceBonus: tm.ev,
        thesis: tm.thesis,
        backingFactors: [xgRatioText, `xG rest. ${fc.remainingXg.home.toFixed(2)}–${fc.remainingXg.away.toFixed(2)}`],
      });
    }

    // 6. European Handicap -1 when one side clearly dominates
    for (const ehName of ["Casa -1", "Fora -1"] as const) {
      const mObj = fc.markets.find((m) => m.name === ehName);
      if (!mObj) continue;
      const isHome = ehName === "Casa -1";
      addCandidate(candidates, {
        id: isHome ? "eh-home-m1" : "eh-away-m1",
        market: ehName,
        selection: isHome ? `${match.home} vence por 2+ golos` : `${match.away} vence por 2+ golos`,
        category: "Handicap europeu",
        probability: mObj.probability,
        baselineProbability: baseMap.get(ehName) ?? mObj.probability,
        eqKey: isHome ? "eh-h1" : "eh-a1",
        conflictKey: "side-outcome",
        specificity: 11,
        evidenceBonus: isHome
          ? (homeAdvantageLive >= 0.35 || redAway ? 7 : 0)
          : (homeAdvantageLive <= -0.35 || redHome ? 7 : 0),
        thesis: isHome
          ? `${match.home} demonstra margem clara em campo (${xgRatioText}) para cumprir diferença ≥ 2 golos.`
          : `${match.away} superioriza-se de forma expressiva (${xgRatioText}) para construir vantagem de 2+ golos.`,
        backingFactors: [xgRatioText, ...(isHome && redAway ? ["Expulsão fora"] : !isHome && redHome ? ["Expulsão casa"] : [])],
      });
    }

    // 7. Next Goal (Hazard) when one side shows clear next-goal dominance
    if (fc.nextGoal) {
      const basePNone = Math.exp(-baseTotalRem);
      const basePAny = 1 - basePNone;
      const baseNextHome = baseTotalRem > 1e-6 ? basePAny * (baseHomeRem / baseTotalRem) : 0;
      const baseNextAway = baseTotalRem > 1e-6 ? basePAny * (baseAwayRem / baseTotalRem) : 0;
      if (fc.nextGoal.home >= fc.nextGoal.away + 0.12 && fc.nextGoal.home >= 0.44) {
        addCandidate(candidates, {
          id: "ng-home",
          market: `Próximo golo: ${match.home}`,
          selection: `${match.home} marca o próximo golo do jogo`,
          category: "Próximo golo",
          probability: fc.nextGoal.home,
          baselineProbability: baseNextHome,
          eqKey: "next-goal-home",
          conflictKey: "next-goal",
          specificity: 11,
          evidenceBonus: homeAdvantageLive >= 0.3 ? 6 : 2,
          thesis: `Pressão de perigo favorecendo ${match.home} (${xgRatioText}) coloca o próximo golo mais provável na baliza visitante.`,
          backingFactors: [`Fair @${fc.nextGoal.fairHomeOdds ?? "—"}`, xgRatioText],
        });
      }
      if (fc.nextGoal.away >= fc.nextGoal.home + 0.12 && fc.nextGoal.away >= 0.44) {
        addCandidate(candidates, {
          id: "ng-away",
          market: `Próximo golo: ${match.away}`,
          selection: `${match.away} marca o próximo golo do jogo`,
          category: "Próximo golo",
          probability: fc.nextGoal.away,
          baselineProbability: baseNextAway,
          eqKey: "next-goal-away",
          conflictKey: "next-goal",
          specificity: 11,
          evidenceBonus: homeAdvantageLive <= -0.3 ? 6 : 2,
          thesis: `${match.away} apresenta taxa instantânea de golo mais alta (${xgRatioText}) para marcar o próximo lance.`,
          backingFactors: [`Fair @${fc.nextGoal.fairAwayOdds ?? "—"}`, xgRatioText],
        });
      }
    }

    // 8. Live Props Markets (Cantos, Remates enquadrados, Cartões, Jogador a marcar)
    if (livePropsForecast) {
      for (const prop of livePropsForecast.allHighlights) {
        const isScorer = prop.category === "Jogador a marcar";
        if (prop.settledLive) continue;
        if (!isScorer && prop.probability < 0.6) continue;
        if (isScorer && prop.probability < 0.42) continue;
        addCandidate(candidates, {
          id: `live-prop-${prop.id}`,
          market: prop.market,
          selection: prop.selection,
          category: prop.category,
          probability: prop.probability,
          baselineProbability: isScorer ? 0.35 : 0.52,
          eqKey: `live-prop-${prop.category}-${prop.scope}`,
          conflictKey: isScorer ? `live-prop-scorer-${prop.playerInfo?.side ?? "x"}` : `live-prop-${prop.category}-${prop.scope}`,
          specificity: isScorer ? 9 : 10,
          minProbability: isScorer ? 0.42 : 0.6,
          evidenceBonus: prop.probability >= 0.68 ? 5 : 2,
          thesis: `${prop.selection} em ritmo ao vivo (${prop.basis}).`,
          backingFactors: [
            prop.basis,
            ...(prop.liveProgress ? [`Atual ${prop.liveProgress.current} -> Proj. ${prop.liveProgress.projectedTotal}`] : []),
          ],
        });
      }
    }

    const sorted = candidates
      .slice()
      .sort((x, y) => y.studyScore - x.studyScore || y.liveShiftPp - x.liveShiftPp || y.probability - x.probability);

    // Deduplicate equivalents & contradictory pairs for clean diverse topOpportunities
    const picked: CandidateInternal[] = [];
    const usedEq = new Set<string>();
    const usedConflict = new Set<string>();
    const usedCategories = new Set<LiveMarketCategory>();

    for (const c of sorted) {
      if (usedEq.has(c.eqKey) || usedConflict.has(c.conflictKey)) continue;
      if (picked.length > 0 && usedCategories.has(c.category)) continue;
      picked.push(c);
      usedEq.add(c.eqKey);
      usedConflict.add(c.conflictKey);
      usedCategories.add(c.category);
      if (picked.length >= 4) break;
    }

    // Backfill up to 3 if strict category diversity left room
    if (picked.length < 3) {
      for (const c of sorted) {
        if (picked.some((p) => p.id === c.id)) continue;
        if (usedEq.has(c.eqKey) || usedConflict.has(c.conflictKey)) continue;
        picked.push(c);
        usedEq.add(c.eqKey);
        usedConflict.add(c.conflictKey);
        if (picked.length >= 3) break;
      }
    }

    const toPublic = ({ eqKey: _e, conflictKey: _c, ...rest }: CandidateInternal): LiveMarketOpportunity => rest;
    const publicList = picked.map(toPublic);
    const bestPick = publicList[0] ?? null;

    const status: LiveMatchStudy["status"] =
      supervisor.decision === "acompanhar" ? "ativo" : "cautela";

    const studySummary = bestPick
      ? `Estudo do jogo (${min}' · ${h}–${a}): ${tacticalState}. Melhor mercado identificado — ${bestPick.market} (${pct(bestPick.probability)}${bestPick.fairOdds ? `, odd justa @${bestPick.fairOdds.toFixed(2)}` : ""}).`
      : `Estudo do jogo (${min}' · ${h}–${a}): ${tacticalState}. Sem mercado aberto com margem de convicção suficiente neste instante.`;

    return {
      status,
      blockedReason: null,
      tacticalState,
      paceLabel,
      paceRatio,
      bestPick,
      topOpportunities: publicList,
      studySummary,
      keyDrivers,
    };
  };

  const liveStudy = evaluateLiveMatchStudy();

  // Build non-settled, genuinely informative fair live markets reference table
  const fairLiveMarkets: LiveMatchAgentReport["fairLiveMarkets"] = effectiveFc
    ? [
        ...(
          [
            { name: "1", probability: effectiveFc.probabilities.home },
            { name: "X", probability: effectiveFc.probabilities.draw },
            { name: "2", probability: effectiveFc.probabilities.away },
          ] as const
        ).map((m) => ({
          name: m.name,
          probability: m.probability,
          fairOdds: m.probability > 0.02 ? Number((1 / m.probability).toFixed(2)) : null,
          tag: "Resultado final (modelo)",
        })),
        ...effectiveFc.markets
          .filter(
            (m) =>
              ["Over 1,5", "Over 2,5", "Under 2,5", "Over 3,5", "BTTS — Sim", "BTTS — Não", "Casa -1", "Fora -1"].includes(m.name) &&
              !isFullTimeMarketSettled(m.name, effectiveFc.score.home, effectiveFc.score.away) &&
              m.probability > 0.05 &&
              m.probability < 0.96
          )
          .slice(0, 4)
          .map((m) => ({
            name: m.name,
            probability: m.probability,
            fairOdds: m.probability > 0.02 ? Number((1 / m.probability).toFixed(2)) : null,
            tag: "Mercado aberto (modelo)",
          })),
        ...(effectiveFc.remainingMarkets
          ? [
              {
                name: "Mais 0,5 golos restantes",
                probability: effectiveFc.remainingMarkets.over05Remaining,
                fairOdds:
                  effectiveFc.remainingMarkets.over05Remaining > 0.02
                    ? Number((1 / effectiveFc.remainingMarkets.over05Remaining).toFixed(2))
                    : null,
                tag: "Restante do jogo (modelo)",
              },
              {
                name: "Menos 1,5 golos restantes",
                probability: effectiveFc.remainingMarkets.under15Remaining,
                fairOdds:
                  effectiveFc.remainingMarkets.under15Remaining > 0.02
                    ? Number((1 / effectiveFc.remainingMarkets.under15Remaining).toFixed(2))
                    : null,
                tag: "Restante do jogo (modelo)",
              },
            ]
          : []),
      ]
    : [];

  return {
    matchId: match.id,
    match: `${match.home} vs ${match.away}`,
    league: match.league,
    detail: match.detail || (fc ? `Min. ${fc.minute}` : "Ao vivo"),
    minute,
    phaseId,
    forecast: effectiveFc,
    modelSource: hasHist ? "historical-strength" : "recent-form",
    historicalMatches: hasHist ? match.historicalMatches : 0,
    votes,
    executedAgents,
    totalAgents: votes.length,
    consensus,
    reliabilityBreakdown,
    reliabilityScore: reliabilityTotal,
    supervisor,
    liveStudy,
    propsForecast: livePropsForecast,
    fairLiveMarkets,
  };
}

export type LiveMatchAgentBrief = {
  matchId: string;
  match: string;
  league: string;
  detail: string;
  phaseId: AgentPhase;
  forecast: LiveForecast;
  liveReport: LiveMatchAgentReport;
};

export function detectLiveAgentPhase(detail: string): AgentPhase {
  if (/\b(?:ET|AET|PEN|prolong|penált)/i.test(detail)) return "extra-time";
  if (/\b(?:HT|intervalo|half.?time)\b/i.test(detail)) return "halftime";
  const m = detail.match(/(\d{1,3})/);
  const min = m ? Number(m[1]) : NaN;
  if (!Number.isFinite(min)) return "first-half";
  if (min <= 45) return "first-half";
  if (min <= 75) return "second-half";
  return "late-game";
}

/**
 * Evaluates live operational readiness of all 120 catalogued specialists across all 8 phases
 * against the real matches loaded on today's board + reconciled predictions.
 */
export function buildPhaseOperationalBoard(
  matches: MatchView[],
  contexts: Record<string, MatchAgentContext | null> = {},
  resolvedRecordsCount = 0,
  liveDetails: Record<string, MatchDetail> = {},
  familyWeights?: Record<string, number>,
  liveOptions?: {
    previousTelemetryByMatch?: Record<string, LiveTelemetrySnapshot | null>;
    degradedLiveCategories?: string[];
    learningState?: AgentLearningState | null;
  }
): {
  phases: PhaseOperationalStatus[];
  liveBriefs: LiveMatchAgentBrief[];
  totalSpecialists: number;
  activeSpecialists: number;
} {
  const pre = matches.filter((m) => m.phase === "pre");
  const live = matches.filter((m) => m.phase === "in");
  const post = matches.filter((m) => m.phase === "post");

  let resolvedLearning = liveOptions?.learningState ?? null;
  if (!resolvedLearning && typeof window !== "undefined") {
    try {
      resolvedLearning = loadAgentLearningState(window.localStorage);
    } catch {
      resolvedLearning = null;
    }
  }
  let resolvedFamWeights =
    familyWeights ??
    (resolvedLearning?.familyWeightsLive && Object.keys(resolvedLearning.familyWeightsLive).length > 0
      ? resolvedLearning.familyWeightsLive
      : undefined);
  if (!resolvedFamWeights && typeof window !== "undefined") {
    try {
      const famMap = buildFamilyReliabilityMap(window.localStorage);
      resolvedFamWeights = Object.fromEntries(
        Object.entries(famMap).map(([k, v]) => [k, Number((0.6 + v * 0.8).toFixed(3))])
      );
    } catch {
      resolvedFamWeights = undefined;
    }
  }

  const liveBriefs: LiveMatchAgentBrief[] = [];
  const liveByPhase: Record<AgentPhase, number> = {
    pregame: pre.length,
    "first-half": 0,
    halftime: 0,
    "second-half": 0,
    "late-game": 0,
    "extra-time": 0,
    "post-match": post.length,
    "cross-phase": matches.length,
  };

  for (const m of live) {
    const pId = detectLiveAgentPhase(m.detail);
    liveByPhase[pId] = (liveByPhase[pId] ?? 0) + 1;
    const det = liveDetails[m.id];
    const liveReport = runLiveMatchAgents(
      m,
      det ?? null,
      contexts[m.id] ?? null,
      resolvedFamWeights,
      {
        previousTelemetry: liveOptions?.previousTelemetryByMatch?.[m.id] ?? null,
        degradedLiveCategories: liveOptions?.degradedLiveCategories,
        learningState: resolvedLearning,
      }
    );
    const fc = liveReport.forecast;
    if (fc) {
      liveBriefs.push({
        matchId: m.id,
        match: `${m.home} vs ${m.away}`,
        league: m.league,
        detail: m.detail || `Min. ${fc.minute}`,
        phaseId: pId,
        forecast: fc,
        liveReport,
      });
    }
  }

  const enrichedPre = pre.filter((m) => Boolean(contexts[m.id])).length;

  const phases: PhaseOperationalStatus[] = AGENT_PHASES.map((phase) => {
    const countInPhase = AGENT_REGISTRY.filter((a) => a.phase === phase.id).length;
    const fixtures = liveByPhase[phase.id] ?? 0;

    let activeAgents = 0;
    let status: PhaseOperationalStatus["status"] = "sem jogos";
    let summary = "";

    if (phase.id === "pregame") {
      if (pre.length > 0) {
        status = "ativo";
        activeAgents = countInPhase;
        summary = `${pre.length} jogos pré-jogo ativos · ${enrichedPre} com contexto ESPN Summary · conselho de consenso >75% operacional.`;
      } else {
        status = "em espera";
        activeAgents = countInPhase;
        summary = "Motor pré-jogo armado e pronto para avaliar próximos jogos.";
      }
    } else if (phase.id === "post-match") {
      status = "ativo";
      activeAgents = countInPhase;
      summary = post.length > 0 || resolvedRecordsCount > 0
        ? `${post.length} jogos terminados reconciliados no histórico · ${resolvedRecordsCount} previsões avaliadas (Brier/Log Loss).`
        : "Reconciliador pós-jogo ativo a monitorizar marcadores finais para auditoria.";
    } else if (phase.id === "cross-phase") {
      status = "ativo";
      activeAgents = countInPhase;
      summary = matches.length > 0
        ? `Supervisão ativa: coerência, margem bookmaker, consenso >75% e calibração em ${matches.length} encontros.`
        : "Supervisão transversal pronta e armada para auditar o próximo feed.";
    } else {
      if (fixtures > 0) {
        status = "ativo";
        activeAgents = countInPhase;
        summary = `${fixtures} encontro(s) em direto nesta fase com atualização dinâmica de Poisson live, cartões e substituições.`;
      } else {
        status = "em espera";
        activeAgents = live.length > 0 ? countInPhase : 0;
        summary = live.length > 0
          ? `Agentes armados para transição automática para ${phase.name.toLowerCase()}.`
          : "Pronto em vigília — ativa automaticamente quando houver jogos neste período.";
      }
    }

    return {
      phaseId: phase.id,
      phaseName: phase.name,
      supervisor: phase.supervisor,
      totalAgents: countInPhase,
      activeAgents,
      matchingFixtures: fixtures,
      status,
      summary,
    };
  });

  const activeSpecialists = phases.reduce((s, p) => s + p.activeAgents, 0);
  return {
    phases,
    liveBriefs,
    totalSpecialists: AGENT_REGISTRY.length,
    activeSpecialists,
  };
}

export type RankedLiveOpportunityItem = {
  match: MatchView;
  report: LiveMatchAgentReport;
  bestPick: LiveMarketOpportunity;
  compositeRankScore: number;
};

/** Global cross-match ranking of top open live opportunities sorted by study quality & telemetry reliability. */
export function rankTopLiveOpportunities(
  matches: MatchView[],
  liveDetails: Record<string, MatchDetail> = {},
  contexts: Record<string, MatchAgentContext | null> = {},
  options?: {
    previousTelemetryByMatch?: Record<string, LiveTelemetrySnapshot | null>;
    degradedLiveCategories?: string[];
    familyWeights?: Record<string, number>;
    learningState?: AgentLearningState | null;
    minReliability?: number;
    limit?: number;
  }
): RankedLiveOpportunityItem[] {
  const minReliability = options?.minReliability ?? 52;
  const limit = options?.limit ?? 5;
  const items: RankedLiveOpportunityItem[] = [];

  for (const m of matches) {
    if (m.phase !== "in") continue;
    const report = runLiveMatchAgents(
      m,
      liveDetails[m.id] ?? null,
      contexts[m.id] ?? null,
      options?.familyWeights,
      {
        previousTelemetry: options?.previousTelemetryByMatch?.[m.id] ?? null,
        degradedLiveCategories: options?.degradedLiveCategories,
        learningState: options?.learningState,
      }
    );
    const study = report.liveStudy;
    if (!study || study.status === "bloqueado" || !study.bestPick) continue;
    if (report.reliabilityScore < minReliability) continue;
    if (report.supervisor.decision === "abster") continue;
    const compositeRankScore = Number(
      (
        study.bestPick.studyScore * 0.65 +
        report.reliabilityScore * 0.35 +
        (study.status === "ativo" ? 5 : 0)
      ).toFixed(1)
    );
    items.push({
      match: m,
      report,
      bestPick: study.bestPick,
      compositeRankScore,
    });
  }

  return items
    .sort(
      (a, b) =>
        b.compositeRankScore - a.compositeRankScore ||
        b.bestPick.studyScore - a.bestPick.studyScore ||
        b.report.reliabilityScore - a.report.reliabilityScore
    )
    .slice(0, limit);
}

export type RankedPreMatchOpportunityItem = {
  report: MatchAgentReport;
  match?: MatchView;
  study: PreMatchMultiMarketStudy;
  bestPick: PreMatchMarketOpportunity;
  compositeRankScore: number;
};

/** Global cross-match ranking of top pre-match multi-market opportunities across all open categories. */
export function rankTopPreMatchMultiMarketOpportunities(
  reports: MatchAgentReport[],
  matches: MatchView[] = [],
  options?: {
    minReliability?: number;
    limit?: number;
  }
): RankedPreMatchOpportunityItem[] {
  const minReliability = options?.minReliability ?? 52;
  const limit = options?.limit ?? 8;
  const matchById = new Map(matches.map((m) => [m.id, m]));
  const items: RankedPreMatchOpportunityItem[] = [];

  for (const report of reports) {
    const study = report.preMatchStudy;
    if (!study || study.status === "bloqueado" || !study.bestPick) continue;
    if (report.reliabilityScore < minReliability) continue;
    if (report.coordinator.action === "abster") continue;
    const evBoost =
      study.bestPick.expectedValue !== null && study.bestPick.expectedValue >= 0.02
        ? Math.min(10, study.bestPick.expectedValue * 100)
        : 0;
    const compositeRankScore = Number(
      (
        study.bestPick.studyScore * 0.65 +
        report.reliabilityScore * 0.25 +
        evBoost +
        (report.modelSource === "historical-strength" ? 4 : -8) +
        (study.status === "ativo" ? 3 : -4)
      ).toFixed(1)
    );
    items.push({
      report,
      match: matchById.get(report.matchId),
      study,
      bestPick: study.bestPick,
      compositeRankScore,
    });
  }

  return items
    .sort(
      (a, b) =>
        b.compositeRankScore - a.compositeRankScore ||
        b.bestPick.studyScore - a.bestPick.studyScore ||
        b.report.reliabilityScore - a.report.reliabilityScore
    )
    .slice(0, limit);
}
