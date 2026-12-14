import type {
  LiveMatchAgentReport,
  LiveMatchStudy,
  MatchAgentContext,
  MatchAgentReport,
} from "./agent-engine";
import type {
  AgentLearningState,
  AgentPerformanceStat,
  DailyAgentReport,
  LeagueMarketBiasStat,
  MarketSpecialistPerformanceStat,
} from "./agent-learning";
import type { ExposureStatus } from "./bankroll";
import type { BetMetrics } from "./bet-ledger";
import type { ClvReport } from "./bet-ledger-clv";
import type { MatchDetail, MatchView, SimulationStats } from "./football";
import type { HighAccuracyCorePick } from "./high-accuracy";
import type { LiveLedgerSummary } from "./live-ledger";
import type { MultiSportEvent, MultiSportEventSummary } from "./multi-sport";
import type { ForecastMetrics } from "./calibration";
import type {
  SlotBonusForecast,
  SlotEntry,
  SlotFidelityAudit,
  SlotProbabilityBreakdown,
  SlotRankingStrategy,
  SlotSessionRiskMetrics,
  SlotSessionStats,
} from "./betclic-slots";
import type { CompetitionStanding, CompetitionTeam, TeamSeasonMetric } from "./team-data";
import type { SlipPick } from "../types";

export type AiTask =
  | "daily_briefing"
  | "match_pre"
  | "match_live"
  | "scanner_portfolio"
  | "betslip_audit"
  | "multisport_event"
  | "performance_calibration"
  | "simulator_scenario"
  | "team_scout"
  | "daily_postmortem"
  | "slots_strategy";

export type AiVerdict = "favoravel" | "cautela" | "abster";

export type AiOpportunity = {
  market: string;
  selection: string;
  rationale: string;
  caution: string;
};

export type AiAnalysisResult = {
  task: AiTask;
  verdict: AiVerdict;
  headline: string;
  confidenceNote: string;
  summary: string;
  tacticalInsights: string[];
  opportunities: AiOpportunity[];
  risks: string[];
  bankrollGuidance: string;
  nextAction: string;
  model: string;
  generatedAt: string;
  cached?: boolean;
};

export class AiClientError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "AiClientError";
    this.status = status;
    this.code = code;
  }
}

const sessionCache = new Map<string, AiAnalysisResult>();

function normalizeQuestion(question?: string): string {
  return typeof question === "string" ? question.trim().slice(0, 240) : "";
}

export function getCachedAiAnalysis(
  task: AiTask,
  cacheKey: string,
  question?: string
): AiAnalysisResult | null {
  const q = normalizeQuestion(question);
  return sessionCache.get(`${task}:${cacheKey}:${q}`) ?? null;
}

export async function requestAiAnalysis(params: {
  task: AiTask;
  cacheKey: string;
  context: Record<string, unknown>;
  question?: string;
  forceRefresh?: boolean;
}): Promise<AiAnalysisResult> {
  const q = normalizeQuestion(params.question);
  const fullKey = `${params.task}:${params.cacheKey}:${q}`;
  if (!params.forceRefresh) {
    const cached = sessionCache.get(fullKey);
    if (cached) return cached;
  }

  const response = await fetch("/api/ai/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      task: params.task,
      context: params.context,
      ...(q ? { question: q } : {}),
      forceRefresh: Boolean(params.forceRefresh),
    }),
  });

  const body = (await response.json().catch(() => null)) as
    | (AiAnalysisResult & { error?: string; message?: string })
    | { error?: string; message?: string }
    | null;

  if (!response.ok || !body || !("headline" in body)) {
    const code = body && "error" in body && typeof body.error === "string" ? body.error : "ai_request_failed";
    const message =
      body && "message" in body && typeof body.message === "string"
        ? body.message
        : "Não foi possível obter resposta da IA neste momento.";
    throw new AiClientError(response.status, code, message);
  }

  sessionCache.set(fullKey, body);
  return body;
}

