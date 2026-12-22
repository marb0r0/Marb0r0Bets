import { type LiveForecast, type LiveTelemetrySnapshot, type MatchDetail, type MatchView } from "./football.ts";
import { AGENT_PHASES, AGENT_REGISTRY, type AgentPhase } from "./agents.ts";
import { buildFamilyReliabilityMap } from "./agent-family-stats.ts";
import { loadAgentLearningState, type AgentLearningState } from "./agent-learning.ts";
import { type MatchAgentContext, type PreMatchMarketOpportunity, type PreMatchMultiMarketStudy, type MatchAgentReport, type PhaseOperationalStatus, type LiveMarketOpportunity, type LiveMatchAgentReport } from "./agent-types.ts";
import { runLiveMatchAgents } from "./agent-live.ts";

export type { AgentFinding, MarketSpecialistFinding, AgentCoordinatorDiagnostics, ValueBetCandidate, FormMomentum, ReliabilityBreakdown, AgentConsensusVote, AgentConsensusSummary, MatchBetRecommendation, MatchAgentContext, CalibrationSnapshot, AgentTrustDiagnostics, PreMatchMarketCategory, PreMatchMarketOpportunity, PreMatchMultiMarketStudy, MatchAgentReport, PhaseOperationalStatus, LiveReliabilityBreakdown, LiveSupervisorDecision, LiveMarketCategory, LiveMarketOpportunity, LiveMatchStudy, LiveMatchAgentReport } from "./agent-types.ts";
export { analyzeForm, runMatchAgents, runAgentsForBoard } from "./agent-prematch.ts";
export type { RunMatchAgentsOptions } from "./agent-prematch.ts";
export { resetAgentContextCacheForTests, loadMatchAgentContext } from "./match-context.ts";
export { runLiveMatchAgents } from "./agent-live.ts";
export type { LiveAgentOptions } from "./agent-live.ts";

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
