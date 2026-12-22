import { isAdmin } from "../lib/role";
import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Award,
  BrainCircuit,
  CheckCircle2,
  Crosshair,
  Database,
  Gauge,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  Ticket,
  Users,
} from "lucide-react";
import {
  COMPETITIONS,
  type Board,
  type LiveTelemetrySnapshot,
  type MatchDetail,
  type MatchView,
  type ValueRow,
} from "../lib/football";
import { buildDecisionScan } from "../lib/decision-engine";
import {
  rankTopLiveOpportunities,
  rankTopPreMatchMultiMarketOpportunities,
  runAgentsForBoard,
  runLiveMatchAgents,
  type MatchAgentContext,
} from "../lib/agent-engine";
import { RUNTIME_PREGAME_COUNT } from "../lib/agents";
import {
  buildCalibrationSnapshot,
  getLeagueMarketCalibrationMetrics,
  getMarketDegradationAlerts,
  getMarketRecoveryStatuses,
} from "../lib/calibration";
import {
  buildDailyAgentReports,
  type AgentLearningState,
  type DailyAgentPredictionRecord,
} from "../lib/agent-learning";
import type { PrecisionMetaConsensus } from "../lib/autonomous-agents";
import { superviseForecast } from "../lib/supervisor";
import { buildDailyBriefingAiContext } from "../lib/ai-copilot";
import { buildHighAccuracyCorePicks } from "../lib/high-accuracy";
import { HIT_RATE_NOTE } from "../lib/market-calibration";
import { MODEL_EVIDENCE } from "../lib/model-evidence";
import { selectOverviewSpotlight } from "../lib/overview-spotlight";
import {
  synthesizeLiveCouncil,
  synthesizePreMatchCouncil,
  type SuperiorAgentSynthesis,
} from "../lib/agent-intelligence";
import type { ClosingLineItem } from "../lib/server-sync";
import {
  BETCLIC_PT_SLOTS,
  formatSlotProbabilityPct,
  loadSlotFavorites,
  loadSlotRtpOverrides,
  loadSlotSessions,
  reclockSlotBonusForecast,
} from "../lib/betclic-slots";
import { evaluateSlotAgentCouncil } from "../lib/slot-agents";
import AICopilotCard from "./AICopilotCard";
import LiveValueCalculator from "./LiveValueCalculator";
import { MatchCard } from "./MatchCenter";
import { pct, type ForecastRecord, type Page, type SlipPick } from "../types";

type DeskTab = "verdicts" | "live" | "consensus75" | "multimarket" | "core";

type Props = {
  board: Board | null;
  matches: MatchView[];
  opportunities: ValueRow[];
  highlightedTeams: Record<string, string>;
  loading: boolean;
  refreshing: boolean;
  statusLabel: string;
  historyCount: number;
  historyBootstrapping: boolean;
  onBootstrapHistory: () => void;
  historyDetailSyncing: boolean;
  historyDetailStatus: string;
  onSyncHistoricalStats: () => void;
  agentContexts: Record<string, MatchAgentContext | null>;
  liveDetails?: Record<string, MatchDetail>;
  livePrevTelemetry?: Record<string, LiveTelemetrySnapshot>;
  degradedLiveCategories?: string[];
  closingLines?: Record<string, ClosingLineItem>;
  forecastRecords: ForecastRecord[];
  agentAuditRecords?: DailyAgentPredictionRecord[];
  agentLearningState?: AgentLearningState;
  agentBatchBusy: boolean;
  onEnrichTopMatches: () => void;
  slip: SlipPick[];
  togglePick: (pick: SlipPick) => void;
  refresh: () => void;
  setPage: (page: Page) => void;
  onOpenDailyReport?: () => void;
  onInspectMatch?: (matchId: string) => void;
};