export function buildPreMatchAiContext(params: {
  match: MatchView;
  context: MatchAgentContext | null;
  agentReport: MatchAgentReport | null;
  supervisorDecision?: string | null;
  supervisorReason?: string | null;
  degradedMarkets?: string[];
  openOdds?: { home: number | null; draw: number | null; away: number | null };
  closeOdds?: { home: number | null; draw: number | null; away: number | null };
}): Record<string, unknown> {
  const { match: m, context, agentReport } = params;
  return {
    match: `${m.home} vs ${m.away}`,
    league: m.league,
    kickoff: m.kickoff,
    phase: m.phase,
    modelSource: m.modelSource,
    historicalMatches: m.historicalMatches,
    expectedGoals: { home: m.homeXg, away: m.awayXg },
    model1x2: m.modelRaw,
    consensus: m.consensus
      ? {
          topOutcome: m.consensus.topOutcome,
          topSelection: m.consensus.topSelection,
          topProbability: m.consensus.topProbability,
          marketAgreement: m.consensus.marketAgreement,
          highConfluence: m.consensus.highConfluence,
        }
      : null,
    odds1x2: m.odds,
    openOdds: params.openOdds ?? null,
    closeOdds: params.closeOdds ?? null,
    form: { home: m.formHome, away: m.formAway },
    standings: context?.standings
      ? {
          homeRank: context.standings.homeRank,
          awayRank: context.standings.awayRank,
          homePoints: context.standings.homePoints,
          awayPoints: context.standings.awayPoints,
        }
      : null,
    availability: context?.availability ?? null,
    agentReport: agentReport
      ? {
          reliabilityScore: agentReport.reliabilityScore,
          reliabilityGrade: agentReport.reliabilityBreakdown.grade,
          consensusPct: agentReport.agentConsensus.consensusPct,
          topOutcome: agentReport.agentConsensus.topOutcome,
          breakdown: agentReport.agentConsensus.breakdown,
          recommendation: {
            action: agentReport.recommendation.action,
            headline: agentReport.recommendation.headline,
            expectedValue: agentReport.recommendation.expectedValue,
            edge: agentReport.recommendation.edge,
            stakePct: agentReport.recommendation.stakePct,
            caution: agentReport.recommendation.caution,
          },
          trustScore: agentReport.trustDiagnostics?.overallTrustScore ?? null,
          activeRisks: agentReport.trustDiagnostics?.activeRisks ?? [],
          topOpportunities: agentReport.preMatchStudy?.topOpportunities.slice(0, 4).map((o) => ({
            market: o.market,
            selection: o.selection,
            probability: o.probability,
            bookOdds: o.bookOdds,
            fairOdds: o.fairOdds,
            expectedValue: o.expectedValue,
            studyScore: o.studyScore,
          })),
          evolution: agentReport.evolutionDiagnostics
            ? {
                h2hNote: agentReport.evolutionDiagnostics.h2h.note,
                restHome: agentReport.evolutionDiagnostics.restHome?.note ?? null,
                restAway: agentReport.evolutionDiagnostics.restAway?.note ?? null,
                twoLegNote: agentReport.evolutionDiagnostics.twoLeg.isSecondLeg
                  ? agentReport.evolutionDiagnostics.twoLeg.note
                  : null,
              }
            : null,
        }
      : null,
    supervisor: params.supervisorDecision
      ? { decision: params.supervisorDecision, reason: params.supervisorReason ?? "" }
      : null,
    degradedMarkets: params.degradedMarkets ?? [],
  };
}

export function buildLiveMatchAiContext(params: {
  match: MatchView;
  detail: MatchDetail | null;
  liveReport: LiveMatchAgentReport | null;
  liveStudy?: LiveMatchStudy | null;
  reliabilityScore?: number | null;
  externalOdd?: number | null;
  selectedMarketLabel?: string | null;
  computedMetrics?: {
    impliedProb: number;
    edgePp: number;
    ev: number;
    quarterKelly: number;
    suggestedStake: number;
    fairOdds: number;
    hasValue: boolean;
  } | null;
}): Record<string, unknown> {
  const { match: m, detail, liveReport } = params;
  const fc = liveReport?.forecast;
  const study = liveReport?.liveStudy ?? params.liveStudy ?? null;
  return {
    match: `${m.home} vs ${m.away}`,
    league: m.league,
    score: `${m.homeScore ?? 0}-${m.awayScore ?? 0}`,
    detail: m.detail,
    minute: fc?.minute ?? null,
    addedMinutesEstimate: fc?.addedMinutesEstimate ?? null,
    isHalfTime: fc?.isHalfTime ?? false,
    liveProbabilities1x2: fc?.probabilities ?? null,
    projectedFinalGoals: fc?.projectedFinal ?? null,
    varFreezeAlert: fc?.varFreezeAlert ?? false,
    liveFactors: fc?.liveFactors ?? [],
    recentMomentum: fc?.recentMomentum?.summary ?? null,
    telemetryStats: detail?.statistics?.slice(0, 10) ?? [],
    recentEvents:
      detail?.timeline
        ?.filter((t) => t.type !== "info")
        .slice(-6)
        .map((t) => ({
          clock: t.clock,
          type: t.type,
          text: t.text,
        })) ?? [],
    reliabilityScore: liveReport?.reliabilityScore ?? params.reliabilityScore ?? null,
    supervisor: liveReport
      ? {
          decision: liveReport.supervisor.decision,
          reason: liveReport.supervisor.reason,
          cautions: liveReport.supervisor.cautions,
          blockers: liveReport.supervisor.blockers,
        }
      : null,
    liveStudy: study
      ? {
          status: study.status,
          paceLabel: study.paceLabel,
          paceRatio: study.paceRatio,
          tacticalState: study.tacticalState,
          blockedReason: study.blockedReason ?? null,
          topOpportunities: study.topOpportunities.slice(0, 4).map((o) => ({
            market: o.market,
            selection: o.selection,
            category: o.category,
            probability: o.probability,
            fairOdds: o.fairOdds,
            studyScore: o.studyScore,
            liveShiftPp: o.liveShiftPp,
          })),
        }
      : null,
    externalBookCheck:
      params.externalOdd && params.externalOdd > 1
        ? {
            market: params.selectedMarketLabel ?? "Mercado selecionado",
            externalOdd: params.externalOdd,
            computedMetrics: params.computedMetrics ?? null,
          }
        : null,
  };
}

export function buildDailyBriefingAiContext(params: {
  totalMatches: number;
  liveMatchesCount: number;
  pricedCount: number;
  historicalModelCount: number;
  historyCount: number;
  topLive: Array<{ match: string; market: string; selection: string; probability: number; reliability: number }>;
  topPre: Array<{ match: string; league: string; market: string; selection: string; probability: number; ev: number | null }>;
  corePicks: HighAccuracyCorePick[];
  consensus75Count: number;
  learningState?: AgentLearningState;
  latestDailyReport?: DailyAgentReport | null;
}): Record<string, unknown> {
  return {
    boardSummary: {
      totalMatches: params.totalMatches,
      liveMatchesCount: params.liveMatchesCount,
      pricedCount: params.pricedCount,
      historicalModelCount: params.historicalModelCount,
      historyCount: params.historyCount,
      consensus75Count: params.consensus75Count,
    },
    topLive: params.topLive.slice(0, 5),
    topPreMultiMarket: params.topPre.slice(0, 5),
    highAccuracyCore: params.corePicks.slice(0, 5).map((p) => ({
      match: p.match,
      league: p.league,
      market: p.market,
      selection: p.selection,
      tier: p.tier,
      probability: p.probability,
      fairOdds: p.fairOdds,
      bookOdds: p.bookOdds,
      steamStatus: p.steamStatus,
    })),
    learning: params.learningState
      ? {
          settledCount: params.learningState.settledCount,
          preSettledCount: params.learningState.preSettledCount,
          liveSettledCount: params.learningState.liveSettledCount,
          temperature: params.learningState.temperature,
          temperatureActive: params.learningState.temperatureActive,
          recentWindowHitRate: params.learningState.recentWindowHitRate,
          recentWindowBrier: params.learningState.recentWindowBrier,
          baselineBrier: params.learningState.baselineBrier,
          recentDeltaBrier: params.learningState.recentDeltaBrier,
          lastLesson: params.learningState.lastLesson,
          reinforcedAgents: Object.values(params.learningState.agentStats)
            .filter((a) => a.status === "reforçado")
            .slice(0, 4)
            .map((a) => ({ agent: a.agent, phase: a.phase, weight: a.learnedWeight, brier: a.brier })),
          penalizedAgents: Object.values(params.learningState.agentStats)
            .filter((a) => a.status === "penalizado")
            .slice(0, 4)
            .map((a) => ({ agent: a.agent, phase: a.phase, weight: a.learnedWeight, brier: a.brier })),
          activeLeagueBiases: Object.values(params.learningState.leagueMarketBias)
            .filter((b) => b.status !== "normal")
            .slice(0, 4)
            .map((b) => ({ league: b.league, market: b.market, status: b.status, mult: b.probMultiplier })),
        }
      : null,
    latestDailyReport: params.latestDailyReport
      ? {
          dateLabel: params.latestDailyReport.dateLabel,
          won: params.latestDailyReport.won,
          lost: params.latestDailyReport.lost,
          pending: params.latestDailyReport.pending,
          hitRate: params.latestDailyReport.hitRate,
          brier: params.latestDailyReport.brier,
          topErrorCause: params.latestDailyReport.topErrorCause,
        }
      : null,
  };
}