export default function OverviewPage({
  board,
  matches,
  opportunities,
  highlightedTeams,
  loading,
  refreshing,
  statusLabel,
  historyCount,
  historyBootstrapping,
  onBootstrapHistory,
  historyDetailSyncing,
  historyDetailStatus,
  onSyncHistoricalStats,
  agentContexts,
  liveDetails,
  livePrevTelemetry,
  degradedLiveCategories,
  closingLines,
  forecastRecords,
  agentAuditRecords = [],
  agentLearningState,
  agentBatchBusy,
  onEnrichTopMatches,
  slip,
  togglePick,
  refresh,
  setPage,
  onOpenDailyReport,
  onInspectMatch,
}: Props) {
  const liveMatches = useMemo(() => matches.filter((m) => m.phase === "in"), [matches]);
  const liveCount = liveMatches.length;
  const pricedCount = matches.filter((m) => Boolean(m.odds)).length;
  const preMatches = matches.filter((m) => m.phase === "pre");
  const historicalModelCount = preMatches.filter(
    (m) => m.modelSource === "historical-strength"
  ).length;
  const scan = useMemo(
    () =>
      buildDecisionScan(matches, {
        feedStatus: board?.feedStatus,
        generatedAt: board?.generatedAt,
      }),
    [matches, board?.feedStatus, board?.generatedAt]
  );

  const liveReportById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof runLiveMatchAgents>>();
    for (const m of liveMatches) {
      map.set(
        m.id,
        runLiveMatchAgents(
          m,
          liveDetails?.[m.id] ?? null,
          agentContexts[m.id] ?? null,
          undefined,
          {
            previousTelemetry: livePrevTelemetry?.[m.id] ?? null,
            degradedLiveCategories,
            learningState: agentLearningState,
          }
        )
      );
    }
    return map;
  }, [liveMatches, liveDetails, agentContexts, livePrevTelemetry, degradedLiveCategories, agentLearningState]);

  const topLiveOpportunities = useMemo(
    () =>
      rankTopLiveOpportunities(matches, liveDetails ?? {}, agentContexts, {
        previousTelemetryByMatch: livePrevTelemetry,
        degradedLiveCategories,
        learningState: agentLearningState,
        minReliability: 52,
        limit: 5,
      }),
    [matches, liveDetails, agentContexts, livePrevTelemetry, degradedLiveCategories, agentLearningState]
  );

  const degradationAlerts = useMemo(
    () => getMarketDegradationAlerts(forecastRecords, { windowSize: 30, minimumSample: 20 }),
    [forecastRecords]
  );
  const leagueMarketMetrics = useMemo(
    () => getLeagueMarketCalibrationMetrics(forecastRecords, 30),
    [forecastRecords]
  );
  const recoveryStatuses = useMemo(
    () => getMarketRecoveryStatuses(forecastRecords, { windowSize: 30, minimumSample: 20 }),
    [forecastRecords]
  );
  const calibrationSnapshot = useMemo(
    () => buildCalibrationSnapshot(forecastRecords),
    [forecastRecords]
  );

  const agentDecisions = useMemo(() => {
    const reports = runAgentsForBoard(matches, agentContexts, calibrationSnapshot, {
      liveDetails,
      learningState: agentLearningState,
    });
    const matchById = new Map(matches.map((m) => [m.id, m]));
    return reports.map((report) => {
      const supervisor = superviseForecast({
        match: report.match,
        forecast: report.probabilities,
        marketFair:
          report.market.fairHome !== null &&
          report.market.fairDraw !== null &&
          report.market.fairAway !== null
            ? {
                home: report.market.fairHome,
                draw: report.market.fairDraw,
                away: report.market.fairAway,
              }
            : null,
        dataQuality: report.blockingFlags,
        marketMetrics: leagueMarketMetrics.filter((m) => m.league === report.league),
        degradedMarkets: [
          ...new Set([
            ...degradationAlerts
              .filter((a) => a.league === report.league && a.degraded)
              .map((a) => a.market),
            ...recoveryStatuses
              .filter((s) => s.league === report.league && s.status === "recovering")
              .map((s) => s.market),
          ]),
        ],
      });
      return { report, supervisor, match: matchById.get(report.matchId) };
    });
  }, [matches, agentContexts, calibrationSnapshot, liveDetails, agentLearningState, leagueMarketMetrics, degradationAlerts, recoveryStatuses]);

  const consensus75Verdicts = useMemo(
    () =>
      agentDecisions
        .filter((x) => x.report.agentConsensus.meetsThreshold75)
        .sort(
          (a, b) =>
            b.report.agentConsensus.consensusPct - a.report.agentConsensus.consensusPct ||
            b.report.reliabilityScore - a.report.reliabilityScore
        ),
    [agentDecisions]
  );

  const [slotSyncTick, setSlotSyncTick] = useState(0);
  const [slotNowMs, setSlotNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (typeof window === "undefined") return;
    const bump = () => setSlotSyncTick((t) => t + 1);
    window.addEventListener("marb0ro:hydrated", bump);
    window.addEventListener("marb0ro:state-updated", bump);
    const timer = window.setInterval(() => setSlotNowMs(Date.now()), 15_000);
    return () => {
      window.removeEventListener("marb0ro:hydrated", bump);
      window.removeEventListener("marb0ro:state-updated", bump);
      window.clearInterval(timer);
    };
  }, []);

  const slotCouncil = useMemo(
    () =>
      evaluateSlotAgentCouncil(BETCLIC_PT_SLOTS, {
        strategy: "balanced",
        betPerSpin: 0.4,
        sessionBudget: 20,
        nowMs: slotNowMs,
        rtpOverrides:
          typeof window === "undefined" ? {} : loadSlotRtpOverrides(window.localStorage),
        sessions:
          typeof window === "undefined" ? {} : loadSlotSessions(window.localStorage),
        favorites:
          typeof window === "undefined" ? [] : loadSlotFavorites(window.localStorage),
      }),
    [slotSyncTick, slotNowMs]
  );

  const slotTopForecast = useMemo(
    () =>
      slotCouncil.topPick
        ? reclockSlotBonusForecast(slotCouncil.topPick.forecast, slotNowMs)
        : null,
    [slotCouncil.topPick, slotNowMs]
  );

  const topPreMatchOpportunities = useMemo(
    () =>
      rankTopPreMatchMultiMarketOpportunities(
        agentDecisions.map((x) => x.report),
        matches,
        {
          minReliability: 52,
          limit: 6,
        }
      ),
    [agentDecisions, matches]
  );

  const actionableVerdicts = useMemo(
    () =>
      agentDecisions
        .filter(
          (x) =>
            x.supervisor.decision !== "abster" &&
            (x.report.recommendation.action === "apostar" ||
              x.report.recommendation.action === "apoio_principal")
        )
        .sort((a, b) => {
          const rankA = a.report.recommendation.action === "apostar" ? 0 : 1;
          const rankB = b.report.recommendation.action === "apostar" ? 0 : 1;
          if (rankA !== rankB) return rankA - rankB;
          const evA = a.report.recommendation.expectedValue ?? 0;
          const evB = b.report.recommendation.expectedValue ?? 0;
          if (rankA === 0 && Math.abs(evB - evA) > 0.002) return evB - evA;
          return b.report.reliabilityScore - a.report.reliabilityScore;
        })
        .slice(0, 6),
    [agentDecisions]
  );

  const confluenceRanking = useMemo(
    () =>
      matches
        .filter((m) => m.phase === "pre" && Boolean(m.consensus))
        .sort((a, b) => {
          const ca = a.consensus!;
          const cb = b.consensus!;
          if (ca.highConfluence !== cb.highConfluence) return ca.highConfluence ? -1 : 1;
          return cb.topProbability * cb.marketAgreement - ca.topProbability * ca.marketAgreement;
        })
        .slice(0, 5),
    [matches]
  );

  const matchById = useMemo(() => new Map(matches.map((m) => [m.id, m])), [matches]);

  const { consensusMap, precisionMetaByMatch } = useMemo(() => {
    const map: Record<string, number> = {};
    const precision: Record<string, PrecisionMetaConsensus> = {};
    for (const d of agentDecisions) {
      map[d.report.matchId] = d.report.agentConsensus.consensusPct / 100;
      if (d.report.precisionMeta) {
        precision[d.report.matchId] = d.report.precisionMeta;
      }
    }
    return { consensusMap: map, precisionMetaByMatch: precision };
  }, [agentDecisions]);

  const councilById = useMemo(() => {
    const map = new Map<string, SuperiorAgentSynthesis>();
    for (const d of agentDecisions) {
      if (d.match && d.match.phase !== "in") {
        map.set(
          d.report.matchId,
          synthesizePreMatchCouncil(d.match, d.report, agentContexts[d.report.matchId] ?? null)
        );
      }
    }
    for (const m of liveMatches) {
      const lr = liveReportById.get(m.id);
      if (lr) map.set(m.id, synthesizeLiveCouncil(m, lr));
    }
    return map;
  }, [agentDecisions, liveMatches, liveReportById, agentContexts]);

  const reportsByMatchId = useMemo(
    () => Object.fromEntries(agentDecisions.map((d) => [d.report.matchId, d.report])),
    [agentDecisions]
  );

  const highAccuracyScan = useMemo(
    () =>
      buildHighAccuracyCorePicks(matches, {
        records: forecastRecords,
        agentContexts,
        closingLines,
        consensusMap,
        precisionMetaByMatch,
        reportsByMatchId,
        learningState: agentLearningState,
        minProbability: 0.74,
        minHistoricalMatches: 20,
        maxPerMatch: 1,
      }),
    [matches, forecastRecords, agentContexts, closingLines, consensusMap, precisionMetaByMatch, reportsByMatchId, agentLearningState]
  );

  const featuredMatches = useMemo(() => {
    const live = matches.filter((m) => m.phase === "in");
    const confluence = matches.filter(
      (m) => m.phase === "pre" && m.consensus?.highConfluence
    );
    const preWithOdds = matches.filter(
      (m) => m.phase === "pre" && m.odds && !m.consensus?.highConfluence
    );
    const rest = matches.filter((m) => m.phase !== "in" && !(m.phase === "pre" && m.odds));
    return [...live, ...confluence, ...preWithOdds, ...rest].slice(0, 4);
  }, [matches]);

  const lastUpdate = board?.generatedAt
    ? new Date(board.generatedAt).toLocaleTimeString("pt-PT", { timeZone: "Europe/Lisbon",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

  const latestDailyReport = useMemo(() => {
    const reports = buildDailyAgentReports(agentAuditRecords);
    return reports.find((r) => r.settled > 0) ?? reports[0] ?? null;
  }, [agentAuditRecords]);

  const spotlight = useMemo(
    () =>
      selectOverviewSpotlight({
        topLive: topLiveOpportunities,
        actionableVerdicts,
        consensus75: consensus75Verdicts,
        topPreMultiMarket: topPreMatchOpportunities,
      }),
    [topLiveOpportunities, actionableVerdicts, consensus75Verdicts, topPreMatchOpportunities]
  );
  const spotlightCouncil = spotlight ? councilById.get(spotlight.matchId) ?? null : null;
  const spotlightPrecision = spotlight ? precisionMetaByMatch[spotlight.matchId] ?? null : null;

  const [coreEliteOnly, setCoreEliteOnly] = useState(false);
  const [deskTab, setDeskTab] = useState<DeskTab>("verdicts");
  const [userPickedDeskTab, setUserPickedDeskTab] = useState(false);

  useEffect(() => {
    if (userPickedDeskTab) return;
    if (liveCount > 0 && topLiveOpportunities.length > 0 && actionableVerdicts.length === 0) {
      setDeskTab("live");
    } else if (actionableVerdicts.length > 0) {
      setDeskTab("verdicts");
    } else if (liveCount > 0) {
      setDeskTab("live");
    } else if (consensus75Verdicts.length > 0) {
      setDeskTab("consensus75");
    } else if (topPreMatchOpportunities.length > 0) {
      setDeskTab("multimarket");
    } else if (highAccuracyScan.picks.length > 0) {
      setDeskTab("core");
    }
  }, [
    userPickedDeskTab,
    liveCount,
    topLiveOpportunities.length,
    actionableVerdicts.length,
    consensus75Verdicts.length,
    topPreMatchOpportunities.length,
    highAccuracyScan.picks.length,
  ]);

  const selectDeskTab = (next: DeskTab) => {
    setUserPickedDeskTab(true);
    setDeskTab(next);
  };

  const spotlightInSlip = Boolean(
    spotlight?.slipCandidate && slip.some((s) => s.id === spotlight.slipCandidate!.id)
  );
  const directValueBetCount = actionableVerdicts.filter(
    (x) => x.report.recommendation.action === "apostar"
  ).length;
  const highConfluenceCount = confluenceRanking.filter(
    (m) => m.consensus?.highConfluence
  ).length;

  return (
    <div className="stack-lg">
      {/* 1. Executive Hero + Primary Conviction Spotlight */}
      <section className="hero-banner">
        <div className="hero-main">
          <div className="kicker-text">
            Terminal Quantitativo ·{" "}
            {new Date().toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon",
              weekday: "long",
              day: "2-digit",
              month: "long",
            })}
          </div>
          <h2>Jogos, probabilidades e preços num só lugar.</h2>
          <p>
            Cruza Dixon–Coles, consenso sem margem e {RUNTIME_PREGAME_COUNT} agentes em tempo real para isolar apenas o essencial.
          </p>
          <div className="hero-actions">
            <button
              type="button"
              className="primary-btn"
              onClick={() => setPage("Jogos e mercados")}
            >
              Explorar jogos <ArrowRight size={15} />
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => setPage("Scanner e simulador")}
            >
              <Target size={15} /> Abrir Scanner
            </button>
            <button
              type="button"
              className="ghost-btn"
              onClick={refresh}
              disabled={refreshing}
              title="Atualizar feed ESPN"
            >
              <RefreshCw size={14} className={refreshing ? "spin" : ""} />
              {refreshing ? "A atualizar…" : lastUpdate}
            </button>
          </div>
          <details className="hero-data-tools">
            <summary>
              <Database size={13} /> Ferramentas de sincronização de dados
            </summary>
            <div className="hero-data-tools-row">
              <button
                type="button"
                className="secondary-btn"
                onClick={onBootstrapHistory}
                disabled={historyBootstrapping || historyDetailSyncing || !matches.length}
              >
                <Database size={14} className={historyBootstrapping ? "spin" : ""} />
                {historyBootstrapping ? "A sincronizar…" : "Sincronizar ligas"}
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={onSyncHistoricalStats}
                disabled={historyDetailSyncing || historyBootstrapping || !matches.length}
              >
                <Database size={14} className={historyDetailSyncing ? "spin" : ""} />
                {historyDetailSyncing ? "A sincronizar stats…" : "Cantos, remates e cartões"}
              </button>
            </div>
          </details>
          {historyDetailStatus && (
            <p className="muted-label mt-md" role="status">
              {historyDetailStatus}
            </p>
          )}
        </div>

        {spotlight ? (
          <div className="hero-spotlight">
            <div className="hero-summary-head">
              <span className="spotlight-tag mono-num">
                <Award size={12} /> {spotlight.tag}
              </span>
              <span className="muted-label mono-num">
                {spotlight.league} · {spotlight.kickoffOrClock}
              </span>
            </div>

            <div className="spotlight-match-block">
              <strong>{spotlight.matchLabel}</strong>
              <span className="spotlight-pick-line">{spotlight.headline}</span>
              <p className="spotlight-thesis">{spotlight.thesis}</p>
            </div>

            <div className="spotlight-metrics mono-num">
              <div>
                <span>Prob. modelo</span>
                <strong className="text-positive">{pct(spotlight.probability)}</strong>
              </div>
              <div>
                <span>{spotlight.odds !== null ? "Odd / Justa" : "Odd justa"}</span>
                <strong>
                  {spotlight.odds !== null
                    ? `${spotlight.odds.toFixed(2)}${spotlight.fairOdds ? ` / @${spotlight.fairOdds.toFixed(2)}` : ""}`
                    : spotlight.fairOdds
                      ? `@${spotlight.fairOdds.toFixed(2)}`
                      : "—"}
                </strong>
              </div>
              <div>
                <span>{spotlight.ev !== null ? "EV teórico" : "Fiabilidade"}</span>
                <strong className={MODEL_EVIDENCE.validated && spotlight.ev !== null && spotlight.ev >= 0.02 ? "text-positive" : ""}>
                  {spotlight.ev !== null
                    ? `${spotlight.ev >= 0 ? "+" : ""}${(spotlight.ev * 100).toFixed(1)}%`
                    : `${spotlight.reliabilityScore}/100`}
                </strong>
              </div>
            </div>

            {spotlightCouncil && (
              <div className="spotlight-certainty-line mono-num">
                <span className={spotlightCouncil.certaintyVerdict === "Alta Certeza" ? "text-positive" : "text-info"}>
                  {spotlightCouncil.convictionTier} · {spotlightCouncil.certaintyVerdict}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {spotlightCouncil.certaintyGatesPassed}/{spotlightCouncil.certaintyGatesTotal} portões
                </span>
                <span aria-hidden="true">·</span>
                <span>Piso ≥{pct(spotlightCouncil.certaintyFloorProb)}</span>
                {spotlightPrecision && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className={spotlightPrecision.tier === "Bloqueado" ? "text-danger" : undefined}>
                      {spotlightPrecision.tier}
                    </span>
                  </>
                )}
              </div>
            )}

            <div className="card-foot-actions">
              {onInspectMatch && (
                <button
                  type="button"
                  className="secondary-btn xray-trigger-btn"
                  onClick={() => onInspectMatch(spotlight.matchId)}
                >
                  <Crosshair size={13} /> Abrir Raio-X
                </button>
              )}
              {spotlight.slipCandidate && (
                <button
                  type="button"
                  className={spotlightInSlip ? "secondary-btn xray-trigger-btn" : "primary-btn xray-trigger-btn"}
                  onClick={() => togglePick(spotlight.slipCandidate!)}
                >
                  <Ticket size={13} />
                  {spotlightInSlip
                    ? "No Boletim"
                    : `Boletim @${spotlight.slipCandidate.odds.toFixed(2)}`}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="hero-summary">
            <div className="hero-summary-head">
              <span className="muted-label">Estado do feed e base histórica</span>
              <span className="muted-label mono-num">{statusLabel}</span>
            </div>
            <div className="hero-summary-stats">
              <div>
                <strong>{loading ? "—" : matches.length}</strong>
                <span>Jogos carregados</span>
              </div>
              <div>
                <strong>{loading ? "—" : `${historicalModelCount}/${preMatches.length}`}</strong>
                <span>Com força histórica</span>
              </div>
              <div>
                <strong>{historyCount.toLocaleString("pt-PT")}</strong>
                <span>Jogos no histórico</span>
              </div>
            </div>
            <div className="hero-summary-meta">
              <span>{COMPETITIONS.length} competições ativas</span>
              <span aria-hidden="true">·</span>
              <span>{pricedCount} com odds 1X2</span>
              <span aria-hidden="true">·</span>
              <span>Atualizado {lastUpdate}</span>
            </div>
          </div>
        )}
      </section>

      {/* 2. High-Signal 4-Column Executive KPI Strip */}
      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Calendário &amp; Direto</span>
            <Activity size={16} />
          </div>
          <strong>{loading ? "—" : matches.length}</strong>
          <small className="mono-num">
            {liveCount > 0 ? `${liveCount} em direto agora` : `${preMatches.length} por começar`}
          </small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Cobertura Dixon–Coles</span>
            <Database size={16} />
          </div>
          <strong>{loading ? "—" : `${historicalModelCount}/${preMatches.length}`}</strong>
          <small className="mono-num">{historyCount.toLocaleString("pt-PT")} jogos no arquivo</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Odds 1X2 &amp; Confluência</span>
            <Target size={16} />
          </div>
          <strong>{loading ? "—" : pricedCount}</strong>
          <small className="mono-num">{highConfluenceCount} em alta confluência</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Sinais Core &amp; +EV</span>
            <Gauge size={16} />
          </div>
          <strong className="mono-num">
            {highAccuracyScan.picks.length} · {directValueBetCount}
          </strong>
          <small className="mono-num">
            {highAccuracyScan.eliteCount} Elite ≥80% · {consensus75Verdicts.length} com acordo &gt;75%
          </small>
        </div>
      </section>

      {/* 3. Unified Interactive Decision Desk */}
      <section className="panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Mesa de decisão · {RUNTIME_PREGAME_COUNT} agentes</span>
            <h3>Oportunidades do dia</h3>
            <p>
              Apenas os sinais filtrados por valor, consenso e precisão.
            </p>
          </div>
          <div className="toolbar-actions">
            <button
              type="button"
              className="secondary-btn"
              onClick={onEnrichTopMatches}
              disabled={agentBatchBusy || !preMatches.length}
            >
              <Sparkles size={14} className={agentBatchBusy ? "spin" : ""} />
              {agentBatchBusy ? "A aprofundar ESPN…" : "Contexto ESPN"}
            </button>
            {isAdmin() && <button type="button" className="link-btn" onClick={() => setPage("Modelos e auditoria")}>
              Auditoria completa <ArrowRight size={15} />
            </button>}
          </div>
        </div>

        <div className="segmented-tabs" role="tablist" aria-label="Separadores da mesa de decisão">
          <button
            type="button"
            role="tab"
            aria-selected={deskTab === "verdicts"}
            className={deskTab === "verdicts" ? "seg-tab active" : "seg-tab"}
            onClick={() => selectDeskTab("verdicts")}
          >
            Veredictos &amp; +EV <span className="tab-num">{actionableVerdicts.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={deskTab === "live"}
            className={deskTab === "live" ? "seg-tab active" : "seg-tab"}
            onClick={() => selectDeskTab("live")}
          >
            Em Direto <span className="tab-num">{liveCount}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={deskTab === "consensus75"}
            className={deskTab === "consensus75" ? "seg-tab active" : "seg-tab"}
            onClick={() => selectDeskTab("consensus75")}
          >
            Acordo dos agentes &gt;75% <span className="tab-num">{consensus75Verdicts.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={deskTab === "multimarket"}
            className={deskTab === "multimarket" ? "seg-tab active" : "seg-tab"}
            onClick={() => selectDeskTab("multimarket")}
          >
            Multi-Mercado Top <span className="tab-num">{topPreMatchOpportunities.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={deskTab === "core"}
            className={deskTab === "core" ? "seg-tab active" : "seg-tab"}
            onClick={() => selectDeskTab("core")}
          >
            Core ≥74% <span className="tab-num">{highAccuracyScan.picks.length}</span>
          </button>
        </div>

        {/* Tab 1: Veredictos & +EV */}
        {deskTab === "verdicts" && (
          loading && !preMatches.length ? (
            <OverviewSkeletonGrid count={2} />
          ) : !preMatches.length ? (
            <div className="empty-box">
              Não há jogos por iniciar nesta data; o veredicto pré-jogo aguarda novos encontros.
            </div>
          ) : actionableVerdicts.length === 0 ? (
            <div className="notice-box">
              <ShieldCheck size={16} />
              <span>
                Sem apostas 1X2 diretas recomendadas neste momento ({preMatches.length} jogos analisados · {pricedCount} com odds). Consulta os separadores &ldquo;Multi-Mercado Top&rdquo;, &ldquo;Consenso &gt;75%&rdquo; ou &ldquo;Core ≥74%&rdquo; para oportunidades alternativas.
              </span>
            </div>
          ) : (
            <div className="verdict-cards-grid">
              {actionableVerdicts.map(({ report, supervisor, match }) => {
                const rec = report.recommendation;
                const isValueBet = rec.action === "apostar";
                const canAddToSlip = Boolean(
                  match && rec.targetOutcome && rec.targetPick && rec.targetSelection && rec.targetOdds
                );
                const pickId = canAddToSlip ? `${match!.id}:${rec.targetOutcome}` : "";
                const inSlip = canAddToSlip && slip.some((s) => s.id === pickId);

                return (
                  <article
                    key={`verdict-${report.matchId}`}
                    className={isValueBet ? "verdict-card is-value" : "verdict-card"}
                  >
                    <div className="verdict-card-head">
                      <div>
                        <span className="muted-label">
                          {report.league} · {new Date(report.kickoff).toLocaleTimeString("pt-PT", { timeZone: "Europe/Lisbon", hour: "2-digit", minute: "2-digit" })}
                          {report.enriched ? " · ESPN Summary" : ""}
                        </span>
                        <h4>{report.match}</h4>
                      </div>
                      <span className={isValueBet ? "verdict-action-tag is-bet" : "verdict-action-tag is-support"}>
                        {isValueBet ? "Aposta +EV" : "Apoio principal"}
                      </span>
                    </div>

                    <div className="verdict-headline">{rec.headline}</div>

                    <div className="verdict-metrics mono-num">
                      <div>
                        <span>Odd</span>
                        <strong>{rec.targetOdds !== null ? rec.targetOdds.toFixed(2) : "—"}</strong>
                      </div>
                      <div>
                        <span>Modelo</span>
                        <strong>{rec.modelProbability !== null ? pct(rec.modelProbability) : "—"}</strong>
                      </div>
                      <div>
                        <span>Consenso</span>
                        <strong>{rec.consensusProbability !== null ? pct(rec.consensusProbability) : "—"}</strong>
                      </div>
                      <div>
                        <span>EV / Edge</span>
                        <strong className={rec.expectedValue !== null && rec.expectedValue >= 0.02 ? "text-positive" : ""}>
                          {rec.expectedValue !== null
                            ? `${rec.expectedValue >= 0 ? "+" : ""}${(rec.expectedValue * 100).toFixed(1)}%`
                            : "—"}
                        </strong>
                      </div>
                      <div>
                        <span>Stake sug.</span>
                        <strong>
                          {rec.stakePct > 0
                            ? `${Math.min(rec.stakePct, supervisor.recommendedMaxStakePct).toFixed(1)}%`
                            : "Observar / 1X"}
                        </strong>
                      </div>
                      <div>
                        <span>Fiabilidade</span>
                        <strong>{report.reliabilityScore}/100</strong>
                      </div>
                    </div>

                    <ul className="verdict-reasons">
                      {rec.reasons.map((reason, idx) => (
                        <li key={idx}>
                          <CheckCircle2 size={14} className="text-positive" />
                          <span>{reason}</span>
                        </li>
                      ))}
                    </ul>

                    {(rec.caution || supervisor.decision === "observar") && (
                      <div className="verdict-caution">
                        <AlertTriangle size={14} className="text-warning" />
                        <span>
                          {rec.caution ? `${rec.caution} ` : ""}
                          {supervisor.decision === "observar"
                            ? `Supervisor em modo observar (teto ${supervisor.recommendedMaxStakePct}%).`
                            : ""}
                        </span>
                      </div>
                    )}

                    <div className="verdict-card-foot">
                      <span className="muted-inline">
                        Supervisor: {supervisor.decision} · {report.activeModules} módulos
                        {report.precisionMeta ? ` · ${report.precisionMeta.tier}` : ""}
                      </span>
                      <div className="card-foot-actions">
                        {onInspectMatch && match && (
                          <button
                            type="button"
                            className="secondary-btn"
                            onClick={() => onInspectMatch(match.id)}
                          >
                            <Crosshair size={14} /> Raio-X
                          </button>
                        )}
                        {canAddToSlip && (
                          <button
                            type="button"
                            className={inSlip ? "secondary-btn" : "primary-btn"}
                            onClick={() =>
                              togglePick({
                                id: pickId,
                                matchId: match!.id,
                                match: report.match,
                                league: report.league,
                                market: rec.targetPick!,
                                selection: rec.targetSelection!,
                                odds: rec.targetOdds!,
                                probability: rec.modelProbability ?? undefined,
                              })
                            }
                          >
                            <Ticket size={14} />
                            {inSlip ? "No Boletim" : `Adicionar (${rec.targetOutcome} @ ${rec.targetOdds!.toFixed(2)})`}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )
        )}

        {/* Tab 2: Em Direto */}
        {deskTab === "live" && (
          liveMatches.length === 0 ? (
            <div className="empty-box">
              Nenhum jogo de futebol está a decorrer em direto neste momento.
            </div>
          ) : (
            <div className="stack-md">
              {topLiveOpportunities.length > 0 && (
                <div className="desk-inset-band">
                  <div className="clean-card-head">
                    <div>
                      <span className="eyebrow">Ranking Transversal Live</span>
                      <h4>Top {topLiveOpportunities.length} Oportunidades Ao Vivo Agora</h4>
                    </div>
                    <span className="muted-inline mono-num">
                      Score Estudo × Telemetria (≥ 52/100)
                    </span>
                  </div>
                  <div className="top-live-grid">
                    {topLiveOpportunities.map((item, idx) => (
                      <article className="top-live-card" key={`top-live-${item.match.id}`}>
                        <div className="top-live-head">
                          <div>
                            <span className="muted-label">
                              <span className="top-live-rank">#{idx + 1}</span>
                              {item.match.league} · {item.match.detail || `Min. ${item.report.minute ?? "Live"}`}
                            </span>
                            <strong>
                              {item.match.home} {item.match.homeScore ?? 0} – {item.match.awayScore ?? 0} {item.match.away}
                            </strong>
                          </div>
                          <span className="verdict-action-tag is-bet mono-num">
                            {pct(item.bestPick.probability)}
                            {item.bestPick.fairOdds ? ` · @${item.bestPick.fairOdds.toFixed(2)}` : ""}
                          </span>
                        </div>
                        <strong className="text-positive card-subhead-strong">
                          {item.bestPick.market} — {item.bestPick.selection}
                        </strong>
                        <p className="card-body-text">{item.bestPick.thesis}</p>
                        <div className="top-live-actions">
                          <span className="muted-inline mono-num">
                            Estudo {item.bestPick.studyScore}/100 · Fiab. {item.report.reliabilityScore}/100
                          </span>
                          {onInspectMatch && (
                            <button
                              type="button"
                              className="secondary-btn xray-trigger-btn"
                              onClick={() => onInspectMatch(item.match.id)}
                            >
                              <Crosshair size={13} /> Raio-X &amp; +EV
                            </button>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              )}

              <div className="verdict-cards-grid">
                {liveMatches.slice(0, 8).map((m) => {
                  const det = liveDetails?.[m.id];
                  const liveReport =
                    liveReportById.get(m.id) ??
                    runLiveMatchAgents(m, det ?? null, agentContexts[m.id] ?? null, undefined, {
                      previousTelemetry: livePrevTelemetry?.[m.id] ?? null,
                      degradedLiveCategories,
                      learningState: agentLearningState,
                    });
                  const fc = liveReport.forecast;
                  const study = liveReport.liveStudy;
                  const bestPick = study?.bestPick ?? null;
                  const events = (det?.timeline ?? []).filter((e) => e.type !== "info").slice(-4).reverse();
                  const hLineup = det?.lineups.home;
                  const aLineup = det?.lineups.away;
                  return (
                    <article className="clean-card is-live" key={`ov-live-${m.id}`}>
                      <div className="clean-card-head">
                        <div>
                          <span className="muted-label">
                            {m.league} · {m.detail || "Em direto"} · Sup. {liveReport.supervisor.decision} ({liveReport.reliabilityScore}/100)
                          </span>
                          <strong>
                            {m.home} {m.homeScore ?? 0} – {m.awayScore ?? 0} {m.away}
                          </strong>
                        </div>
                        {fc && (
                          <span className="verdict-label mono-num">
                            Min {fc.minute} · {pct(fc.probabilities.home)} / {pct(fc.probabilities.draw)} / {pct(fc.probabilities.away)}
                          </span>
                        )}
                      </div>

                      {study && (
                        <div className="desk-inset-band">
                          {bestPick ? (
                            <>
                              <div className="clean-card-head">
                                <div>
                                  <span className="muted-label">
                                    {bestPick.category} · {study.paceLabel} (×{study.paceRatio.toFixed(2)})
                                  </span>
                                  <strong className="text-positive">
                                    {bestPick.market} — {bestPick.selection}
                                  </strong>
                                </div>
                                <span className="verdict-action-tag is-bet mono-num">
                                  {pct(bestPick.probability)}
                                  {bestPick.fairOdds ? ` · @${bestPick.fairOdds.toFixed(2)}` : ""}
                                </span>
                              </div>
                              <p className="card-body-text">{bestPick.thesis}</p>
                              <div className="card-meta-line mono-num">
                                <span>Score {bestPick.studyScore}/100</span>
                                <span>Δ Live: {bestPick.liveShiftPp >= 0 ? "+" : ""}{bestPick.liveShiftPp.toFixed(1)} p.p.</span>
                              </div>
                            </>
                          ) : (
                            <p className="muted-inline">
                              {study.blockedReason ?? study.studySummary}
                            </p>
                          )}
                        </div>
                      )}

                      {isAdmin() && study && study.topOpportunities.length > 0 && (
                        <details className="clean-details">
                          <summary>Calcular +EV &amp; ¼-Kelly com odd da casa</summary>
                          <LiveValueCalculator
                            match={m}
                            study={study}
                            reliabilityScore={liveReport.reliabilityScore}
                            compact
                          />
                        </details>
                      )}

                      <div className="live-lineup-pill">
                        <Users size={13} />
                        <span>
                          11 Iniciais:{" "}
                          {hLineup || aLineup
                            ? `${hLineup?.formation ?? `${hLineup?.starters.length ?? 0}j`} vs ${aLineup?.formation ?? `${aLineup?.starters.length ?? 0}j`}`
                            : "A sincronizar…"}
                          {fc ? ` · Final proj. ${fc.projectedFinal.home.toFixed(2)}–${fc.projectedFinal.away.toFixed(2)}` : ""}
                        </span>
                      </div>

                      {events.length > 0 && (
                        <div className="live-events-compact">
                          {events.map((ev) => (
                            <div className="live-ticker-item" key={`ov-ev-${ev.id}`}>
                              <span className={`live-event-badge is-${ev.type}`}>
                                {ev.clock || "Direto"}
                              </span>
                              <span className="live-ticker-text">{ev.text}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
              {liveMatches.length > 8 && (
                <div className="pagination-bar">
                  <span className="muted-inline mono-num">
                    A mostrar 8 de {liveMatches.length} jogos em direto
                  </span>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => setPage("Jogos e mercados")}
                  >
                    Ver todos ({liveMatches.length}) <ArrowRight size={14} />
                  </button>
                </div>
              )}
            </div>
          )
        )}

        {/* Tab 3: Consenso >75% */}
        {deskTab === "consensus75" && (
          loading && !preMatches.length ? (
            <OverviewSkeletonGrid count={2} />
          ) : consensus75Verdicts.length === 0 ? (
            <div className="empty-box">
              Nenhum encontro pré-jogo atingiu mais de 75% de consenso unânime entre os agentes neste momento ({preMatches.length} analisados).
            </div>
          ) : (
            <div className="consensus75-grid">
              {consensus75Verdicts.map(({ report, match }) => {
                const ac = report.agentConsensus;
                const rec = report.recommendation;
                const key = ac.topOutcome === "1" ? "home" : ac.topOutcome === "X" ? "draw" : "away";
                const targetOdds = match?.odds ? match.odds[key] : null;
                const pickId = match && ac.topOutcome ? `${match.id}:${ac.topOutcome}` : "";
                const inSlip = Boolean(pickId && slip.some((s) => s.id === pickId));
                const modelProb = report.probabilities ? report.probabilities[key] : null;

                return (
                  <article className="consensus75-card" key={`c75-${report.matchId}`}>
                    <div className="verdict-card-head">
                      <div>
                        <span className="muted-label">
                          {report.league} · {new Date(report.kickoff).toLocaleTimeString("pt-PT", { timeZone: "Europe/Lisbon", hour: "2-digit", minute: "2-digit" })}
                          {report.enriched ? " · ESPN Summary" : ""}
                        </span>
                        <h4>{report.match}</h4>
                      </div>
                      <span className="consensus75-badge mono-num">
                        {ac.consensusPct.toFixed(1)}% · {ac.votesForTop}/{ac.decisiveVotes} agentes
                      </span>
                    </div>

                    <div className="verdict-headline">
                      {ac.topOutcome === "X" ? "Empate (X)" : `${ac.topSelection} (${ac.topOutcome})`}
                      {targetOdds !== null ? ` @ ${targetOdds.toFixed(2)}` : " · Sem odds publicadas"}
                    </div>

                    <div className="agent-vote-breakdown mono-num">
                      <span>1: {ac.breakdown["1"]}</span>
                      <span>X: {ac.breakdown.X}</span>
                      <span>2: {ac.breakdown["2"]}</span>
                      <span>Neutros/Esp.: {ac.breakdown.neutro + (ac.totalAgents - ac.executedAgents)}</span>
                      {modelProb !== null && <span>Modelo: {pct(modelProb)}</span>}
                      <span>Fiab.: {report.reliabilityScore}/100</span>
                      {report.precisionMeta && <span>{report.precisionMeta.tier}</span>}
                    </div>

                    <p className="card-body-text">
                      {rec.reasons[0] ?? ac.summary}
                      {rec.reasons[1] ? ` ${rec.reasons[1]}` : ""}
                    </p>

                    <div className="verdict-card-foot">
                      <span className="muted-inline">
                        A favor:{" "}
                        {ac.votes
                          .filter((v) => v.vote === ac.topOutcome)
                          .slice(0, 4)
                          .map((v) => v.agent.split(" ")[0])
                          .join(", ")}
                      </span>
                      <div className="card-foot-actions">
                        {onInspectMatch && match && (
                          <button
                            type="button"
                            className="secondary-btn"
                            onClick={() => onInspectMatch(match.id)}
                          >
                            <Crosshair size={14} /> Raio-X
                          </button>
                        )}
                        {match && targetOdds !== null && ac.topOutcome && ac.topSelection && (
                          <button
                            type="button"
                            className={inSlip ? "secondary-btn" : "primary-btn"}
                            onClick={() =>
                              togglePick({
                                id: pickId,
                                matchId: match.id,
                                match: report.match,
                                league: report.league,
                                market: `${ac.topOutcome} · ${ac.topSelection}`,
                                selection: ac.topSelection!,
                                odds: targetOdds,
                                probability: modelProb ?? undefined,
                              })
                            }
                          >
                            <Ticket size={14} />
                            {inSlip ? "No Boletim" : `Adicionar (${ac.topOutcome} @ ${targetOdds.toFixed(2)})`}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )
        )}

        {/* Tab 4: Multi-Mercado Top */}
        {deskTab === "multimarket" && (
          topPreMatchOpportunities.length === 0 ? (
            <div className="empty-box">
              Sem oportunidades multi-mercado elegíveis acima do limiar mínimo de fiabilidade nesta data.
            </div>
          ) : (
            <div className="top-live-grid">
              {topPreMatchOpportunities.map((item, idx) => {
                const oddRef = item.bestPick.bookOdds ?? item.bestPick.fairOdds;
                const slipId = item.match ? `${item.match.id}:pre:${item.bestPick.id}` : "";
                const inSlip = Boolean(slipId && slip.some((s) => s.id === slipId));
                return (
                  <article className="top-live-card" key={`top-pre-${item.report.matchId}`}>
                    <div className="top-live-head">
                      <div>
                        <span className="muted-label">
                          <span className="top-live-rank">#{idx + 1}</span>
                          {item.report.league} ·{" "}
                          {new Date(item.report.kickoff).toLocaleTimeString("pt-PT", { timeZone: "Europe/Lisbon",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        <strong>{item.report.match}</strong>
                      </div>
                      <span className="verdict-action-tag is-bet mono-num">
                        {pct(item.bestPick.probability)}
                        {oddRef ? ` · @${oddRef.toFixed(2)}` : ""}
                      </span>
                    </div>
                    <strong className="text-positive card-subhead-strong">
                      {item.bestPick.market} — {item.bestPick.selection}
                    </strong>
                    <p className="card-body-text">{item.bestPick.thesis}</p>
                    <div className="card-meta-line mono-num">
                      <span>Rank {item.compositeRankScore}</span>
                      <span>Estudo {item.bestPick.studyScore}/100</span>
                      <span>Fiab. {item.report.reliabilityScore}/100</span>
                      {item.bestPick.expectedValue !== null && (
                        <span className={item.bestPick.expectedValue >= 0.02 ? "text-positive" : ""}>
                          EV {item.bestPick.expectedValue >= 0 ? "+" : ""}
                          {(item.bestPick.expectedValue * 100).toFixed(1)}%
                        </span>
                      )}
                    </div>
                    <div className="top-live-actions">
                      <span className="muted-inline">
                        {item.bestPick.category} · {item.bestPick.confidenceLabel}
                      </span>
                      <div className="card-foot-actions">
                        {onInspectMatch && item.match && (
                          <button
                            type="button"
                            className="secondary-btn xray-trigger-btn"
                            onClick={() => onInspectMatch(item.match!.id)}
                          >
                            <Crosshair size={13} /> Raio-X
                          </button>
                        )}
                        {item.match && oddRef !== null && (
                          <button
                            type="button"
                            className={inSlip ? "secondary-btn xray-trigger-btn" : "primary-btn xray-trigger-btn"}
                            onClick={() =>
                              togglePick({
                                id: slipId,
                                matchId: item.match!.id,
                                match: item.report.match,
                                league: item.report.league,
                                market: item.bestPick.market,
                                selection: item.bestPick.selection,
                                odds: oddRef,
                                oddsSource: item.bestPick.bookOdds !== null ? "book" : "fair",
                                probability: item.bestPick.probability,
                              })
                            }
                          >
                            <Ticket size={13} />
                            {inSlip
                              ? "No Boletim"
                              : item.bestPick.bookOdds !== null
                                ? `@ ${oddRef.toFixed(2)}`
                                : `Justa @${oddRef.toFixed(2)}`}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )
        )}

        {/* Tab 5: Core >= 74% */}
        {deskTab === "core" && (
          loading && !preMatches.length ? (
            <OverviewSkeletonGrid count={2} />
          ) : highAccuracyScan.picks.length === 0 ? (
            <div className="empty-box">
              Sem seleções Core ≥74% elegíveis nesta data ({highAccuracyScan.eligibleFixtures} encontros com histórico ≥20j avaliados).
            </div>
          ) : (
            <div className="stack-md">
              <p className="muted-inline">{HIT_RATE_NOTE}</p>
              <div className="desk-core-bar">
                <span className="muted-inline mono-num">
                  {highAccuracyScan.eliteCount} seleções Elite ≥80% · Média {highAccuracyScan.averageProbability !== null ? pct(highAccuracyScan.averageProbability) : "—"}
                </span>
                <div className="segmented-tabs">
                  <button
                    type="button"
                    className={!coreEliteOnly ? "seg-tab active" : "seg-tab"}
                    onClick={() => setCoreEliteOnly(false)}
                  >
                    Todas ≥74% ({highAccuracyScan.picks.length})
                  </button>
                  <button
                    type="button"
                    className={coreEliteOnly ? "seg-tab active" : "seg-tab"}
                    onClick={() => setCoreEliteOnly(true)}
                  >
                    Só Elite ≥80% ({highAccuracyScan.eliteCount})
                  </button>
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Patamar</th>
                      <th>Jogo</th>
                      <th>Mercado</th>
                      <th className="num-col">Prob.</th>
                      <th className="num-col">Conselho</th>
                      <th className="num-col">Odd justa</th>
                      <th className="num-col">Acordo</th>
                      <th className="num-col">Score</th>
                      <th>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(coreEliteOnly
                      ? highAccuracyScan.picks.filter((p) => p.tier === "Elite ≥80%")
                      : highAccuracyScan.picks
                    )
                      .slice(0, 10)
                      .map((pick) => {
                      const m = matchById.get(pick.matchId);
                      const pickCouncil = councilById.get(pick.matchId);
                      const realOdd =
                        m?.odds && (pick.market === "1" || pick.market === "2")
                          ? pick.market === "1"
                            ? m.odds.home
                            : m.odds.away
                          : pick.bookOdds;
                      const slipId = `${pick.matchId}:${pick.market}`;
                      const inSlip = slip.some((s) => s.id === slipId);
                      return (
                        <tr key={`ov-core-${pick.id}`}>
                          <td>
                            <strong className={pick.tier.startsWith("Elite") ? "text-positive" : ""}>
                              {pick.tier}
                            </strong>
                            <small>
                              {pick.historicalMatches}j liga
                              {pick.precisionTier === "Máxima Precisão"
                                ? " · Máx. Precisão"
                                : pick.precisionTier === "Alta Precisão"
                                  ? " · Alta Precisão"
                                  : ""}
                            </small>
                          </td>
                          <td>
                            <strong>{pick.match}</strong>
                            <small>
                              {pick.league} ·{" "}
                              {new Date(pick.kickoff).toLocaleTimeString("pt-PT", { timeZone: "Europe/Lisbon",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </small>
                          </td>
                          <td>
                            <strong>{pick.market}</strong>
                            <small>{pick.selection}</small>
                          </td>
                          <td className="mono-num num-col">
                            <strong className="text-positive">{pct(pick.probability)}</strong>
                            {pickCouncil && (
                              <small>Piso ≥{pct(pickCouncil.certaintyFloorProb)}</small>
                            )}
                          </td>
                          <td className="mono-num num-col">
                            {pickCouncil ? (
                              <>
                                <strong>{pickCouncil.convictionTier}</strong>
                                <small>
                                  {pickCouncil.certaintyGatesPassed}/{pickCouncil.certaintyGatesTotal}
                                </small>
                              </>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="mono-num num-col">≥ {pick.fairOdds.toFixed(2)}</td>
                          <td className="mono-num num-col">
                            {pick.modelAgreement !== null ? pct(pick.modelAgreement) : "—"}
                          </td>
                          <td className="mono-num num-col">
                            <strong>{pick.confidenceScore}</strong>
                          </td>
                          <td>
                            <div className="card-foot-actions">
                              {togglePick && realOdd !== null && m && (
                                <button
                                  type="button"
                                  className={inSlip ? "secondary-btn" : "primary-btn"}
                                  onClick={() =>
                                    togglePick({
                                      id: slipId,
                                      matchId: m.id,
                                      match: pick.match,
                                      league: pick.league,
                                      market: `${pick.market} · ${pick.selection}`,
                                      selection: pick.selection,
                                      odds: realOdd,
                                      probability: pick.probability,
                                    })
                                  }
                                >
                                  <Ticket size={13} />
                                  {inSlip ? "No Boletim" : `@ ${realOdd.toFixed(2)}`}
                                </button>
                              )}
                              {onInspectMatch && (
                                <button
                                  type="button"
                                  className="secondary-btn"
                                  onClick={() => onInspectMatch(pick.matchId)}
                                >
                                  <Crosshair size={13} /> Raio-X
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )
        )}
      </section>

      {/* 4. Asymmetric Operational Grid: Left = Matches & Quant Scanners | Right = AI Briefing + Audit */}
      <div className="two-col-grid">
        <div className="stack-md">
          <section className="panel">
            <div className="panel-head">
              <div>
                <span className="eyebrow">Prioridade do dia</span>
                <h3>Jogos em destaque</h3>
                <p>Encontros em direto, jogos em alta confluência modelo-mercado e pré-jogo com odds.</p>
              </div>
              <button type="button" className="link-btn" onClick={() => setPage("Jogos e mercados")}>
                Ver todos ({matches.length}) <ArrowRight size={15} />
              </button>
            </div>

            {loading && !featuredMatches.length ? (
              <OverviewSkeletonGrid count={2} />
            ) : !featuredMatches.length ? (
              <div className="empty-box">Não há jogos disponíveis para a data selecionada.</div>
            ) : (
              <div className="match-list">
                {featuredMatches.slice(0, 4).map((m) => (
                  <MatchCard
                    key={m.id}
                    match={m}
                    slip={slip}
                    togglePick={togglePick}
                    highlightedTeam={highlightedTeams[m.id]}
                    context={agentContexts[m.id] ?? null}
                    externalDetail={liveDetails?.[m.id] ?? null}
                    previousTelemetry={livePrevTelemetry?.[m.id] ?? null}
                    degradedLiveCategories={degradedLiveCategories}
                    learningState={agentLearningState}
                    onInspectMatch={onInspectMatch}
                  />
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="stack-md">
          <section className="panel">
            <div className="panel-head">
              <div>
                <span className="eyebrow">Ensemble Modelo + Mercado</span>
                <h3>Maior Confluência &amp; +EV</h3>
              </div>
              <button type="button" className="link-btn" onClick={() => setPage("Scanner e simulador")}>
                Abrir scanner <ArrowUpRight size={15} />
              </button>
            </div>

            {confluenceRanking.length > 0 && (
              <div className="stack-sm">
                <span className="muted-label">Top Confluência</span>
                <div className="signal-list">
                  {confluenceRanking.slice(0, 4).map((m) => {
                    const c = m.consensus!;
                    return (
                      <div className="signal-row" key={`conf-${m.id}`}>
                        <div className="signal-main">
                          <strong>
                            {m.home} vs {m.away}
                          </strong>
                          <span>
                            {m.league} · {c.topOutcome} ({c.topSelection})
                          </span>
                        </div>
                        <div className="signal-nums">
                          <b className={c.highConfluence ? "text-positive" : ""}>
                            {pct(c.topProbability)} consenso
                          </b>
                          <span>Acordo {pct(c.marketAgreement)}</span>
                          {onInspectMatch && (
                            <button
                              type="button"
                              className="link-btn compact-link-btn"
                              onClick={() => onInspectMatch(m.id)}
                            >
                              Raio-X <ArrowUpRight size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {(scan.candidates.length > 0 || opportunities.length > 0) && (
              <div className="stack-sm mt-lg">
                <span className="muted-label">Destaques +EV vs Mercado</span>
                {scan.candidates.length > 0 ? (
                  <div className="signal-list">
                    {scan.candidates.slice(0, 4).map((item) => (
                      <div className="signal-row" key={`${item.matchId}:${item.market}`}>
                        <div className="signal-main">
                          <strong>{item.match}</strong>
                          <span>
                            {item.league} · {item.selection} ({item.market})
                          </span>
                        </div>
                        <div className="signal-nums">
                          <b className="text-positive">+{(item.edge * 100).toFixed(1)}% edge</b>
                          <span>
                            {(item.probability * 100).toFixed(1)}% @ {item.odds.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="signal-list">
                    {opportunities.slice(0, 4).map((row) => (
                      <div className="signal-row" key={row.match + row.market}>
                        <div className="signal-main">
                          <strong>{row.match}</strong>
                          <span>
                            {row.league} · {row.market}
                          </span>
                        </div>
                        <div className="signal-nums">
                          <b className="text-positive">{row.edge}</b>
                          <span>
                            {row.prob} @ {row.odds}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="daily-teaser-bar">
            <div className="daily-teaser-info">
              <BrainCircuit size={18} className="text-positive" />
              <div>
                <strong>
                  Aprendizagem &amp; Relatório Diário{" "}
                  {latestDailyReport ? `(${latestDailyReport.dateLabel})` : ""}
                </strong>
                <span className="mono-num">
                  {latestDailyReport
                    ? `${latestDailyReport.won}V · ${latestDailyReport.lost}D · ${latestDailyReport.pending} aberto${
                        agentLearningState && agentLearningState.settledCount > 0
                          ? ` · T=${agentLearningState.temperature.toFixed(2)}${
                              agentLearningState.recentWindowHitRate !== null
                                ? ` · Últ. 15: ${pct(agentLearningState.recentWindowHitRate)}`
                                : ""
                            }`
                          : ""
                      }`
                    : "Captura automática pré-jogo e live ativa; auditoria diária registada."}
                </span>
              </div>
            </div>
            {isAdmin() && <button
              type="button"
              className="secondary-btn"
              onClick={() => (onOpenDailyReport ? onOpenDailyReport() : setPage("Modelos e auditoria"))}
            >
              Relatório <ArrowRight size={14} />
            </button>}
          </section>
        </div>
      </div>

      {/* 5. Secondary modules tucked away so the home briefing stays calm & essential */}
      <details className="essential-disclosure">
        <summary>
          <span className="essential-disclosure-meta">
            <span>{isAdmin() ? "Briefing IA, melhor slot" : "Melhor slot"} e arquitetura do modelo</span>
            <small>
              Síntese executiva, consenso de slots Betclic e transparência estatística
            </small>
          </span>
        </summary>
        <div className="essential-disclosure-body">
          <AICopilotCard
            task="daily_briefing"
            cacheKey={`daily:${board?.generatedAt ?? ""}:${matches.length}:${liveCount}:${highAccuracyScan.picks.length}:${consensus75Verdicts.length}`}
            title="Briefing IA do Dia"
            subtitle="Síntese executiva dos jogos ao vivo, consenso >75%, Core ≥74% e melhores oportunidades."
            ctaLabel="Gerar Briefing IA"
            buildContext={() =>
              buildDailyBriefingAiContext({
                totalMatches: matches.length,
                liveMatchesCount: liveCount,
                pricedCount,
                historicalModelCount,
                historyCount,
                topLive: topLiveOpportunities.map((item) => ({
                  match: `${item.match.home} vs ${item.match.away}`,
                  market: item.bestPick.market,
                  selection: item.bestPick.selection,
                  probability: item.bestPick.probability,
                  reliability: item.report.reliabilityScore,
                })),
                topPre: topPreMatchOpportunities.map((item) => ({
                  match: item.report.match,
                  league: item.report.league,
                  market: item.bestPick.market,
                  selection: item.bestPick.selection,
                  probability: item.bestPick.probability,
                  ev: item.bestPick.expectedValue,
                })),
                corePicks: highAccuracyScan.picks,
                consensus75Count: consensus75Verdicts.length,
                learningState: agentLearningState,
                latestDailyReport,
              })
            }
          />

          <div className="two-col-grid">
            <section className="panel">
              <div className="panel-head">
                <div>
                  <span className="eyebrow">Consenso Slots · Betclic Portugal</span>
                  <h3>Melhor Slot Agora ({slotCouncil.totalAgents} Agentes)</h3>
                </div>
                <button type="button" className="link-btn" onClick={() => setPage("Slots Betclic")}>
                  Abrir painel <Sparkles size={15} />
                </button>
              </div>
              {slotCouncil.topPick && (
                <div className="overview-slots-top">
                  <div className="overview-slots-row">
                    <div>
                      <strong>{slotCouncil.topPick.slot.name}</strong>
                      <div className="muted-label">
                        {slotCouncil.topPick.slot.provider} · Vol.{" "}
                        {slotCouncil.topPick.slot.volatility} · RTP{" "}
                        {slotCouncil.topPick.effectiveRtp.toFixed(2).replace(".", ",")}%
                      </div>
                    </div>
                    <strong className="mono-num text-positive">
                      {slotCouncil.topPick.consensusScore.toFixed(1)}/100
                    </strong>
                  </div>
                  <p className="muted-label mono-num">
                    {slotCouncil.activeVotingAgents}/{slotCouncil.totalAgents} agentes ativos · Certeza{" "}
                    {slotCouncil.certaintyIndexPct}% ({slotCouncil.topPick.voteCount} votos #1) ·{" "}
                    {formatSlotProbabilityPct(
                      slotCouncil.topPick.metrics.perSpinProbability,
                      2
                    )}/sp ·{" "}
                    {formatSlotProbabilityPct(
                      slotCouncil.topPick.metrics.budgetBonusWithBaseProbability,
                      1
                    )}{" "}
                    em €20
                  </p>
                  {slotTopForecast && (
                    <p className="muted-label mono-num">
                      Hora provável: {slotTopForecast.eta.bestWindowClockLabel} (méd.{" "}
                      {slotTopForecast.eta.meanEtaClock}) ·{" "}
                      {slotTopForecast.cycle.statusLabel} ·{" "}
                      {slotTopForecast.quantity.expectedBonusesInBudget
                        .toFixed(1)
                        .replace(".", ",")}{" "}
                      bónus prev. (fx {slotTopForecast.quantity.likelyBonusesRangeLabel})
                    </p>
                  )}
                </div>
              )}
            </section>

            <section className="panel">
              <div className="panel-head">
                <div>
                  <span className="eyebrow">Transparência Estatística</span>
                  <h3>Arquitetura do Modelo</h3>
                </div>
                {isAdmin() && <button type="button" className="link-btn" onClick={() => setPage("Modelos e auditoria")}>
                  Ver auditoria <BrainCircuit size={15} />
                </button>}
              </div>

              <ol className="step-list">
                <li>
                  <strong>Ingestão contínua de histórico real</strong>
                  <p>Resultados terminados dos últimos 28 dias das ligas ativas alimentam a base sem fugas temporais.</p>
                </li>
                <li>
                  <strong>Dixon–Coles com correlação empírica &amp; Elo</strong>
                  <p>Estima força ofensiva/defensiva casa e fora ajustada ao adversário e tempo desde último jogo.</p>
                </li>
                <li>
                  <strong>Separação rigorosa: +EV vs Consenso</strong>
                  <p>O scanner +EV usa probabilidades calibradas independentes; o consenso agrega mercado justo Shin sem margem.</p>
                </li>
              </ol>

              <div className="notice-box mt-md">
                <ShieldCheck size={16} />
                <span>Todas as previsões, odds de fecho e liquidações ficam auditáveis localmente e no servidor.</span>
              </div>
            </section>
          </div>
        </div>
      </details>

      {board && board.failedLeagues.length > 0 && (
        <div className="notice-box">
          <Database size={16} />
          <span>
            Feed parcial: {board.failedLeagues.length} competições não responderam nesta consulta ({board.failedLeagues.slice(0, 5).join(", ")}
            {board.failedLeagues.length > 5 ? "…" : ""}).
          </span>
        </div>
      )}
    </div>
  );
}

function OverviewSkeletonGrid({ count = 2 }: { count?: number }) {
  return (
    <div className="skeleton-grid" aria-label="A carregar dados">
      {Array.from({ length: count }).map((_, idx) => (
        <div className="skeleton-card" key={idx}>
          <div className="skeleton-line w-40" />
          <div className="skeleton-line w-85" />
          <div className="skeleton-line w-65" />
        </div>
      ))}
    </div>
  );
}