export function buildScannerAiContext(params: {
  tipsterMode: boolean;
  onlyAPlus: boolean;
  antiCorrelation: boolean;
  threshold: number | null;
  pausedReason?: string | null;
  exposure: ExposureStatus | null;
  corePicks: HighAccuracyCorePick[];
  valueCandidates: Array<{
    match: string;
    league: string;
    market: string;
    selection: string;
    grade: string;
    probability: number;
    odds: number;
    edge: number;
    ev: number;
    stakePct: number;
    qualityScore: number;
    steamSignal: string;
  }>;
  steamAlerts: Array<{ match: string; kind: string; message: string }>;
}): Record<string, unknown> {
  return {
    settings: {
      tipsterMode: params.tipsterMode,
      onlyAPlus: params.onlyAPlus,
      antiCorrelation: params.antiCorrelation,
      thresholdPct: params.threshold,
      pausedReason: params.pausedReason ?? null,
    },
    exposure: params.exposure
      ? {
          bankroll: params.exposure.bankroll,
          drawdownPct: params.exposure.drawdownPct,
          dailyRemaining: params.exposure.dailyRemaining,
          weeklyRemaining: params.exposure.weeklyRemaining,
          canBet: params.exposure.canBet,
        }
      : null,
    coreHighAccuracy: params.corePicks.slice(0, 8).map((p) => ({
      match: p.match,
      league: p.league,
      market: p.market,
      selection: p.selection,
      tier: p.tier,
      probability: p.probability,
      bookOdds: p.bookOdds,
      confidenceScore: p.confidenceScore,
      steamStatus: p.steamStatus,
    })),
    valueCandidates: params.valueCandidates.slice(0, 10),
    steamAlerts: params.steamAlerts.slice(0, 6),
  };
}

export function buildBetSlipAiContext(params: {
  picks: SlipPick[];
  stake: number;
  totalOdds: number;
  jointProb: number | null;
  suggestedPct: number;
  suggestedEuro: number;
  hasClusterPenalty: boolean;
  exposure: ExposureStatus | null;
  drawdownSim: {
    riskLabel: string;
    probDrawdown15Pct: number;
    medianEndBankrollPct: number;
  } | null;
}): Record<string, unknown> {
  return {
    type: params.picks.length === 1 ? "single" : "accumulator",
    legsCount: params.picks.length,
    stakeEuro: params.stake,
    totalOdds: params.totalOdds,
    jointProb: params.jointProb,
    impliedProb: params.totalOdds > 1 ? 1 / params.totalOdds : null,
    suggestedQuarterKellyEuro: params.suggestedEuro,
    suggestedQuarterKellyPct: params.suggestedPct,
    hasClusterPenalty: params.hasClusterPenalty,
    exposure: params.exposure
      ? {
          bankroll: params.exposure.bankroll,
          dailyRemaining: params.exposure.dailyRemaining,
          weeklyRemaining: params.exposure.weeklyRemaining,
          drawdownPct: params.exposure.drawdownPct,
          canBet: params.exposure.canBet,
        }
      : null,
    drawdownSim: params.drawdownSim,
    legs: params.picks.slice(0, 12).map((p) => ({
      match: p.match,
      league: p.league,
      market: p.market,
      selection: p.selection,
      odds: p.odds,
      probability: p.probability ?? null,
      sport: p.sport ?? "football",
    })),
  };
}

export function buildMultiSportAiContext(params: {
  event: MultiSportEvent;
  summary: MultiSportEventSummary | null;
  ledgerStats?: {
    settled: number;
    brier: number | null;
    logLoss: number | null;
    accuracy: number | null;
    eligibleVsMarket?: boolean;
  } | null;
}): Record<string, unknown> {
  const { event: ev, summary } = params;
  const a = ev.analysis;
  const fullVotes = a?.fullCouncil ?? a?.agentCouncil ?? [];
  const decisiveVotes = fullVotes
    .filter((v) => v.status === "executed" && v.vote !== "neutro")
    .slice(0, 12)
    .map((v) => ({
      agent: v.agent,
      family: v.family,
      vote: v.vote,
      confidence: v.confidence,
      reason: v.reason,
    }));

  return {
    sport: ev.sport,
    competition: ev.competition,
    match: `${ev.home} vs ${ev.away}`,
    phase: ev.phase,
    detail: ev.detail,
    score: { home: ev.homeScore, away: ev.awayScore },
    records: { home: ev.homeRecord ?? null, away: ev.awayRecord ?? null },
    ranks: { home: ev.homeRank ?? null, away: ev.awayRank ?? null },
    linescores: ev.linescores ?? null,
    odds: ev.odds
      ? {
          homeOdds: ev.odds.homeOdds,
          awayOdds: ev.odds.awayOdds,
          details: ev.odds.details,
          overUnder: ev.odds.overUnder,
          fairHome: ev.odds.fairHome,
          fairAway: ev.odds.fairAway,
          overround: ev.odds.overround ?? null,
        }
      : null,
    analysis: a
      ? {
          reliabilityScore: a.reliabilityScore,
          reliabilityBreakdown: a.reliabilityBreakdown ?? null,
          basis: a.basis,
          modelProbHome: a.modelProbHome,
          modelProbAway: a.modelProbAway,
          pythagoreanProbHome: a.pythagoreanProbHome ?? null,
          exploratoryEdge: a.exploratoryEdge ?? null,
          bestPlay: a.bestPlay,
          bestEdge: a.bestEdge,
          expectedValue: a.expectedValue,
          decorrelatedConsensus: a.decorrelatedConsensus ?? null,
          supervisor: a.supervisor ?? null,
          qualityGate: a.qualityGate
            ? {
                pass: a.qualityGate.pass,
                cautions: a.qualityGate.cautions,
                reasons: a.qualityGate.reasons,
              }
            : null,
          impliedTeamTotals: a.impliedTeamTotals ?? null,
          lineSignals: a.lineSignals ?? null,
          telemetrySummary: a.telemetrySummary ?? null,
          markovSets: a.markovSets ?? null,
          paceNote: a.paceNote,
          preMatchBest: a.preMatchStudy?.bestPick ?? null,
          preMatchOpportunities: a.preMatchStudy?.topOpportunities ?? [],
          liveBest: a.liveStudy?.bestPick ?? null,
          liveShiftPp: a.liveStudy?.liveShiftPp ?? null,
          liveMomentumNote: a.liveStudy?.momentumNote ?? null,
          projectedTotal:
            a.liveStudy?.projectedTotal ?? a.preMatchStudy?.projectedTotal ?? null,
          decisiveAgentDrivers: decisiveVotes,
        }
      : null,
    outOfSampleTrackRecord: params.ledgerStats ?? null,
    summary: summary
      ? {
          predictor: summary.predictor ?? null,
          seasonSeries: summary.seasonSeriesSummary ?? null,
          lineMovement: summary.lineMovement ?? null,
          teamStats: summary.teamStats?.slice(0, 10) ?? [],
          injuries: summary.injuries?.slice(0, 4) ?? [],
        }
      : null,
  };
}

export function buildPerformanceAiContext(params: {
  scope: "betting_performance" | "calibration_and_agents";
  betMetrics?: BetMetrics;
  clvReport?: ClvReport;
  exposure?: ExposureStatus | null;
  forecastMetrics?: ForecastMetrics;
  liveSummary?: LiveLedgerSummary;
  degradedMarkets?: string[];
  learningState?: AgentLearningState;
  tempScaling?: { eligible: boolean; temperature: number; rawLogLoss: number | null; calibratedLogLoss: number | null };
}): Record<string, unknown> {
  return {
    scope: params.scope,
    betMetrics: params.betMetrics
      ? {
          total: params.betMetrics.total,
          won: params.betMetrics.won,
          lost: params.betMetrics.lost,
          profit: params.betMetrics.profit,
          roi: params.betMetrics.roi,
          hitRate: params.betMetrics.hitRate,
          maxDrawdown: params.betMetrics.maxDrawdown,
        }
      : null,
    clv: params.clvReport
      ? {
          totalWithClv: params.clvReport.totalWithClv,
          averageClv: params.clvReport.averageClv,
          positiveClvRate: params.clvReport.positiveClvRate,
          recent20AvgClv: params.clvReport.recent20.averageClv,
          byGrade: params.clvReport.byGrade.slice(0, 4),
          byMarket: params.clvReport.byMarket.slice(0, 5),
        }
      : null,
    exposure: params.exposure
      ? {
          bankroll: params.exposure.bankroll,
          peakBankroll: params.exposure.peakBankroll,
          drawdownPct: params.exposure.drawdownPct,
          dailyUsedPct: params.exposure.dailyUsedPct,
          weeklyUsedPct: params.exposure.weeklyUsedPct,
          canBet: params.exposure.canBet,
        }
      : null,
    forecastCalibration: params.forecastMetrics
      ? {
          observations: params.forecastMetrics.observations,
          brier: params.forecastMetrics.brier,
          logLoss: params.forecastMetrics.logLoss,
        }
      : null,
    liveCalibration: params.liveSummary
      ? {
          settled: params.liveSummary.settled,
          hitRate: params.liveSummary.hitRate,
          brier: params.liveSummary.brier,
          calibrationGapPp: params.liveSummary.calibrationGapPp,
          degradedCategories: params.liveSummary.degradedCategories,
        }
      : null,
    degradedMarkets: params.degradedMarkets ?? [],
    tempScaling: params.tempScaling ?? null,
    learning: params.learningState
      ? {
          settledCount: params.learningState.settledCount,
          temperature: params.learningState.temperature,
          recentWindowHitRate: params.learningState.recentWindowHitRate,
          recentWindowBrier: params.learningState.recentWindowBrier,
          baselineBrier: params.learningState.baselineBrier,
          recentDeltaBrier: params.learningState.recentDeltaBrier,
          lastLesson: params.learningState.lastLesson,
          liveCategoryBias: Object.values(params.learningState.liveCategoryBias)
            .filter((c) => c.status !== "normal")
            .slice(0, 6),
        }
      : null,
  };
}

export function buildSimulatorAiContext(params: {
  homeXg: number;
  awayXg: number;
  runs: number;
  simResult: SimulationStats | null;
  matchedFixture?: MatchView | null;
}): Record<string, unknown> {
  const f = params.matchedFixture ?? null;
  return {
    parameters: {
      homeXg: params.homeXg,
      awayXg: params.awayXg,
      totalXg: Number((params.homeXg + params.awayXg).toFixed(2)),
      runs: params.runs,
    },
    simulation: params.simResult
      ? {
          simulations: params.simResult.simulations,
          avgHomeGoals: params.simResult.avgHomeGoals,
          avgAwayGoals: params.simResult.avgAwayGoals,
          homeWinPct: params.simResult.homeWinPct,
          drawPct: params.simResult.drawPct,
          awayWinPct: params.simResult.awayWinPct,
          over25Pct: params.simResult.over25Pct,
          bttsPct: params.simResult.bttsPct,
          topExactScores: params.simResult.mostFrequentScores.slice(0, 6),
        }
      : null,
    matchedFixture: f
      ? {
          match: `${f.home} vs ${f.away}`,
          league: f.league,
          kickoff: f.kickoff,
          odds1x2: f.odds,
          modelRaw: f.modelRaw,
          modelSource: f.modelSource,
          historicalMatches: f.historicalMatches,
        }
      : null,
  };
}

export function buildTeamScoutAiContext(params: {
  leagueName: string;
  team: CompetitionTeam;
  season: number;
  officialStanding?: CompetitionStanding;
  recentMetrics: TeamSeasonMetric[];
  sampleMatches: number;
  comparisonTeam?: CompetitionTeam;
  comparisonMetrics?: TeamSeasonMetric[];
  localHistory?: {
    played: number;
    wins: number;
    draws: number;
    losses: number;
    goalsFor: number;
    goalsAgainst: number;
    goalDifference: number;
    points: number;
    goalsForPerMatch: number;
    goalsAgainstPerMatch: number;
    homePlayed: number;
    homeGoalsFor: number;
    homeGoalsAgainst: number;
    awayPlayed: number;
    awayGoalsFor: number;
    awayGoalsAgainst: number;
    recentForm: string[];
  } | null;
}): Record<string, unknown> {
  return {
    competition: params.leagueName,
    season: params.season,
    team: {
      id: params.team.id,
      name: params.team.name,
      location: params.team.location || null,
      officialStats: params.officialStanding?.stats ?? null,
    },
    recentSampleMatches: params.sampleMatches,
    recentMetrics: params.recentMetrics.slice(0, 14).map((m) => ({
      name: m.name,
      category: m.category,
      average: m.average,
      unit: m.unit || "",
      matches: m.matches,
    })),
    comparison: params.comparisonTeam
      ? {
          teamName: params.comparisonTeam.name,
          metrics: (params.comparisonMetrics ?? []).slice(0, 14).map((m) => ({
            name: m.name,
            average: m.average,
            unit: m.unit || "",
            matches: m.matches,
          })),
        }
      : null,
    localHistory: params.localHistory ?? null,
  };
}

export function buildDailyPostMortemAiContext(params: {
  scopeLabel: string;
  phaseFilter: "all" | "pre" | "live";
  report: DailyAgentReport;
  learningState?: AgentLearningState;
  topAgents: AgentPerformanceStat[];
  topSpecialists: MarketSpecialistPerformanceStat[];
  leagueBiases: LeagueMarketBiasStat[];
}): Record<string, unknown> {
  const r = params.report;
  return {
    scopeLabel: params.scopeLabel,
    phaseFilter: params.phaseFilter,
    summary: {
      total: r.total,
      settled: r.settled,
      pending: r.pending,
      won: r.won,
      lost: r.lost,
      preWon: r.preWon,
      preLost: r.preLost,
      liveWon: r.liveWon,
      liveLost: r.liveLost,
      hitRate: r.hitRate,
      brier: r.brier,
      calibrationGapPp: r.calibrationGapPp,
      simulatedProfitUnits: r.simulatedProfitUnits,
      topErrorCause: r.topErrorCause,
      lessonsSummary: r.lessonsSummary.slice(0, 6),
    },
    recentLosses: r.lostItems.slice(0, 8).map((item) => ({
      phase: item.phase,
      match: item.match,
      league: item.league,
      market: item.market,
      selection: item.selection,
      probability: item.probability,
      odds: item.odds ?? null,
      rootCause: item.rootCauseLabel ?? item.rootCause ?? null,
    })),
    recentWins: r.wonItems.slice(0, 6).map((item) => ({
      phase: item.phase,
      match: item.match,
      market: item.market,
      selection: item.selection,
      probability: item.probability,
      odds: item.odds ?? null,
    })),
    learning: params.learningState
      ? {
          settledCount: params.learningState.settledCount,
          temperature: params.learningState.temperature,
          temperatureActive: params.learningState.temperatureActive,
          recentWindowHitRate: params.learningState.recentWindowHitRate,
          recentWindowBrier: params.learningState.recentWindowBrier,
          baselineBrier: params.learningState.baselineBrier,
          recentDeltaBrier: params.learningState.recentDeltaBrier,
          lastLesson: params.learningState.lastLesson,
          liveCategoryBias: Object.values(params.learningState.liveCategoryBias).slice(0, 6),
        }
      : null,
    topAgents: params.topAgents.slice(0, 10).map((a) => ({
      agent: a.agent,
      phase: a.phase,
      resolved: a.resolved,
      hitRate: a.hitRate,
      brier: a.brier,
      learnedWeight: a.learnedWeight,
      status: a.status,
    })),
    topSpecialists: params.topSpecialists.slice(0, 8).map((s) => ({
      specialist: s.specialist,
      market: s.market,
      league: s.league,
      resolved: s.resolved,
      hitRate: s.hitRate,
      brier: s.brier,
      status: s.status,
    })),
    leagueBiases: params.leagueBiases.slice(0, 6).map((b) => ({
      league: b.league,
      market: b.market,
      resolved: b.resolved,
      calibrationGapPp: b.calibrationGapPp,
      status: b.status,
    })),
  };
}

export function buildSlotsAiContext(params: {
  strategy: SlotRankingStrategy;
  betPerSpin: number;
  sessionBudget: number;
  anteBetActive: boolean;
  spinCadenceSeconds: number;
  selectedSlot: SlotEntry;
  selectedEffectiveRtp: number;
  selectedMetrics: SlotProbabilityBreakdown;
  selectedRisk: SlotSessionRiskMetrics;
  selectedForecast?: SlotBonusForecast;
  selectedFidelity?: SlotFidelityAudit;
  selectedSession: SlotSessionStats | null;
  topRanked: Array<{
    rank: number;
    name: string;
    provider: string;
    rtp: number;
    score: number;
    perSpinProbability: number;
    budgetBonusProb: number;
    volatility: string;
  }>;
  councilCertaintyPct: number;
}): Record<string, unknown> {
  return {
    regime: "Betclic PT · Slots reguladas SRIJ (RNG independente certificado por spin)",
    strategy: params.strategy,
    sessionConfig: {
      betPerSpinEur: params.betPerSpin,
      sessionBudgetEur: params.sessionBudget,
      anteBetActive: params.anteBetActive,
      spinCadenceSeconds: params.spinCadenceSeconds,
    },
    selectedSlot: {
      name: params.selectedSlot.name,
      provider: params.selectedSlot.provider,
      volatility: params.selectedSlot.volatility,
      effectiveRtpPct: params.selectedEffectiveRtp,
      maxWinMultiplier: params.selectedSlot.maxWinMultiplier,
      bonusKind: params.selectedSlot.bonusKind,
      perSpinBonusProb: params.selectedMetrics.perSpinProbability,
      meanSpinsPerBonus: Math.round(params.selectedMetrics.effectiveMeanSpins),
      budgetBonusWithBaseProb: params.selectedMetrics.budgetBonusWithBaseProbability,
      certaintyScore: params.selectedMetrics.certaintyScore,
      certaintyLabel: params.selectedMetrics.certaintyLabel,
      forecast: params.selectedForecast
        ? {
            bestWindowClockLisbon: params.selectedForecast.eta.bestWindowClockLabel,
            meanEtaClockLisbon: params.selectedForecast.eta.meanEtaClock,
            p90EtaClockLisbon: params.selectedForecast.eta.p90EtaClock,
            cycleStatus: params.selectedForecast.cycle.statusLabel,
            cycleProgressPct: params.selectedForecast.cycle.cycleProgressPct,
            spinsRemainingToMean: params.selectedForecast.cycle.spinsRemainingToMean,
            expectedBonusesInBudget: params.selectedForecast.quantity.expectedBonusesInBudget,
            likelyBonusesRange: params.selectedForecast.quantity.likelyBonusesRangeLabel,
            probAtLeast2Bonuses: params.selectedForecast.quantity.probAtLeast2Bonuses,
            estimatedBonusAvgMult: params.selectedForecast.quantity.estimatedBonusAvgMult,
          }
        : null,
      riskMetrics: {
        probHitBonusBeforeBust: params.selectedRisk.probHitBonusBeforeBust,
        riskOfRuin20SpinsPct: params.selectedRisk.riskOfRuin20SpinsPct,
        riskOfRuinSessionPct: params.selectedRisk.riskOfRuinSessionPct,
        maxSafeBetPerSpinEur: params.selectedRisk.maxSafeBetPerSpinEur,
        recommendedStopLossEur: params.selectedRisk.recommendedStopLossEur,
        recommendedTakeProfitEur: params.selectedRisk.recommendedTakeProfitEur,
        bankrollHealthLabel: params.selectedRisk.bankrollHealthLabel,
      },
      fidelity: params.selectedFidelity
        ? {
            fidelityScore: params.selectedFidelity.fidelityScore,
            fidelityTier: params.selectedFidelity.fidelityTier,
            dataSource: params.selectedFidelity.dataSourceLabel,
            rtpConfirmed: params.selectedFidelity.rtpConfirmed,
            rtpStatus: params.selectedFidelity.rtpStatusLabel,
            meanSpinsRange95: `${params.selectedFidelity.meanSpinsConfidenceLow}-${params.selectedFidelity.meanSpinsConfidenceHigh}`,
            minPossibleRtp: params.selectedFidelity.minPossibleRtp,
            maxPossibleRtp: params.selectedFidelity.maxPossibleRtp,
            worstCaseHourlyLossEur: params.selectedFidelity.worstCaseHourlyLossEur,
            truthStatement: params.selectedFidelity.truthStatement,
          }
        : null,
      loggedSession: params.selectedSession
        ? {
            spins: params.selectedSession.spins,
            bonuses: params.selectedSession.bonuses,
            spinsSinceLastBonus: params.selectedSession.spinsSinceLastBonus,
            totalWageredEur: params.selectedSession.totalWagered,
            totalBonusReturnedEur: params.selectedSession.totalBonusReturned,
          }
        : null,
    },
    councilCertaintyPct: params.councilCertaintyPct,
    topRanked: params.topRanked.slice(0, 5),
  };
}


