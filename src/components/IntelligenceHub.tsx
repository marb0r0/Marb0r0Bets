import { ProofPanel } from "./ProofPanel";
import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { BrainCircuit, ChartNoAxesCombined, CheckCircle2, Database, Download, RefreshCw, Search, ShieldCheck, Sparkles, Upload, XCircle } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  AGENT_PHASES,
  AGENT_REGISTRY,
  RUNTIME_AGENT_COUNT,
  RUNTIME_LIVE_COUNT,
  RUNTIME_PREGAME_COUNT,
} from "../lib/agents";
import {
  buildPhaseOperationalBoard,
  loadMatchAgentContext,
  runAgentsForBoard,
  type MatchAgentContext,
} from "../lib/agent-engine";
import {
  synthesizeLiveCouncil,
  synthesizePreMatchCouncil,
  type SuperiorAgentSynthesis,
} from "../lib/agent-intelligence";
import { calculateAgentScorecards } from "../lib/agent-performance";
import {
  buildCalibrationSnapshot,
  calculateForecastMetrics,
  computeCalibrationDecomposition,
  getForecastCalibrationBins,
  getLeagueForecastMetrics,
  getLeagueMarketCalibrationMetrics,
  getMarketCalibrationMetrics,
  getMarketDegradationAlerts,
  getMarketRecoveryStatuses,
  getModelVersionValidation,
  getOutcomeCalibrationMetrics,
  getTemporalValidation,
} from "../lib/calibration";
import {
  COMPETITIONS,
  type LiveTelemetrySnapshot,
  type MatchDetail,
  type MatchView,
  type ValueRow,
} from "../lib/football";
import {
  summarizeLiveLedger,
  type LiveForecastSnapshot,
} from "../lib/live-ledger";
import {
  exportHistoricalResults,
  importHistoricalResults,
  loadHistoricalResults,
  type StoredHistoricalResult,
} from "../lib/historical-ledger";
import { syncEspnHistoricalResults } from "../lib/historical-sync";
import { buildHistoricalTeamTable } from "../lib/historical-team-stats";
import {
  computeOptimalTimingByLeague,
  dieboldMarianoTest,
  fitTemperatureScaling,
} from "../lib/evolution-agents";
import { loadTipJournal } from "../lib/tip-journal";
import { INNOVATION_PILLARS, PROGNOSTIC_INNOVATIONS } from "../lib/innovations";
import { runMarketDebate } from "../lib/market-debate";
import { superviseForecast } from "../lib/supervisor";
import {
  buildAgentEvolutionSeries,
  buildDailyAgentReports,
  exportDailyReportsCsv,
  type AgentLearningState,
  type DailyAgentPredictionRecord,
  type DailyAgentReport,
} from "../lib/agent-learning";
import {
  buildDailyPostMortemAiContext,
  buildPerformanceAiContext,
} from "../lib/ai-copilot";
import AICopilotCard from "./AICopilotCard";
import EvidenceAndGlossaryPanel from "./EvidenceAndGlossaryPanel";
import type { ClosingLineLookupItem } from "../lib/evidence-summary";
import { pct, type ForecastRecord } from "../types";

const LIVE_PHASE_LABEL: Record<string, string> = {
  "first-half": "1.ª parte",
  halftime: "Intervalo",
  "second-half": "2.ª parte",
  "late-game": "Reta final",
  "extra-time": "Prolongamento",
};

export type HubTab = "decisions" | "daily" | "evidence" | "calibration" | "history" | "catalog" | "innovations";

const CALIBRATION_CHART_MARGIN = { top: 10, right: 16, left: -12, bottom: 0 };
const CALIBRATION_Y_DOMAIN: [number, number] = [0, 100];
const CALIBRATION_TOOLTIP_STYLE = {
  background: "var(--surface-raised)",
  border: "1px solid var(--line-strong)",
  borderRadius: 8,
  color: "var(--text)",
  fontSize: 12,
};
const CALIBRATION_DOT = { r: 4 };

const EVOLUTION_CHART_MARGIN = { top: 8, right: 12, left: -14, bottom: 2 };
const EVOLUTION_HIT_DOMAIN: [number, number] = [0, 100];
const EVOLUTION_BRIER_DOMAIN: [number, number] = [0, 0.45];
const EVOLUTION_TOOLTIP_STYLE = {
  background: "var(--surface-raised)",
  border: "1px solid var(--line-strong)",
  color: "var(--text)",
  borderRadius: "8px",
  fontSize: "12px",
  fontVariantNumeric: "tabular-nums" as const,
};
const EVOLUTION_DOT = { r: 3 };
const EVOLUTION_ACTIVE_DOT = { r: 5 };
const formatEvolutionHitTick = (v: unknown) => `${v}%`;
const formatEvolutionBrierTick = (v: unknown) => Number(v).toFixed(2);
const formatEvolutionTooltip = (value: unknown, name: unknown): [string, string] => {
  const label = String(name ?? "");
  if (label === "Acerto") return [`${Number(value).toFixed(1)}%`, label];
  return [Number(value).toFixed(4), label];
};
type CalibSubTab = "overview" | "leagues" | "health" | "live";

export default function IntelligenceHub({
  matches,
  opportunities,
  statusLabel,
  records,
  liveForecastRecords = [],
  agentAuditRecords = [],
  agentLearningState,
  activeTab,
  onTabChange,
  onRecalibrateLearning,
  contexts: externalContexts,
  liveDetails,
  livePrevTelemetry,
  degradedLiveCategories,
  loadingIds: externalLoadingIds,
  batchBusy: externalBatchBusy,
  onEnrichSingle,
  onEnrichBatch,
  closingLines = {},
}: {
  matches: MatchView[];
  opportunities: ValueRow[];
  statusLabel: string;
  records: ForecastRecord[];
  liveForecastRecords?: LiveForecastSnapshot[];
  agentAuditRecords?: DailyAgentPredictionRecord[];
  agentLearningState?: AgentLearningState;
  activeTab?: HubTab;
  onTabChange?: (tab: HubTab) => void;
  onRecalibrateLearning?: () => void;
  contexts?: Record<string, MatchAgentContext | null>;
  liveDetails?: Record<string, MatchDetail>;
  livePrevTelemetry?: Record<string, LiveTelemetrySnapshot>;
  degradedLiveCategories?: string[];
  loadingIds?: Record<string, boolean>;
  batchBusy?: boolean;
  onEnrichSingle?: (match: MatchView) => void;
  onEnrichBatch?: () => void;
  closingLines?: Record<string, ClosingLineLookupItem>;
}) {
  const [internalTab, setInternalTab] = useState<HubTab>("decisions");
  const tab = activeTab ?? internalTab;
  const setTab = (next: HubTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };
  const settledAuditCount = useMemo(
    () => agentAuditRecords.filter((r) => r.status === "won" || r.status === "lost").length,
    [agentAuditRecords]
  );

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Supervisão · Calibração · Histórico</span>
          <p>
            Acompanha decisões dos agentes, resultados diários e calibração do modelo.
          </p>
        </div>
        <span className="status-text mono-num">{records.length} previsões</span>
      </div>

      <div className="segmented-tabs" role="tablist" aria-label="Secções de modelos e auditoria">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "decisions"}
          className={tab === "decisions" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("decisions")}
        >
          Agentes
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "daily"}
          className={tab === "daily" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("daily")}
        >
          Relatório ({settledAuditCount}/{agentAuditRecords.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "evidence"}
          className={tab === "evidence" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("evidence")}
        >
          Prova
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "calibration"}
          className={tab === "calibration" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("calibration")}
        >
          Calibração
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "history"}
          className={tab === "history" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("history")}
        >
          Histórico
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "catalog"}
          className={tab === "catalog" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("catalog")}
        >
          Catálogo ({AGENT_REGISTRY.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "innovations"}
          className={tab === "innovations" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("innovations")}
        >
          Ideias ({PROGNOSTIC_INNOVATIONS.length})
        </button>
      </div>

      {tab === "decisions" && (
        <AgentDecisionsView
          matches={matches}
          records={records}
          agentLearningState={agentLearningState}
          externalContexts={externalContexts}
          liveDetails={liveDetails}
          livePrevTelemetry={livePrevTelemetry}
          degradedLiveCategories={degradedLiveCategories}
          externalLoadingIds={externalLoadingIds}
          externalBatchBusy={externalBatchBusy}
          onEnrichSingle={onEnrichSingle}
          onEnrichBatch={onEnrichBatch}
        />
      )}
      {tab === "daily" && (
        <DailyAgentReportView
          auditRecords={agentAuditRecords}
          learningState={agentLearningState}
          onRecalibrateLearning={onRecalibrateLearning}
        />
      )}
      {tab === "evidence" && (
        <>
          <ProofPanel />
          <EvidenceAndGlossaryPanel
            auditRecords={agentAuditRecords}
            closingLines={closingLines}
          />
        </>
      )}
      {tab === "calibration" && (
        <CalibrationView
          records={records}
          liveForecastRecords={liveForecastRecords}
          agentLearningState={agentLearningState}
        />
      )}
      {tab === "history" && <HistoricalDatabaseView />}
      {tab === "catalog" && (
        <AgentCatalogView
          matchesCount={matches.length}
          liveCount={matches.filter((m) => m.phase === "in").length}
          opportunitiesCount={opportunities.length}
          statusLabel={statusLabel}
        />
      )}
      {tab === "innovations" && <InnovationsRoadmapView />}
    </section>
  );
}

function AgentDecisionsView({
  matches,
  records,
  agentLearningState,
  externalContexts,
  liveDetails,
  livePrevTelemetry,
  degradedLiveCategories,
  externalLoadingIds,
  externalBatchBusy,
  onEnrichSingle,
  onEnrichBatch,
}: {
  matches: MatchView[];
  records: ForecastRecord[];
  agentLearningState?: AgentLearningState;
  externalContexts?: Record<string, MatchAgentContext | null>;
  liveDetails?: Record<string, MatchDetail>;
  livePrevTelemetry?: Record<string, LiveTelemetrySnapshot>;
  degradedLiveCategories?: string[];
  externalLoadingIds?: Record<string, boolean>;
  externalBatchBusy?: boolean;
  onEnrichSingle?: (match: MatchView) => void;
  onEnrichBatch?: () => void;
}) {
  const [localContexts, setLocalContexts] = useState<Record<string, MatchAgentContext | null>>({});
  const [localLoadingIds, setLocalLoadingIds] = useState<Record<string, boolean>>({});
  const [localBatchBusy, setLocalBatchBusy] = useState(false);
  const contexts = externalContexts ?? localContexts;
  const loadingIds = externalLoadingIds ?? localLoadingIds;
  const batchBusy = externalBatchBusy ?? localBatchBusy;
  const [search, setSearch] = useState("");
  const [onlyStrongOrValue, setOnlyStrongOrValue] = useState(false);
  const [onlyConsensus75, setOnlyConsensus75] = useState(false);

  const globalCalibration = useMemo(
    () => calculateForecastMetrics(records),
    [records]
  );
  const degradationAlerts = useMemo(
    () => getMarketDegradationAlerts(records, { windowSize: 30, minimumSample: 20 }),
    [records]
  );
  const calibrationSnapshot = useMemo(
    () => buildCalibrationSnapshot(records),
    [records]
  );

  const reports = useMemo(
    () =>
      runAgentsForBoard(matches, contexts, calibrationSnapshot, {
        liveDetails,
        learningState: agentLearningState,
      }),
    [matches, contexts, calibrationSnapshot, liveDetails, agentLearningState]
  );
  const matchById = useMemo(() => new Map(matches.map((m) => [m.id, m])), [matches]);
  const preCouncilById = useMemo(() => {
    const map = new Map<string, SuperiorAgentSynthesis>();
    for (const report of reports) {
      const match = matchById.get(report.matchId);
      if (!match) continue;
      map.set(
        report.matchId,
        synthesizePreMatchCouncil(match, report, contexts[report.matchId] ?? null)
      );
    }
    return map;
  }, [reports, matchById, contexts]);
  const leagueMarketMetrics = useMemo(
    () => getLeagueMarketCalibrationMetrics(records, 30),
    [records]
  );
  const recoveryStatuses = useMemo(
    () => getMarketRecoveryStatuses(records, { windowSize: 30, minimumSample: 20 }),
    [records]
  );

  const supervised = useMemo(
    () =>
      reports.map((report) => ({
        report,
        result: superviseForecast({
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
          marketMetrics: leagueMarketMetrics.filter(
            (metric) => metric.league === report.league
          ),
          degradedMarkets: [
            ...new Set([
              ...degradationAlerts
                .filter((alert) => alert.league === report.league && alert.degraded)
                .map((alert) => alert.market),
              ...recoveryStatuses
                .filter(
                  (status) =>
                    status.league === report.league && status.status === "recovering"
                )
                .map((status) => status.market),
            ]),
          ],
        }),
      })),
    [reports, leagueMarketMetrics, degradationAlerts, recoveryStatuses]
  );

  const verdicts = useMemo(
    () =>
      matches
        .filter((m) => m.phase === "pre")
        .map((m) => runMarketDebate(m, contexts[m.id] ?? null)),
    [matches, contexts]
  );
  const scorecards = useMemo(() => calculateAgentScorecards(records), [records]);
  const phaseBoard = useMemo(
    () =>
      buildPhaseOperationalBoard(
        matches,
        contexts,
        globalCalibration.observations,
        liveDetails,
        undefined,
        {
          previousTelemetryByMatch: livePrevTelemetry,
          degradedLiveCategories,
          learningState: agentLearningState,
        }
      ),
    [matches, contexts, globalCalibration.observations, liveDetails, livePrevTelemetry, degradedLiveCategories, agentLearningState]
  );

  const enrichSingleMatch = async (match: MatchView) => {
    if (onEnrichSingle) {
      onEnrichSingle(match);
      return;
    }
    setLocalLoadingIds((prev) => ({ ...prev, [match.id]: true }));
    try {
      const ctx = await loadMatchAgentContext(match.leagueId, match.id);
      setLocalContexts((prev) => ({ ...prev, [match.id]: ctx }));
    } finally {
      setLocalLoadingIds((prev) => ({ ...prev, [match.id]: false }));
    }
  };

  const enrichTopMatches = async () => {
    if (onEnrichBatch) {
      onEnrichBatch();
      return;
    }
    const candidates = matches
      .filter((m) => m.phase === "pre" && contexts[m.id] === undefined)
      .slice(0, 14);
    if (!candidates.length) return;
    setLocalBatchBusy(true);
    try {
      const results = await Promise.all(
        candidates.map(async (m) => [m.id, await loadMatchAgentContext(m.leagueId, m.id)] as const)
      );
      setLocalContexts((prev) => {
        const next = { ...prev };
        for (const [id, ctx] of results) next[id] = ctx;
        return next;
      });
    } finally {
      setLocalBatchBusy(false);
    }
  };

  const q = search.trim().toLowerCase();
  const [reportLimit, setReportLimit] = useState(5);
  const matchingReportIds = useMemo(() => {
    const ids = new Set<string>();
    for (const r of reports) {
      if (q && !`${r.match} ${r.league}`.toLowerCase().includes(q)) continue;
      if (onlyConsensus75 && !r.agentConsensus.meetsThreshold75) continue;
      if (
        onlyStrongOrValue &&
        r.recommendation.action !== "apostar" &&
        r.recommendation.action !== "apoio_principal" &&
        r.reliabilityScore < 60
      ) {
        continue;
      }
      ids.add(r.matchId);
    }
    return ids;
  }, [reports, q, onlyStrongOrValue, onlyConsensus75]);
  const visibleReportIds = useMemo(() => new Set([...matchingReportIds].slice(0, reportLimit)), [matchingReportIds, reportLimit]);
  const hiddenReports = matchingReportIds.size - visibleReportIds.size;

  const consensus75Count = useMemo(
    () => reports.filter((r) => r.agentConsensus.meetsThreshold75).length,
    [reports]
  );

  const visibleSupervised = supervised.filter((x) =>
    visibleReportIds.has(x.report.matchId)
  );
  const visibleVerdicts = verdicts.filter((v) => visibleReportIds.has(v.matchId));
  const visibleReports = reports.filter((r) => visibleReportIds.has(r.matchId));

  const avgReliability = reports.length
    ? Math.round(
        reports.reduce((s, r) => s + r.reliabilityScore, 0) / reports.length
      )
    : 0;
  const enrichedCount = reports.filter((r) => r.enriched).length;

  return (
    <div className="stack-lg">
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Especialistas operacionais</span>
          </div>
          <strong>
            {phaseBoard.activeSpecialists}/{phaseBoard.totalSpecialists}
          </strong>
          <small>{phaseBoard.phases.filter((p) => p.status === "ativo").length}/8 fases ativas agora</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Fiabilidade média</span>
          </div>
          <strong>{reports.length ? `${avgReliability}/100` : "—"}</strong>
          <small>{enrichedCount} jogo(s) com resumo ESPN</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Apostas recomendadas (+EV)</span>
          </div>
          <strong>
            {supervised.filter((x) => x.report.recommendation.action === "apostar" && x.result.decision !== "abster").length}
          </strong>
          <small>
            {supervised.filter((x) => x.result.decision === "abster").length} abstenções · {reports.length} pré-jogo
          </small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Seleções do conselho (Juiz)</span>
          </div>
          <strong>{verdicts.filter((v) => v.selection).length}</strong>
          <small>Consenso + ¼-Kelly + EV ≥ 2%</small>
        </div>
      </div>

      <div>
        <div className="subpanel-head">
          <div>
            <h3>Painel operacional das 8 fases ({phaseBoard.totalSpecialists} especialistas)</h3>
            <p>
              Estado em tempo real de cada fase de jogo (pré-jogo, 1.ª parte, intervalo, 2.ª parte, reta final, prolongamento, pós-jogo e supervisão transversal).
            </p>
          </div>
        </div>
        <div className="phase-ops-grid">
          {phaseBoard.phases.map((p) => (
            <article key={p.phaseId} className="phase-ops-card">
              <div className="phase-ops-head">
                <strong>{p.phaseName}</strong>
                <span className={`phase-status is-${p.status === "ativo" ? "active" : p.status === "em espera" ? "waiting" : "idle"}`}>
                  {p.status}
                </span>
              </div>
              <div className="phase-ops-meta mono-num">
                <span>
                  {p.activeAgents}/{p.totalAgents} agentes ativos
                </span>
                <span>{p.matchingFixtures} jogos</span>
              </div>
              <p className="card-body-text">{p.summary}</p>
              <small className="muted-inline">Supervisor: {p.supervisor}</small>
            </article>
          ))}
        </div>
      </div>

      {phaseBoard.liveBriefs.length > 0 && (
        <div>
          <div className="subpanel-head">
            <div>
              <h3>Agentes ao vivo — Estudo Individual &amp; Projeções Multi-Mercado ({phaseBoard.liveBriefs.length})</h3>
              <p>
                Cada encontro é analisado individualmente em todos os mercados abertos (1X2, Dupla hipótese, Golos totais/restantes, BTTS, Golos equipa, Handicap, Resto do jogo e Próximo golo), excluindo linhas já decididas pelo marcador.
              </p>
            </div>
          </div>
          <div className="cards-list">
            {phaseBoard.liveBriefs.map((brief) => {
              const det = liveDetails?.[brief.matchId];
              const hStarters = det?.lineups.home?.starters.length ?? 0;
              const aStarters = det?.lineups.away?.starters.length ?? 0;
              const lr = brief.liveReport;
              const sup = lr.supervisor;
              const rel = lr.reliabilityBreakdown;
              const study = lr.liveStudy;
              const bestPick = study?.bestPick ?? null;
              const ng = brief.forecast.nextGoal;
              const briefMatch = matchById.get(brief.matchId);
              const liveCouncil = briefMatch ? synthesizeLiveCouncil(briefMatch, lr) : null;
              return (
                <article className="clean-card is-live" key={`live-brief-${brief.matchId}`}>
                  <div className="clean-card-head">
                    <div>
                      <strong>{brief.match}</strong>
                      <span className="muted-inline">
                        {brief.league} · {brief.detail} · Fase: {LIVE_PHASE_LABEL[brief.phaseId] ?? brief.phaseId} · Fiabilidade live{" "}
                        <b className="mono-num">{lr.reliabilityScore}/100</b> ({rel.grade}) ·{" "}
                        {lr.executedAgents}/{lr.totalAgents} agentes ·{" "}
                        {brief.forecast.volatilityLevel ?? "Controlada"}
                        {liveCouncil ? ` · Conselho ${liveCouncil.convictionTier} (${liveCouncil.convictionScore}/100 · Pol. ${liveCouncil.polarizationIndex}%)` : ""}
                      </span>
                    </div>
                    <span
                      className={`verdict-label ${sup.decision === "abster" ? "verdict-abster" : ""}`}
                    >
                      Supervisor: {sup.decision} · Min {brief.forecast.minute}
                    </span>
                  </div>

                  {sup.blockers.length > 0 && (
                    <div className="notice-box error">
                      <span>
                        <b>Alerta de integridade live:</b> {sup.blockers.join(" · ")}
                      </span>
                    </div>
                  )}

                  <div className="verdict-inline-headline">
                    {bestPick
                      ? `Melhor prognóstico (${bestPick.category}): ${bestPick.market} — ${bestPick.selection} (${pct(bestPick.probability)}${bestPick.fairOdds ? ` · justa @${bestPick.fairOdds.toFixed(2)}` : ""})`
                      : sup.headline}
                  </div>
                  <p className="card-body-text">
                    {bestPick
                      ? `${bestPick.thesis} · `
                      : `${sup.reason} · `}
                    Marcador projetado final:{" "}
                    <b className="mono-num">
                      {brief.forecast.projectedFinal.home.toFixed(2)} – {brief.forecast.projectedFinal.away.toFixed(2)}
                    </b>{" "}
                    · Casa <b className="mono-num">{pct(brief.forecast.probabilities.home)}</b> · Empate{" "}
                    <b className="mono-num">{pct(brief.forecast.probabilities.draw)}</b> · Fora{" "}
                    <b className="mono-num">{pct(brief.forecast.probabilities.away)}</b>
                  </p>

                  {study && study.topOpportunities.length > 0 && (
                    <div className="subpanel-box">
                      <h4>
                        Oportunidades por mercado · {study.tacticalState}
                      </h4>
                      <div className="signal-list">
                        {study.topOpportunities.map((opp, idx) => (
                          <div className="signal-row" key={opp.id}>
                            <div className="signal-main">
                              <strong className={idx === 0 ? "text-positive" : undefined}>
                                {idx === 0 ? "★ " : ""}{opp.market} ({opp.category})
                              </strong>
                              <span>{opp.selection} · {opp.thesis}</span>
                            </div>
                            <div className="signal-nums">
                              <b className={idx === 0 ? "text-positive" : undefined}>
                                {pct(opp.probability)} {opp.fairOdds ? `@${opp.fairOdds.toFixed(2)}` : ""}
                              </b>
                              <span>
                                {opp.confidenceLabel} {opp.studyScore}/100 · Δ {opp.liveShiftPp >= 0 ? "+" : ""}{opp.liveShiftPp.toFixed(1)} p.p.
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="reliability-pillars mono-num">
                    <span>Telemetria {rel.telemetryScore}/30</span>
                    <span>Prior {rel.priorScore}/20</span>
                    <span>Maturidade {rel.maturityScore}/20</span>
                    <span>Sync {rel.syncScore}/15</span>
                    <span>Integridade {rel.integrityScore}/15</span>
                    {study && <span>Ritmo {study.paceLabel} (×{study.paceRatio.toFixed(2)})</span>}
                    {ng && (
                      <span>
                        Próx. golo: {pct(ng.home)} / Sem {pct(ng.drawNone)} / {pct(ng.away)}
                      </span>
                    )}
                  </div>

                  {(brief.forecast.liveFactors?.length || hStarters > 0 || aStarters > 0 || sup.cautions.length > 0) && (
                    <div className="card-meta-line">
                      {brief.forecast.liveFactors && brief.forecast.liveFactors.length > 0 && (
                        <span>Notas do jogo: {brief.forecast.liveFactors.join(" · ")}</span>
                      )}
                      {(hStarters > 0 || aStarters > 0) && (
                        <span>
                          11 Iniciais: {det?.lineups.home?.formation ?? `${hStarters}j`} vs {det?.lineups.away?.formation ?? `${aStarters}j`} ({det?.timeline.length ?? 0} lances)
                        </span>
                      )}
                      {sup.cautions.length > 0 && (
                        <span className="text-warning">Cautelas: {sup.cautions.join(" · ")}</span>
                      )}
                    </div>
                  )}

                  <details className="clean-details">
                    <summary>
                      Ver conselho dos {lr.totalAgents} agentes live e preços justos do modelo ({lr.consensus.weightedConsensusPct.toFixed(0)}%)
                    </summary>
                    <div className="details-stack">
                      <p className="muted-inline">{lr.consensus.summary}</p>
                      {lr.fairLiveMarkets.length > 0 && (
                        <div className="details-block">
                          <strong>Preços justos do modelo (sem odds externas de bookmaker)</strong>
                          <p className="mono-num">
                            {lr.fairLiveMarkets
                              .map((fm) => `${fm.name}: ${pct(fm.probability)}${fm.fairOdds ? ` (@${fm.fairOdds.toFixed(2)})` : ""}`)
                              .join(" · ")}
                          </p>
                        </div>
                      )}
                      <div className="agent-vote-list">
                        {lr.votes.map((v) => (
                          <div className="agent-vote-row" key={`${brief.matchId}-${v.id}`}>
                            <span className="agent-vote-name">{v.agent}</span>
                            <span className={`agent-vote-tag vote-${v.vote}`}>
                              {v.status === "waiting" ? "Espera" : v.vote}
                            </span>
                            <span className="agent-vote-reason">{v.reason}</span>
                          </div>
                        ))}
                      </div>
                      <small>{sup.recommendedAction}</small>
                    </div>
                  </details>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {!reports.length && (
        <div className="empty-box">
          <BrainCircuit size={26} />
          <h4>Sem jogos pré-jogo por iniciar nesta data</h4>
          <p>
            Quando o feed ESPN disponibilizar encontros pré-jogo, o supervisor e o conselho de especialistas executam a avaliação pré-jogo automaticamente.
          </p>
        </div>
      )}

      {reports.length > 0 && (
        <>

      <div className="filter-bar">
        <div className="filter-controls">
          <button
            type="button"
            className="primary-btn"
            onClick={() => void enrichTopMatches()}
            disabled={batchBusy}
          >
            {batchBusy ? (
              <RefreshCw size={14} className="spin" />
            ) : (
              <Sparkles size={14} />
            )}
            {batchBusy ? "A aprofundar dados ESPN…" : "Aprofundar Top 14 com ESPN Summary"}
          </button>
          <button
            type="button"
            className={onlyConsensus75 ? "toggle-btn active" : "toggle-btn"}
            onClick={() => setOnlyConsensus75((v) => !v)}
          >
            Só acordo &gt;75% ({consensus75Count})
          </button>
          <button
            type="button"
            className={onlyStrongOrValue ? "toggle-btn active" : "toggle-btn"}
            onClick={() => setOnlyStrongOrValue((v) => !v)}
          >
            Só valor ou fiabilidade ≥ 60
          </button>
        </div>

        <div className="inline-search">
          <Search size={15} />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar encontro ou liga…"
            aria-label="Filtrar análises de agentes"
          />
        </div>
      </div>

      <div>
        <div className="subpanel-head">
          <div>
            <h3>Supervisor de prognósticos</h3>
            <p>
              Valida a qualidade dos dados, mede divergência (TVD), define teto máximo de stake e suspende mercados degradados.
            </p>
          </div>
        </div>
        <div className="cards-list">
          {visibleSupervised.map(({ report: r, result }) => {
            const council = preCouncilById.get(r.matchId);
            return (
            <article className="clean-card" key={`sup-${r.matchId}`}>
              <div className="clean-card-head">
                <div>
                  <strong>{r.match}</strong>
                  <span className="muted-inline">
                    {r.league} · Confiança {result.confidence} · Fiabilidade {r.reliabilityScore}/100 ({r.reliabilityBreakdown.grade})
                    {council ? ` · Conselho ${council.convictionTier} (${council.convictionScore}/100)` : ""}
                  </span>
                </div>
                <span className={`verdict-label verdict-${result.decision}`}>
                  {result.decision}
                </span>
              </div>
              <div className="verdict-inline-headline">{r.recommendation.headline}</div>
              <p className="card-body-text">{result.reason}</p>
              {council && (
                <div className="council-inline-note">
                  <div className="card-meta-line mono-num">
                    <span>
                      Grau <b>{council.convictionTier}</b> ({council.convictionLabel})
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Entropia {council.shannonEntropy.toFixed(2)}</span>
                    <span aria-hidden="true">·</span>
                    <span>Polarização {council.polarizationIndex}%</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Banda {council.credibilityInterval.outcome}: {pct(council.credibilityInterval.lowProb)}–{pct(council.credibilityInterval.highProb)}
                    </span>
                  </div>
                  <small className="muted-inline">
                    <b>Advogado do Diabo:</b> {council.devilsAdvocate}
                  </small>
                </div>
              )}
              {r.valueBets.length > 0 && (
                <details className="clean-details">
                  <summary>Análise de valor 1X2 ({r.valueBets.filter((candidate) => candidate.mathematicallyQualified).length} seleções com edge/EV positivos)</summary>
                  <div className="details-stack">
                    {r.valueBets.map((candidate) => (
                      <div className="signal-row" key={candidate.outcome}>
                        <div className="signal-main">
                          <strong>{candidate.selection}</strong>
                          <span>
                            Odd atual {candidate.odds.toFixed(2)} · prob. modelo {pct(candidate.modelProbability)} · mercado sem margem {pct(candidate.marketProbability)}
                          </span>
                          <small className="muted-inline">
                            Odd justa modelo {candidate.modelFairOdds.toFixed(2)} · mínima para EV +2% {candidate.minimumOddsForTwoPctEv.toFixed(2)}
                          </small>
                          <small className="muted-inline">{candidate.reasons.join(" ")}</small>
                        </div>
                        <div className="signal-nums">
                          <b className={candidate.mathematicallyQualified ? "text-positive" : undefined}>
                            EV {candidate.expectedValue >= 0 ? "+" : ""}{(candidate.expectedValue * 100).toFixed(1)}%
                          </b>
                          <span>Edge {(candidate.edge * 100).toFixed(1)} p.p.</span>
                          <span>¼-Kelly {(candidate.quarterKellyPct * 100).toFixed(1)}%</span>
                          <span className={candidate.actionable ? "text-positive" : "text-warning"}>
                            {candidate.actionable ? "Acionável" : candidate.mathematicallyQualified ? "Aguardar validação" : "Sem valor"}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </details>
              )}
              <div className="card-meta-line">
                <span>Coordenador: {r.coordinator.status}</span>
                <span aria-hidden="true">·</span>
                <span>{r.coordinator.decisiveFamilies} famílias decisivas</span>
                <span aria-hidden="true">·</span>
                <span>Acordo {r.coordinator.agreementPct.toFixed(1)}%</span>
              </div>
              {r.recommendation.reasons.length > 0 && (
                <ul className="verdict-reasons compact">
                  {r.recommendation.reasons.map((reason, idx) => (
                    <li key={idx}>
                      <span>{reason}</span>
                    </li>
                  ))}
                </ul>
              )}
              {r.recommendation.caution && (
                <p className="text-warning">{r.recommendation.caution}</p>
              )}
              <div className="card-meta-line">
                <span>Modelo: {result.modelPick ?? "indisponível"}</span>
                <span aria-hidden="true">·</span>
                <span>Mercado: {result.marketPick ?? "sem odds"}</span>
                <span aria-hidden="true">·</span>
                <span className="mono-num">
                  Stake máx.: {result.recommendedMaxStakePct}%
                </span>
                {result.disagreement && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-warning">
                      Divergência {result.disagreementSeverity}
                    </span>
                  </>
                )}
              </div>
              {result.degradedMarkets.length > 0 && (
                <p className="text-danger">
                  Mercados suspensos por degradação: {result.degradedMarkets.join(" · ")}.
                </p>
              )}
              {result.reliableMarkets.length > 0 && (
                <p className="text-positive">
                  Histórico fiável:{" "}
                  {result.reliableMarkets
                    .map((x) => `${x.market} (${x.observations} j, Brier ${x.brier.toFixed(3)})`)
                    .join(" · ")}
                </p>
              )}
              <details className="clean-details">
                <summary>Ver checklist de auditoria ({result.auditChecklist.filter((c) => c.passed).length}/{result.auditChecklist.length})</summary>
                <div className="details-stack">
                  {result.auditChecklist.map((item) => (
                    <p key={item.check} className="checklist-line">
                      {item.passed ? (
                        <CheckCircle2 size={14} className="text-positive" />
                      ) : (
                        <XCircle size={14} className="text-warning" />
                      )}
                      <span>
                        <b>{item.check}:</b> {item.detail}
                      </span>
                    </p>
                  ))}
                </div>
              </details>
            </article>
            );
          })}
        </div>
      </div>

      {visibleVerdicts.length > 0 && (
        <div>
          <div className="subpanel-head">
            <div>
              <h3>Conselho de especialistas (Agressivo · Neutro · Positivo)</h3>
              <p>
                Os três perfis partilham a mesma probabilidade base; o juiz exige maioria com voto neutro favorável, odd &gt; 1,40, edge ≥ 3% e EV ≥ 2%.
              </p>
            </div>
          </div>

          <div className="cards-list">
            {visibleVerdicts.map((v) => (
              <article className="clean-card" key={`debate-${v.matchId}`}>
                <div className="clean-card-head">
                  <div>
                    <strong>{v.match}</strong>
                    <span className="muted-inline">
                      {v.debates.length} mercados · {v.formContext}
                    </span>
                  </div>
                  <span className="verdict-label">{v.decision}</span>
                </div>
                <p className="card-body-text">{v.reason}</p>
                {v.selection && (
                  <p className="text-positive mono-num">
                    Escolha do juiz: {v.selection.market} · {pct(v.selection.probability)} · odd{" "}
                    {v.selection.odds.toFixed(2)} · EV {pct(v.selection.expectedValue)} · ¼-Kelly{" "}
                    {pct(v.selection.kellyFraction)}
                  </p>
                )}
                <details className="clean-details">
                  <summary>Ver debate completo dos especialistas</summary>
                  <div className="details-stack">
                    {v.debates.map((d) => (
                      <div className="details-block" key={`${d.market}-${d.judgeDecision}`}>
                        <strong>
                          {d.market} · {pct(d.probability)} ·{" "}
                          {d.odds === null ? "sem odds" : `odd ${d.odds.toFixed(2)}`} · Juiz:{" "}
                          {d.judgeDecision} ({d.consensusStrength})
                        </strong>
                        {d.agents.map((a) => (
                          <p key={a.stance}>
                            <b>{a.name}</b> ({a.vote}): {a.argument} —{" "}
                            <span className="muted-inline">{a.challenge}</span>
                          </p>
                        ))}
                        <small>{d.judgeReason}</small>
                      </div>
                    ))}
                  </div>
                </details>
              </article>
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="subpanel-head">
          <div>
            <h3>Relatórios detalhados e fiabilidade por encontro</h3>
            <p>
              Diagnóstico multi-pilar (amostra, forma, odds, coerência, contexto ESPN), entropia, fração Kelly e execução dos 8 módulos.
            </p>
          </div>
        </div>
        <div className="cards-list">
          {visibleReports.map((r) => {
            const rawMatch = matchById.get(r.matchId);
            const busy = Boolean(loadingIds[r.matchId]);
            return (
              <article className="clean-card" key={r.matchId}>
                <div className="clean-card-head">
                  <div>
                    <strong>{r.match}</strong>
                    <span className="muted-inline">
                      {r.league} · Fiabilidade{" "}
                      <b className="mono-num">{r.reliabilityScore}/100</b> ({r.reliabilityBreakdown.grade}) ·{" "}
                      {r.activeModules} módulos executados
                    </span>
                  </div>
                  <div className="toolbar-actions">
                    {rawMatch && !r.enriched && (
                      <button
                        type="button"
                        className="ghost-btn"
                        disabled={busy}
                        onClick={() => void enrichSingleMatch(rawMatch)}
                      >
                        <RefreshCw size={12} className={busy ? "spin" : ""} />
                        {busy ? "A carregar…" : "Aprofundar ESPN"}
                      </button>
                    )}
                    <span className="verdict-label">{r.decision}</span>
                  </div>
                </div>

                {r.forecastAvailable && r.probabilities && r.topPick ? (
                  <div className="stack-md">
                    <p className="card-body-text">
                      Previsão 1X2: Casa <b>{pct(r.probabilities.home)}</b> · Empate{" "}
                      <b>{pct(r.probabilities.draw)}</b> · Fora <b>{pct(r.probabilities.away)}</b> — Tendência:{" "}
                      <b>{r.topPick.label}</b>
                    </p>
                    {rawMatch?.consensus && (
                      <p className="card-body-text">
                        Só o nosso modelo: Casa <b>{pct(rawMatch.modelRaw.home)}</b> · Empate{" "}
                        <b>{pct(rawMatch.modelRaw.draw)}</b> · Fora <b>{pct(rawMatch.modelRaw.away)}</b>{" "}
                        · Acordo com o mercado {pct(rawMatch.consensus.marketAgreement)}
                        {rawMatch.consensus.highConfluence ? " · Alta confluência" : ""}
                      </p>
                    )}
                    {r.preMatchStudy && r.preMatchStudy.topOpportunities.length > 0 && (
                      <div className="subpanel-box">
                        <h4>
                          Estudo Multi-Mercado Pré-Jogo ({r.agentConsensus.totalAgents} agentes) · {r.preMatchStudy.tacticalProfile}
                        </h4>
                        <p className="muted-inline">
                          {r.preMatchStudy.studySummary} · xG aj.{" "}
                          <b className="mono-num">
                            {r.preMatchStudy.adjustedXg.home.toFixed(2)} – {r.preMatchStudy.adjustedXg.away.toFixed(2)}
                          </b>
                        </p>
                        <div className="signal-list">
                          {r.preMatchStudy.topOpportunities.slice(0, 4).map((opp, idx) => (
                            <div className="signal-row" key={`ih-pre-${r.matchId}-${opp.id}`}>
                              <div className="signal-main">
                                <strong className={idx === 0 ? "text-positive" : undefined}>
                                  {idx === 0 ? "★ " : ""}{opp.market} ({opp.category}) — {opp.selection}
                                </strong>
                                <span>{opp.thesis}</span>
                              </div>
                              <div className="signal-nums">
                                <b className={idx === 0 ? "text-positive" : undefined}>
                                  {pct(opp.probability)}
                                  {opp.bookOdds ? ` @${opp.bookOdds.toFixed(2)}` : opp.fairOdds ? ` (@${opp.fairOdds.toFixed(2)})` : ""}
                                </b>
                                <span>
                                  {opp.confidenceLabel} {opp.studyScore}/100
                                  {opp.expectedValue !== null ? ` · EV ${opp.expectedValue >= 0 ? "+" : ""}${(opp.expectedValue * 100).toFixed(1)}%` : ""}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="card-body-text">
                    Prognóstico 1X2 indisponível: dados de forma ou histórico insuficientes.
                  </p>
                )}

                <div className="reliability-pillars mono-num">
                  <span>Amostra {r.reliabilityBreakdown.sampleScore}/20</span>
                  <span>Forma {r.reliabilityBreakdown.formScore}/20</span>
                  <span>Odds {r.reliabilityBreakdown.marketScore}/20</span>
                  <span>Coerência {r.reliabilityBreakdown.coherenceScore}/20</span>
                  <span>Contexto {r.reliabilityBreakdown.contextScore}/20</span>
                  {r.trustDiagnostics && (
                    <span>
                      Confiab. {r.trustDiagnostics.overallTrustScore}/100 ({r.trustDiagnostics.trustGrade})
                    </span>
                  )}
                  {r.trustDiagnostics?.crossModelAgreementPct !== null &&
                    r.trustDiagnostics?.crossModelAgreementPct !== undefined && (
                      <span>Acordo modelos {r.trustDiagnostics.crossModelAgreementPct}%</span>
                    )}
                  {r.entropyRatio !== null && (
                    <span>Entropia {(r.entropyRatio * 100).toFixed(0)}%</span>
                  )}
                  {r.overround !== null && (
                    <span>Margem {((r.overround - 1) * 100).toFixed(1)}%</span>
                  )}
                  {r.kellyFraction > 0 && (
                    <span className="text-positive">¼-Kelly {pct(r.kellyFraction)}</span>
                  )}
                </div>

                {r.trustDiagnostics && (r.trustDiagnostics.activeRisks.length > 0 || r.trustDiagnostics.protectiveAdjustments.length > 0) && (
                  <div className="card-meta-line">
                    {r.trustDiagnostics.activeRisks.length > 0 && (
                      <span className="text-warning">
                        Riscos: {r.trustDiagnostics.activeRisks.join(" · ")}
                      </span>
                    )}
                    {r.trustDiagnostics.protectiveAdjustments.length > 0 && (
                      <span>
                        Proteção: {r.trustDiagnostics.protectiveAdjustments.join(" · ")}
                      </span>
                    )}
                  </div>
                )}

                <details className="clean-details">
                  <summary>Ver relatório de módulos, forma e coerência</summary>
                  <div className="details-stack">
                    <div className="details-block">
                      <strong>Ritmo de golos e forma</strong>
                      <p>
                        xG total esperado: <b className="mono-num">{r.goalProfile.expectedTotal.toFixed(2)}</b> · Over 2,5:{" "}
                        <b className="mono-num">
                          {r.goalProfile.over25Prob !== null ? pct(r.goalProfile.over25Prob) : "—"}
                        </b>{" "}
                        · BTTS:{" "}
                        <b className="mono-num">
                          {r.goalProfile.bttsProb !== null ? pct(r.goalProfile.bttsProb) : "—"}
                        </b>
                      </p>
                      <p>
                        Casa ({r.formAnalysis.home.streak}) · Fora ({r.formAnalysis.away.streak})
                      </p>
                    </div>
                    {r.findings.map((f) => (
                      <p key={f.agent}>
                        <b>{f.agent}</b> (
                        {f.status === "executed"
                          ? "Executado"
                          : f.status === "waiting"
                            ? "A aguardar"
                            : "Sem dados"}
                        ): {f.summary}
                      </p>
                    ))}
                    <div className="details-block">
                      <strong>
                        Votação do Conselho de {r.agentConsensus.totalAgents} Agentes ({r.agentConsensus.consensusPct.toFixed(1)}% ·{" "}
                        {r.agentConsensus.votesForTop}/{r.agentConsensus.decisiveVotes} decisivos
                        {r.agentConsensus.meetsThreshold75 ? " · Acordo > 75%" : ""})
                      </strong>
                      {r.decorrelatedConsensus && (
                        <p className="muted-inline mt-xs">
                          {r.decorrelatedConsensus.summary}
                        </p>
                      )}
                      <div className="agent-vote-list">
                        {r.agentConsensus.votes.map((v) => (
                          <div className="agent-vote-row" key={v.id}>
                            <span className="agent-vote-name">{v.agent}</span>
                            <span className={`agent-vote-tag vote-${v.vote}`}>
                              {v.status === "waiting" ? "Espera" : v.vote}
                            </span>
                            <span className="agent-vote-reason">{v.reason}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                    {r.evolutionDiagnostics && (
                      <div className="details-block">
                        <strong>Diagnóstico Avançado (Elo · ZIP · Shin · AH · H2H · Fadiga)</strong>
                        {r.evolutionDiagnostics.elo?.eligible && (
                          <p className="mono-num">
                            Elo Dinâmico: {r.evolutionDiagnostics.elo.homeElo} (+
                            {r.evolutionDiagnostics.elo.homeFieldBonus} HFA) vs{" "}
                            {r.evolutionDiagnostics.elo.awayElo} ·{" "}
                            {pct(r.evolutionDiagnostics.elo.eloProbHome)} /{" "}
                            {pct(r.evolutionDiagnostics.elo.eloProbDraw)} /{" "}
                            {pct(r.evolutionDiagnostics.elo.eloProbAway)}
                          </p>
                        )}
                        {r.evolutionDiagnostics.shin && (
                          <p className="mono-num">
                            Shin sem viés favorito–zebra (z={r.evolutionDiagnostics.shin.z.toFixed(4)}):{" "}
                            {pct(r.evolutionDiagnostics.shin.home)} /{" "}
                            {pct(r.evolutionDiagnostics.shin.draw)} /{" "}
                            {pct(r.evolutionDiagnostics.shin.away)}
                          </p>
                        )}
                        {r.evolutionDiagnostics.asianHandicaps.length > 0 && (
                          <p className="mono-num">
                            Handicaps Asiáticos:{" "}
                            {r.evolutionDiagnostics.asianHandicaps
                              .slice(0, 4)
                              .map((ah) => `${ah.line} @${ah.fairOdds.toFixed(2)}`)
                              .join(" · ")}
                          </p>
                        )}
                        <p>{r.evolutionDiagnostics.h2h.note}</p>
                        {r.evolutionDiagnostics.twoLeg.isSecondLeg && (
                          <p>{r.evolutionDiagnostics.twoLeg.note}</p>
                        )}
                      </div>
                    )}
                    <div className="details-block">
                      <strong>
                        Auditoria de coerência ({r.marketAudit.checks} verificações):{" "}
                        {r.marketAudit.status === "coherent"
                          ? "Coerente"
                          : r.marketAudit.status === "warning"
                            ? "Incoerências detetadas"
                            : "Indisponível"}
                      </strong>
                      {r.marketAudit.issues.map((issue) => (
                        <p key={issue}>{issue}</p>
                      ))}
                    </div>
                  </div>
                </details>
              </article>
            );
          })}
        </div>
      </div>

        </>
      )}

      {hiddenReports > 0 && (
        <button type="button" className="secondary-btn" onClick={() => setReportLimit((n) => n + 10)}>
          Mostrar mais {Math.min(10, hiddenReports)} {Math.min(10, hiddenReports) === 1 ? "jogo" : "jogos"}
        </button>
      )}

      {scorecards.length > 0 && (
        <div>
          <div className="subpanel-head">
            <div>
              <h3>Auditoria retrospectiva de perfis</h3>
              <p>Comparação de limiares sobre previsões base já resolvidas.</p>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Mercado</th>
                  <th>Perfil</th>
                  <th>Limiar</th>
                  <th>Amostra</th>
                  <th>Acerto</th>
                  <th>Brier</th>
                  <th>ROI Flat</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {scorecards.map((s) => (
                  <tr key={`${s.market}-${s.stance}`}>
                    <td>
                      <strong>{s.market}</strong>
                    </td>
                    <td>{s.stance}</td>
                    <td className="mono-num">{pct(s.threshold)}</td>
                    <td className="mono-num">{s.observations}</td>
                    <td className="mono-num">{s.hitRate === null ? "—" : pct(s.hitRate)}</td>
                    <td className="mono-num">{s.brier === null ? "—" : s.brier.toFixed(4)}</td>
                    <td className="mono-num">{s.roi === null ? "—" : pct(s.roi)}</td>
                    <td>{s.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function CalibrationView({
  records,
  liveForecastRecords,
  agentLearningState,
}: {
  records: ForecastRecord[];
  liveForecastRecords: LiveForecastSnapshot[];
  agentLearningState?: AgentLearningState;
}) {
  const [subTab, setSubTab] = useState<CalibSubTab>("overview");
  const liveSummary = useMemo(
    () => summarizeLiveLedger(liveForecastRecords),
    [liveForecastRecords]
  );
  const metrics = useMemo(() => calculateForecastMetrics(records), [records]);
  const bins = useMemo(() => getForecastCalibrationBins(records, 5), [records]);
  const outcomeMetrics = getOutcomeCalibrationMetrics(records, 30);
  const leagues = getLeagueForecastMetrics(records);
  const temporal = getTemporalValidation(records);
  const marketMetrics = getMarketCalibrationMetrics(records);
  const leagueMarketMetrics = getLeagueMarketCalibrationMetrics(records, 30);
  const modelVersions = getModelVersionValidation(records, {
    trainFraction: 0.7,
    minimumTestSample: 20,
  });
  const degradationAlerts = getMarketDegradationAlerts(records, {
    windowSize: 30,
    minimumSample: 20,
  });
  const recoveryStatuses = getMarketRecoveryStatuses(records, {
    windowSize: 30,
    minimumSample: 20,
  });
  const tempScaling = useMemo(() => fitTemperatureScaling(records), [records]);
  const dmTest = useMemo(() => dieboldMarianoTest(records), [records]);
  const decomposition = useMemo(() => computeCalibrationDecomposition(records, 10), [records]);
  const clvTiming = useMemo(() => {
    if (typeof window === "undefined") {
      return { buckets: [], bestWindowByLeague: {} };
    }
    try {
      return computeOptimalTimingByLeague(loadTipJournal(window.localStorage));
    } catch {
      return { buckets: [], bestWindowByLeague: {} };
    }
  }, [records]);

  const calibrationChartData = useMemo(
    () =>
      bins.map((bin) => ({
        label: bin.label,
        previsto: Number((bin.meanConfidence * 100).toFixed(1)),
        observado: Number((bin.accuracy * 100).toFixed(1)),
        jogos: bin.count,
      })),
    [bins]
  );

  return (
    <div className="stack-lg">
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Previsões registadas</span>
          </div>
          <strong>{records.length}</strong>
          <small>Guardadas antes do início</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Resultados avaliados</span>
          </div>
          <strong>{metrics.observations}</strong>
          <small>Com marcador confirmado</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Brier Score 1X2</span>
          </div>
          <strong>{metrics.brier === null ? "—" : metrics.brier.toFixed(4)}</strong>
          <small>Menor é melhor (0 ideal)</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Log Loss 1X2</span>
          </div>
          <strong>{metrics.logLoss === null ? "—" : metrics.logLoss.toFixed(4)}</strong>
          <small>Penaliza excesso de confiança</small>
        </div>
      </div>

      <AICopilotCard
        task="performance_calibration"
        cacheKey={`calib:${records.length}:${metrics.observations}:${liveSummary.settled}:${agentLearningState?.settledCount ?? 0}`}
        title="Auditoria IA de Calibração & Modelos"
        subtitle="Interpreta Brier, Log Loss, Temperature Scaling, mercados degradados e evolução dos agentes."
        ctaLabel="Auditar Modelos com IA"
        buildContext={() =>
          buildPerformanceAiContext({
            scope: "calibration_and_agents",
            forecastMetrics: metrics,
            liveSummary,
            degradedMarkets: degradationAlerts
              .filter((a) => a.degraded)
              .map((a) => `${a.league} (${a.market})`),
            learningState: agentLearningState,
            tempScaling: {
              eligible: tempScaling.eligible,
              temperature: tempScaling.temperature,
              rawLogLoss: tempScaling.rawLogLoss,
              calibratedLogLoss: tempScaling.calibratedLogLoss,
            },
          })
        }
      />

      <div className="segmented-tabs" role="tablist" aria-label="Vistas de calibração">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "overview"}
          className={subTab === "overview" ? "seg-tab active" : "seg-tab"}
          onClick={() => setSubTab("overview")}
        >
          Calibração 1X2 e histórico
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "leagues"}
          className={subTab === "leagues" ? "seg-tab active" : "seg-tab"}
          onClick={() => setSubTab("leagues")}
        >
          Ligas e mercados
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "health"}
          className={subTab === "health" ? "seg-tab active" : "seg-tab"}
          onClick={() => setSubTab("health")}
        >
          Monitorização e versões ({degradationAlerts.filter((a) => a.degraded).length} alertas)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "live"}
          className={subTab === "live" ? "seg-tab active" : "seg-tab"}
          onClick={() => setSubTab("live")}
        >
          Auditoria Live ({liveSummary.total})
        </button>
      </div>

      {subTab !== "live" && (metrics.observations === 0 ? (
        <div className="empty-box">
          <ChartNoAxesCombined size={26} />
          <h4>A aguardar previsões resolvidas</h4>
          <p>
            O registo começa automaticamente quando a aplicação observa jogos por começar e termina quando os marcadores finais chegam da ESPN.
          </p>
        </div>
      ) : (
        <>
          {subTab === "overview" && (
            <div className="stack-lg">
              {calibrationChartData.length > 0 && (
                <div className="chart-box">
                  <div className="subpanel-head">
                    <div>
                      <h3>Curva de calibração: confiança prevista vs acerto real (%)</h3>
                      <p>Quanto mais próximas estiverem as duas linhas, melhor calibrado está o modelo.</p>
                    </div>
                  </div>
                  <div className="chart-area-wrap">
                    <ResponsiveContainer width="100%" height={220} minWidth={0} debounce={80}>
                      <LineChart
                        data={calibrationChartData}
                        margin={CALIBRATION_CHART_MARGIN}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                        <XAxis dataKey="label" height={30} stroke="var(--text-muted)" fontSize={12} />
                        <YAxis width={46} stroke="var(--text-muted)" fontSize={12} unit="%" domain={CALIBRATION_Y_DOMAIN} />
                        <Tooltip contentStyle={CALIBRATION_TOOLTIP_STYLE} />
                        <Line
                          type="monotone"
                          dataKey="previsto"
                          name="Confiança prevista (%)"
                          stroke="var(--info)"
                          strokeWidth={2}
                          dot={CALIBRATION_DOT}
                        />
                        <Line
                          type="monotone"
                          dataKey="observado"
                          name="Acerto observado (%)"
                          stroke="var(--accent)"
                          strokeWidth={2.5}
                          dot={CALIBRATION_DOT}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              <div>
                <div className="subpanel-head">
                  <div>
                    <h3>Decomposição de Murphy (Brier) &amp; ECE / MCE</h3>
                    <p>
                      Separa erro de calibração (Reliability ↓), capacidade discriminativa (Resolution ↑) e incerteza base dos resultados.
                    </p>
                  </div>
                </div>
                <div className="kpi-grid">
                  <div className="kpi-card">
                    <div className="kpi-head">
                      <span>ECE / MCE (10 faixas)</span>
                    </div>
                    <strong className="mono-num">
                      {decomposition.ece !== null ? `${(decomposition.ece * 100).toFixed(2)}%` : "—"}
                      {decomposition.mce !== null ? ` · máx ${(decomposition.mce * 100).toFixed(1)}%` : ""}
                    </strong>
                    <small>Erro esperado / máximo de calibração</small>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-head">
                      <span>Reliability (Calibração ↓)</span>
                    </div>
                    <strong className="mono-num">
                      {decomposition.reliability !== null ? decomposition.reliability.toFixed(4) : "—"}
                    </strong>
                    <small>Desvio médio face à frequência real</small>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-head">
                      <span>Resolution (Discriminação ↑)</span>
                    </div>
                    <strong className="mono-num text-positive">
                      {decomposition.resolution !== null ? decomposition.resolution.toFixed(4) : "—"}
                    </strong>
                    <small>
                      Incerteza base: {decomposition.uncertainty !== null ? decomposition.uncertainty.toFixed(4) : "—"}
                    </small>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-head">
                      <span>Viés de confiança</span>
                    </div>
                    <strong
                      className={`mono-num ${
                        decomposition.overconfidenceBias !== null && Math.abs(decomposition.overconfidenceBias) > 0.04
                          ? "text-warning"
                          : ""
                      }`}
                    >
                      {decomposition.overconfidenceBias !== null
                        ? `${decomposition.overconfidenceBias >= 0 ? "+" : ""}${(decomposition.overconfidenceBias * 100).toFixed(2)} p.p.`
                        : "—"}
                    </strong>
                    <small>
                      {decomposition.overconfidenceBias === null
                        ? "—"
                        : decomposition.overconfidenceBias > 0.025
                          ? "Sobreconfiança detetada"
                          : decomposition.overconfidenceBias < -0.025
                            ? "Subconfiança conservadora"
                            : "Alinhado com frequência real"}
                    </small>
                  </div>
                </div>
              </div>

              <div>
                <div className="subpanel-head">
                  <div>
                    <h3>Faixas de confiança (Wilson 95%)</h3>
                    <p>Sinaliza excesso de confiança apenas com pelo menos 20 jogos na faixa.</p>
                  </div>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Faixa</th>
                        <th>Jogos</th>
                        <th>Previsto</th>
                        <th>Observado</th>
                        <th>Diferença</th>
                        <th>Intervalo 95%</th>
                        <th>Diagnóstico</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bins.map((bin) => (
                        <tr key={bin.label}>
                          <td>{bin.label}</td>
                          <td className="mono-num">{bin.count}</td>
                          <td className="mono-num">{(bin.meanConfidence * 100).toFixed(1)}%</td>
                          <td className="mono-num">{(bin.accuracy * 100).toFixed(1)}%</td>
                          <td className="mono-num">
                            {bin.confidenceGap >= 0 ? "+" : ""}
                            {(bin.confidenceGap * 100).toFixed(1)} p.p.
                          </td>
                          <td className="mono-num">
                            {(bin.accuracyLower * 100).toFixed(1)}% – {(bin.accuracyUpper * 100).toFixed(1)}%
                          </td>
                          <td>
                            {bin.overconfident
                              ? "Excesso de confiança"
                              : bin.eligible
                                ? "Sem alerta"
                                : "A acumular amostra"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <div className="subpanel-head">
                  <div>
                    <h3>Calibração por resultado (Casa / Empate / Fora)</h3>
                  </div>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Resultado</th>
                        <th>Jogos</th>
                        <th>Prob. média</th>
                        <th>Freq. real</th>
                        <th>Intervalo 95%</th>
                        <th>Brier</th>
                        <th>Log Loss</th>
                        <th>Amostra</th>
                      </tr>
                    </thead>
                    <tbody>
                      {outcomeMetrics.map((row) => (
                        <tr key={row.outcome}>
                          <td>
                            {row.outcome === "home"
                              ? "Vitória casa"
                              : row.outcome === "draw"
                                ? "Empate"
                                : "Vitória fora"}
                          </td>
                          <td className="mono-num">{row.observations}</td>
                          <td className="mono-num">
                            {row.meanProbability === null ? "—" : pct(row.meanProbability)}
                          </td>
                          <td className="mono-num">
                            {row.observedRate === null ? "—" : pct(row.observedRate)}
                          </td>
                          <td className="mono-num">
                            {row.wilsonLower === null || row.wilsonUpper === null
                              ? "—"
                              : `${pct(row.wilsonLower)} – ${pct(row.wilsonUpper)}`}
                          </td>
                          <td className="mono-num">
                            {row.brier === null ? "—" : row.brier.toFixed(4)}
                          </td>
                          <td className="mono-num">
                            {row.logLoss === null ? "—" : row.logLoss.toFixed(4)}
                          </td>
                          <td>{row.eligible ? "Suficiente" : "A acumular"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <div className="subpanel-head">
                  <div>
                    <h3>Últimas 30 previsões capturadas</h3>
                  </div>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Jogo</th>
                        <th>Casa</th>
                        <th>Empate</th>
                        <th>Fora</th>
                        <th>Resultado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {records
                        .slice(-30)
                        .reverse()
                        .map((x) => (
                          <tr key={x.id}>
                            <td>
                              <strong>{x.match}</strong>
                              <small>
                                {x.league} · {new Date(x.kickoff).toLocaleDateString("pt-PT")}
                              </small>
                            </td>
                            <td className="mono-num">{pct(x.home)}</td>
                            <td className="mono-num">{pct(x.draw)}</td>
                            <td className="mono-num">{pct(x.away)}</td>
                            <td>
                              {x.result === "home"
                                ? "Casa"
                                : x.result === "draw"
                                  ? "Empate"
                                  : x.result === "away"
                                    ? "Fora"
                                    : "Pendente"}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {subTab === "leagues" && (
            <div className="stack-lg">
              <div>
                <div className="subpanel-head">
                  <div>
                    <h3>Desempenho por competição</h3>
                    <p>Mínimo de 20 jogos resolvidos para avaliação estável.</p>
                  </div>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Liga</th>
                        <th>Jogos</th>
                        <th>Acerto 1X2</th>
                        <th>Brier</th>
                        <th>Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {leagues.map((row) => (
                        <tr key={row.league}>
                          <td>
                            <strong>{row.league}</strong>
                          </td>
                          <td className="mono-num">{row.observations}</td>
                          <td className="mono-num">
                            {row.accuracy === null ? "—" : pct(row.accuracy)}
                          </td>
                          <td className="mono-num">
                            {row.brier === null ? "—" : row.brier.toFixed(4)}
                          </td>
                          <td>
                            {row.eligible ? "Amostra atingida" : "Amostra insuficiente"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <div className="subpanel-head">
                  <div>
                    <h3>Desempenho por mercado secundário</h3>
                    <p>Amostra mínima de 30 resultados resolvidos.</p>
                  </div>
                </div>
                {marketMetrics.length === 0 ? (
                  <div className="empty-box">Ainda não existem previsões de mercados secundários resolvidas.</div>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Mercado</th>
                          <th>Jogos</th>
                          <th>Acerto</th>
                          <th>Brier</th>
                          <th>Log Loss</th>
                          <th>Amostra</th>
                        </tr>
                      </thead>
                      <tbody>
                        {marketMetrics.map((row) => (
                          <tr key={row.market}>
                            <td>
                              <strong>{row.market}</strong>
                            </td>
                            <td className="mono-num">{row.observations}</td>
                            <td className="mono-num">
                              {row.accuracy === null ? "—" : pct(row.accuracy)}
                            </td>
                            <td className="mono-num">
                              {row.brier === null ? "—" : row.brier.toFixed(4)}
                            </td>
                            <td className="mono-num">
                              {row.logLoss === null ? "—" : row.logLoss.toFixed(4)}
                            </td>
                            <td>{row.eligible ? "Suficiente" : "A acumular"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {leagueMarketMetrics.length > 0 && (
                <div>
                  <div className="subpanel-head">
                    <div>
                      <h3>Calibração cruzada (Liga × Mercado)</h3>
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Liga</th>
                          <th>Mercado</th>
                          <th>Jogos</th>
                          <th>Brier</th>
                          <th>Log Loss</th>
                          <th>Estado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {leagueMarketMetrics.map((row) => (
                          <tr key={`${row.league}-${row.market}`}>
                            <td>{row.league}</td>
                            <td>{row.market}</td>
                            <td className="mono-num">{row.observations}</td>
                            <td className="mono-num">
                              {row.brier === null ? "—" : row.brier.toFixed(4)}
                            </td>
                            <td className="mono-num">
                              {row.logLoss === null ? "—" : row.logLoss.toFixed(4)}
                            </td>
                            <td>{row.eligible ? "Suficiente" : "A acumular"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {subTab === "health" && (
            <div className="stack-lg">
              <div className="two-col-grid">
                <div className="mini-stat">
                  <span>Validação temporal · Treino (70%)</span>
                  <strong>{temporal.trainCount} jogos</strong>
                  <small>
                    {temporal.train.brier === null
                      ? "Sem amostra"
                      : `Brier ${temporal.train.brier.toFixed(4)}`}
                  </small>
                </div>
                <div className="mini-stat">
                  <span>Validação temporal · Teste (30%)</span>
                  <strong>{temporal.testCount} jogos</strong>
                  <small>
                    {temporal.test.brier === null
                      ? "Sem amostra"
                      : `Brier ${temporal.test.brier.toFixed(4)}`}
                  </small>
                </div>
              </div>

              <div className="two-col-grid">
                <div className="mini-stat">
                  <span>Temperature Scaling pós-treino</span>
                  <strong className="mono-num">
                    {tempScaling.eligible ? `T = ${tempScaling.temperature.toFixed(2)}` : `${tempScaling.sample}/15 jogos`}
                  </strong>
                  <small>
                    {tempScaling.eligible && tempScaling.rawLogLoss !== null && tempScaling.calibratedLogLoss !== null
                      ? `Log Loss ${tempScaling.rawLogLoss.toFixed(4)} → ${tempScaling.calibratedLogLoss.toFixed(4)} (Δ -${tempScaling.improvement.toFixed(4)})`
                      : "Requer ≥15 previsões resolvidas para calibrar temperatura."}
                  </small>
                </div>
                <div className="mini-stat">
                  <span>Teste Diebold–Mariano vs Mercado</span>
                  <strong className="mono-num">
                    {dmTest.eligible && dmTest.statistic !== null
                      ? `z = ${dmTest.statistic.toFixed(2)} (p=${dmTest.pValue?.toFixed(3)})`
                      : `${dmTest.sample}/15 jogos c/ odds`}
                  </strong>
                  <small>{dmTest.note}</small>
                </div>
              </div>

              <div>
                <div className="subpanel-head">
                  <div>
                    <h3>Curva ótima de timing CLV por competição</h3>
                    <p>Compara desempenho médio contra fecho por janela horária antes do kickoff.</p>
                  </div>
                </div>
                {clvTiming.buckets.length === 0 ? (
                  <div className="empty-box">
                    Sem tips liquidadas com odd de fecho registada para calcular a curva de timing CLV.
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Liga</th>
                          <th>Janela</th>
                          <th>Entradas</th>
                          <th>CLV Médio</th>
                          <th>Taxa +CLV</th>
                        </tr>
                      </thead>
                      <tbody>
                        {clvTiming.buckets.map((b) => (
                          <tr key={`${b.league}-${b.bucket}`}>
                            <td>
                              <strong>{b.league}</strong>
                            </td>
                            <td className="mono-num">{b.bucket}</td>
                            <td className="mono-num">{b.observations}</td>
                            <td
                              className={
                                b.avgClv > 0 ? "mono-num text-positive" : "mono-num text-warning"
                              }
                            >
                              {b.avgClv >= 0 ? "+" : ""}
                              {(b.avgClv * 100).toFixed(2)}%
                            </td>
                            <td className="mono-num">{pct(b.positiveClvRate)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div>
                <div className="subpanel-head">
                  <div>
                    <h3>Comparação entre versões do modelo</h3>
                  </div>
                </div>
                {modelVersions.length === 0 ? (
                  <div className="empty-box">Ainda não existem versões com previsões resolvidas.</div>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Versão</th>
                          <th>Resolvidos</th>
                          <th>Treino</th>
                          <th>Teste</th>
                          <th>Brier Teste</th>
                          <th>Log Loss</th>
                          <th>Acerto</th>
                        </tr>
                      </thead>
                      <tbody>
                        {modelVersions.map((row) => (
                          <tr key={row.modelVersion}>
                            <td className="mono-num">{row.modelVersion}</td>
                            <td className="mono-num">{row.totalResolved}</td>
                            <td className="mono-num">{row.trainCount}</td>
                            <td className="mono-num">{row.testCount}</td>
                            <td className="mono-num">
                              {row.testBrier === null ? "—" : row.testBrier.toFixed(4)}
                            </td>
                            <td className="mono-num">
                              {row.testLogLoss === null ? "—" : row.testLogLoss.toFixed(4)}
                            </td>
                            <td className="mono-num">
                              {row.testAccuracy === null ? "—" : pct(row.testAccuracy)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div>
                <div className="subpanel-head">
                  <div>
                    <h3>Monitorização de degradação e recuperação</h3>
                    <p>Compara os últimos 30 resultados resolvidos com a janela anterior.</p>
                  </div>
                </div>
                {degradationAlerts.length === 0 ? (
                  <div className="empty-box">
                    São necessários pelo menos 20 resultados em duas janelas consecutivas por liga e mercado.
                  </div>
                ) : (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Liga</th>
                          <th>Mercado</th>
                          <th>Amostra ant.</th>
                          <th>Amostra rec.</th>
                          <th>Δ Brier</th>
                          <th>Δ Log Loss</th>
                          <th>Estado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {degradationAlerts.map((row) => (
                          <tr key={`${row.league}-${row.market}`}>
                            <td>{row.league}</td>
                            <td>{row.market}</td>
                            <td className="mono-num">{row.previousObservations}</td>
                            <td className="mono-num">{row.recentObservations}</td>
                            <td className="mono-num">
                              {row.brierDelta >= 0 ? "+" : ""}
                              {row.brierDelta.toFixed(4)}
                            </td>
                            <td className="mono-num">
                              {row.logLossDelta >= 0 ? "+" : ""}
                              {row.logLossDelta.toFixed(4)}
                            </td>
                            <td>
                              {row.degraded ? "Degradação detetada" : "Sem alerta"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {recoveryStatuses.length > 0 && (
                  <div className="table-wrap mt-md">
                    <table>
                      <thead>
                        <tr>
                          <th>Liga</th>
                          <th>Mercado</th>
                          <th>Brier ref.</th>
                          <th>Brier rec.</th>
                          <th>Log Loss ref.</th>
                          <th>Log Loss rec.</th>
                          <th>Estado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {recoveryStatuses.map((row) => (
                          <tr key={`${row.league}-${row.market}`}>
                            <td>{row.league}</td>
                            <td>{row.market}</td>
                            <td className="mono-num">{row.baselineBrier.toFixed(4)}</td>
                            <td className="mono-num">{row.recoveryBrier.toFixed(4)}</td>
                            <td className="mono-num">{row.baselineLogLoss.toFixed(4)}</td>
                            <td className="mono-num">{row.recoveryLogLoss.toFixed(4)}</td>
                            <td>
                              {row.status === "recovered" ? "Recuperado" : "Em recuperação"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      ))}

      {subTab === "live" && (
        <div className="stack-lg">
          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-head">
                <span>Snapshots Live capturados</span>
              </div>
              <strong>{liveSummary.total}</strong>
              <small>
                {liveSummary.pending} em curso · {liveSummary.settled} resolvidos · {liveSummary.voided} nulos
              </small>
            </div>
            <div className="kpi-card">
              <div className="kpi-head">
                <span>Taxa de Acerto Live</span>
              </div>
              <strong>{liveSummary.hitRate === null ? "—" : pct(liveSummary.hitRate)}</strong>
              <small>
                {liveSummary.hits}/{liveSummary.settled} acertos · Conf. média{" "}
                {liveSummary.avgProb === null ? "—" : pct(liveSummary.avgProb)}
              </small>
            </div>
            <div className="kpi-card">
              <div className="kpi-head">
                <span>Brier Score Live</span>
              </div>
              <strong>{liveSummary.brier === null ? "—" : liveSummary.brier.toFixed(4)}</strong>
              <small>
                Gap calibração:{" "}
                {liveSummary.calibrationGapPp === null
                  ? "—"
                  : `${liveSummary.calibrationGapPp >= 0 ? "+" : ""}${liveSummary.calibrationGapPp.toFixed(1)} p.p.`}
              </small>
            </div>
            <div className="kpi-card">
              <div className="kpi-head">
                <span>Log Loss Live</span>
              </div>
              <strong>{liveSummary.logLoss === null ? "—" : liveSummary.logLoss.toFixed(4)}</strong>
              <small>
                {liveSummary.degradedCategories.length > 0
                  ? `Categorias penalizadas: ${liveSummary.degradedCategories.join(", ")}`
                  : "Nenhuma categoria degradada ativa"}
              </small>
            </div>
          </div>

          {liveSummary.total === 0 ? (
            <div className="empty-box">
              Ainda não existem prognósticos ao vivo registados. Os snapshots são capturados automaticamente nas janelas 0-45&apos;, 45-70&apos; e 70-89&apos; sempre que há jogos em direto com estudo válido (fiabilidade ≥ 50/100) e liquidados quando os jogos terminam.
            </div>
          ) : (
            <>
              <div>
                <div className="subpanel-head">
                  <div>
                    <h3>Calibração por janela de minuto live</h3>
                    <p>Compara acerto real, probabilidade prevista média e Brier Score em cada fase da partida.</p>
                  </div>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Janela</th>
                        <th>Resolvidos</th>
                        <th>Acertos</th>
                        <th>Taxa Acerto</th>
                        <th>Prob. Média</th>
                        <th>Gap</th>
                        <th>Brier</th>
                      </tr>
                    </thead>
                    <tbody>
                      {liveSummary.byWindow.map((w) => (
                        <tr key={w.key}>
                          <td><strong>{w.key}</strong></td>
                          <td className="mono-num">{w.settled}</td>
                          <td className="mono-num">{w.hits}</td>
                          <td className="mono-num">{w.hitRate === null ? "—" : pct(w.hitRate)}</td>
                          <td className="mono-num">{w.avgProb === null ? "—" : pct(w.avgProb)}</td>
                          <td className="mono-num">
                            {w.calibrationGapPp === null
                              ? "—"
                              : `${w.calibrationGapPp >= 0 ? "+" : ""}${w.calibrationGapPp.toFixed(1)} p.p.`}
                          </td>
                          <td className="mono-num">{w.brier === null ? "—" : w.brier.toFixed(4)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {liveSummary.byCategory.length > 0 && (
                <div>
                  <div className="subpanel-head">
                    <div>
                      <h3>Auditoria por categoria de mercado live</h3>
                      <p>Categorias com Brier &gt; 0,27 ou desvio &lt; -12 p.p. em ≥12 registos sofrem penalização automática no ranking ao vivo.</p>
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Categoria</th>
                          <th>Resolvidos</th>
                          <th>Acerto</th>
                          <th>Prob. Média</th>
                          <th>Brier</th>
                          <th>Estado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {liveSummary.byCategory.map((c) => (
                          <tr key={c.key}>
                            <td><strong>{c.key}</strong></td>
                            <td className="mono-num">{c.settled}</td>
                            <td className="mono-num">{c.hitRate === null ? "—" : pct(c.hitRate)}</td>
                            <td className="mono-num">{c.avgProb === null ? "—" : pct(c.avgProb)}</td>
                            <td className="mono-num">{c.brier === null ? "—" : c.brier.toFixed(4)}</td>
                            <td className={c.degraded ? "text-warning" : "text-positive"}>
                              {c.degraded ? "Penalizada (-14 pts)" : "Normal"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div>
                <div className="subpanel-head">
                  <div>
                    <h3>Últimos snapshots live auditados</h3>
                  </div>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Jogo</th>
                        <th>Janela</th>
                        <th>Mercado</th>
                        <th>Prob.</th>
                        <th>Marcador cap. → Final</th>
                        <th>Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {liveForecastRecords
                        .slice(-20)
                        .reverse()
                        .map((rec) => (
                          <tr key={rec.id}>
                            <td>
                              <strong>{rec.match}</strong>
                              <small className="muted-inline block-sub">{rec.league}</small>
                            </td>
                            <td className="mono-num">{rec.minuteWindow} ({rec.minute}&apos;)</td>
                            <td>{rec.market} — {rec.selection}</td>
                            <td className="mono-num">{pct(rec.probability)}</td>
                            <td className="mono-num">
                              {rec.scoreAtForecast.home}–{rec.scoreAtForecast.away} →{" "}
                              {rec.finalScore ? `${rec.finalScore.home}–${rec.finalScore.away}` : "em jogo"}
                            </td>
                            <td
                              className={
                                rec.status === "settled"
                                  ? rec.outcome === 1
                                    ? "text-positive"
                                    : "text-warning"
                                  : undefined
                              }
                            >
                              {rec.status === "pending"
                                ? "Pendente"
                                : rec.status === "void"
                                  ? "Nulo"
                                  : rec.outcome === 1
                                    ? "Ganho"
                                    : "Perdido"}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      <div className="notice-box">
        <ShieldCheck size={16} />
        <span>
          Todas as métricas de calibração são descritivas e ficam guardadas localmente neste navegador (e sincronizadas com o servidor local). A auditoria live penaliza apenas categorias que degradem estatisticamente.
        </span>
      </div>
    </div>
  );
}

function HistoricalDatabaseView() {
  const [records, setRecords] = useState<StoredHistoricalResult[]>(() =>
    typeof window === "undefined" ? [] : loadHistoricalResults(window.localStorage)
  );
  const [json, setJson] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [syncLeague, setSyncLeague] = useState<string>("por.1");
  const [tableLeague, setTableLeague] = useState<string>("por.1");
  const teamTable = useMemo(
    () => buildHistoricalTeamTable(records, tableLeague),
    [records, tableLeague]
  );
  const [syncEnd, setSyncEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [syncStart, setSyncStart] = useState(() =>
    new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10)
  );

  const refresh = () => setRecords(loadHistoricalResults(window.localStorage));

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncBus = () => setRecords(loadHistoricalResults(window.localStorage));
    window.addEventListener("marb0ro:state-updated", syncBus);
    window.addEventListener("marb0ro:hydrated", syncBus);
    return () => {
      window.removeEventListener("marb0ro:state-updated", syncBus);
      window.removeEventListener("marb0ro:hydrated", syncBus);
    };
  }, []);

  const handleSync = async () => {
    setBusy(true);
    setMessage("");
    try {
      const report = await syncEspnHistoricalResults(
        window.localStorage,
        syncLeague,
        syncStart,
        syncEnd
      );
      refresh();
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
      setMessage(
        `ESPN: ${report.imported} novos resultados, ${report.duplicates} duplicados, ${report.successfulDays}/${report.requestedDays} dias consultados. Total guardado: ${report.total}.`
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Não foi possível sincronizar resultados ESPN."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleImport = () => {
    setBusy(true);
    setMessage("");
    try {
      const report = importHistoricalResults(window.localStorage, json);
      refresh();
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
      setJson("");
      setMessage(
        `Importação concluída: ${report.imported} novos, ${report.duplicates} duplicados, ${report.invalid} inválidos. Total: ${report.total}.`
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Não foi possível importar o histórico."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 25_000_000) {
      setMessage("O ficheiro excede o limite de 25 MB.");
      event.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setJson(typeof reader.result === "string" ? reader.result : "");
      setMessage("Ficheiro carregado. Confirma a importação para validar e guardar.");
    };
    reader.onerror = () => setMessage("Não foi possível ler o ficheiro selecionado.");
    reader.readAsText(file);
    event.target.value = "";
  };

  const handleExport = () => {
    try {
      const data = exportHistoricalResults(window.localStorage);
      const blob = new Blob([data], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "marb0ro-historico-resultados.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setMessage(`Exportação preparada: ${records.length} resultados.`);
    } catch {
      setMessage("Não foi possível exportar o histórico.");
    }
  };

  const byLeague = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of records) {
      counts.set(row.leagueId, (counts.get(row.leagueId) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [records]);

  return (
    <div className="stack-lg">
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Resultados guardados</span>
          </div>
          <strong>{records.length.toLocaleString("pt-PT")}</strong>
          <small>Neste navegador</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Competições com dados</span>
          </div>
          <strong>{byLeague.length}</strong>
          <small>Usados no modelo histórico</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Capacidade máxima</span>
          </div>
          <strong>50.000</strong>
          <small>Registos validados</small>
        </div>
      </div>

      <div className="two-col-grid">
        <div className="form-card">
          <h3>Sincronizar resultados da ESPN</h3>
          <p>Consulta resultados finalizados para uma competição e intervalo de até 31 dias.</p>

          <div className="field-col">
            <label htmlFor="sync-league">Competição</label>
            <select
              id="sync-league"
              value={syncLeague}
              onChange={(e) => setSyncLeague(e.target.value)}
              disabled={busy}
            >
              {COMPETITIONS.map((league) => (
                <option key={league.id} value={league.id}>
                  {league.name}
                </option>
              ))}
            </select>
          </div>

          <div className="two-col-grid">
            <div className="field-col">
              <label htmlFor="sync-start">Data inicial</label>
              <input
                id="sync-start"
                type="date"
                value={syncStart}
                max={syncEnd}
                onChange={(e) => setSyncStart(e.target.value)}
                disabled={busy}
              />
            </div>
            <div className="field-col">
              <label htmlFor="sync-end">Data final</label>
              <input
                id="sync-end"
                type="date"
                value={syncEnd}
                min={syncStart}
                onChange={(e) => setSyncEnd(e.target.value)}
                disabled={busy}
              />
            </div>
          </div>

          <button
            type="button"
            className="primary-btn"
            onClick={() => void handleSync()}
            disabled={busy || !syncStart || !syncEnd}
          >
            {busy ? "A consultar ESPN…" : "Sincronizar resultados"}
          </button>
        </div>

        <div className="form-card">
          <h3>Importar / Exportar JSON</h3>
          <p>Carrega ou descarrega cópias de segurança no formato versionado da aplicação.</p>

          <div className="toolbar-actions">
            <label className="secondary-btn file-btn">
              <Upload size={14} /> Selecionar JSON
              <input type="file" accept=".json,application/json" onChange={handleFile} />
            </label>
            <button
              type="button"
              className="secondary-btn"
              onClick={handleExport}
              disabled={records.length === 0}
            >
              <Download size={14} /> Exportar ({records.length})
            </button>
          </div>

          <textarea
            id="historical-json"
            value={json}
            onChange={(e) => setJson(e.target.value)}
            placeholder='Cola aqui o JSON com schema "marb0ro-historical-results/v1"...'
            rows={4}
          />
          <button
            type="button"
            className="primary-btn"
            onClick={handleImport}
            disabled={busy || !json.trim()}
          >
            Validar e importar
          </button>
        </div>
      </div>

      {message && (
        <div className="notice-box" role="status">
          <ShieldCheck size={16} />
          <span>{message}</span>
        </div>
      )}

      <div>
        <div className="subpanel-head">
          <div>
            <h3>Classificação do histórico local</h3>
          </div>
          <select
            aria-label="Competição a analisar"
            value={tableLeague}
            onChange={(e) => setTableLeague(e.target.value)}
          >
            {COMPETITIONS.map((league) => (
              <option key={league.id} value={league.id}>
                {league.name}
              </option>
            ))}
          </select>
        </div>

        {teamTable.length === 0 ? (
          <div className="empty-box">
            <Database size={24} />
            <h4>Sem resultados para esta competição</h4>
            <p>Sincroniza ou importa resultados confirmados acima para construir a classificação.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Equipa</th>
                  <th>J</th>
                  <th>V</th>
                  <th>E</th>
                  <th>D</th>
                  <th>GM</th>
                  <th>GS</th>
                  <th>DG</th>
                  <th>PTS</th>
                  <th>Forma</th>
                </tr>
              </thead>
              <tbody>
                {teamTable.map((team, index) => (
                  <tr key={team.team}>
                    <td className="mono-num">{index + 1}</td>
                    <td>
                      <strong>{team.team}</strong>
                    </td>
                    <td className="mono-num">{team.played}</td>
                    <td className="mono-num">{team.wins}</td>
                    <td className="mono-num">{team.draws}</td>
                    <td className="mono-num">{team.losses}</td>
                    <td className="mono-num">{team.goalsFor}</td>
                    <td className="mono-num">{team.goalsAgainst}</td>
                    <td className="mono-num">
                      {team.goalDifference > 0 ? `+${team.goalDifference}` : team.goalDifference}
                    </td>
                    <td className="mono-num">
                      <strong>{team.points}</strong>
                    </td>
                    <td>
                      <span className="form-chips">
                        {team.recentForm.map((item, i) => (
                          <span
                            key={i}
                            className={`form-chip ${item === "W" ? "win" : item === "D" ? "draw" : "loss"}`}
                          >
                            {item === "W" ? "V" : item === "D" ? "E" : "D"}
                          </span>
                        ))}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function AgentCatalogView({
  matchesCount,
  liveCount,
  opportunitiesCount,
  statusLabel,
}: {
  matchesCount: number;
  liveCount: number;
  opportunitiesCount: number;
  statusLabel: string;
}) {
  const [selectedPhase, setSelectedPhase] = useState("all");
  const [search, setSearch] = useState("");

  const filtered = useMemo(
    () =>
      AGENT_REGISTRY.filter(
        (agent) =>
          (selectedPhase === "all" || agent.phase === selectedPhase) &&
          (agent.name + " " + agent.family + " " + agent.responsibility)
            .toLowerCase()
            .includes(search.toLowerCase())
      ),
    [selectedPhase, search]
  );

  return (
    <div className="stack-lg">
      <div className="notice-box">
        <ShieldCheck size={16} />
        <span>
          Catálogo completo dos {AGENT_REGISTRY.length} especialistas organizados em {AGENT_PHASES.length} fases, com {RUNTIME_AGENT_COUNT} agentes autónomos em execução condicional ({RUNTIME_PREGAME_COUNT} pré-jogo + {RUNTIME_LIVE_COUNT} em direto). Apenas os módulos com dados reais disponíveis na ESPN executam cálculo ({matchesCount} jogos no feed · {liveCount} em direto · {opportunitiesCount} sinais · {statusLabel}).
        </span>
      </div>

      <div className="filter-bar">
        <div className="segmented-tabs">
          <button
            type="button"
            className={selectedPhase === "all" ? "seg-tab active" : "seg-tab"}
            onClick={() => setSelectedPhase("all")}
          >
            Todas <span className="tab-num">{AGENT_REGISTRY.length}</span>
          </button>
          {AGENT_PHASES.map((phase) => (
            <button
              type="button"
              key={phase.id}
              className={selectedPhase === phase.id ? "seg-tab active" : "seg-tab"}
              onClick={() => setSelectedPhase(phase.id)}
            >
              {phase.name}
            </button>
          ))}
        </div>

        <div className="inline-search">
          <Search size={15} />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Procurar especialista (ex.: xG, odds)…"
            aria-label="Procurar especialista"
          />
        </div>
      </div>

      {AGENT_PHASES.filter(
        (phase) => selectedPhase === "all" || phase.id === selectedPhase
      ).map((phase) => {
        const group = filtered.filter((agent) => agent.phase === phase.id);
        if (!group.length) return null;
        return (
          <div key={phase.id} className="stack-md">
            <div className="subpanel-head">
              <div>
                <h3>
                  {phase.name} — {phase.supervisor}
                </h3>
                <p>{phase.description}</p>
              </div>
              <span className="status-text">{group.length} especialistas</span>
            </div>
            <div className="catalog-grid">
              {group.map((agent) => (
                <article className="clean-card" key={agent.id}>
                  <div className="clean-card-head">
                    <strong>{agent.name}</strong>
                    <span className="muted-inline">{agent.family}</span>
                  </div>
                  <p className="card-body-text">{agent.responsibility}</p>
                  <small className="muted-inline">
                    {agent.method} · Requer: {agent.requires.join(", ")}
                  </small>
                </article>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function InnovationsRoadmapView() {
  const [pillar, setPillar] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "Implementada" | "Em evolução">("all");
  const [search, setSearch] = useState("");

  const implementedCount = PROGNOSTIC_INNOVATIONS.filter(
    (item) => item.status === "Implementada"
  ).length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return PROGNOSTIC_INNOVATIONS.filter(
      (item) =>
        (pillar === "all" || item.pillar === pillar) &&
        (statusFilter === "all" || item.status === statusFilter) &&
        (!q ||
          `${item.id} ${item.title} ${item.detail} ${item.pillar} ${item.phase}`
            .toLowerCase()
            .includes(q))
    );
  }, [pillar, statusFilter, search]);

  return (
    <div className="stack-lg">
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Ideias catalogadas</span>
          </div>
          <strong>{PROGNOSTIC_INNOVATIONS.length}</strong>
          <small>{INNOVATION_PILLARS.length} pilares técnicos de engenharia</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Já implementadas na app</span>
          </div>
          <strong className="text-positive">{implementedCount}</strong>
          <small>
            {Math.round((implementedCount / PROGNOSTIC_INNOVATIONS.length) * 100)}% do plano ativo no motor
          </small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Em evolução / próximas fases</span>
          </div>
          <strong>{PROGNOSTIC_INNOVATIONS.length - implementedCount}</strong>
          <small>Sem promessas irreais ou dados inventados</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Visíveis no filtro</span>
          </div>
          <strong>{filtered.length}</strong>
          <small>Prontas para consulta e auditoria</small>
        </div>
      </div>

      <div className="filter-bar">
        <div className="filter-controls">
          <select
            value={pillar}
            onChange={(e) => setPillar(e.target.value)}
            aria-label="Filtrar por pilar de inovação"
          >
            <option value="all">Todos os pilares ({INNOVATION_PILLARS.length})</option>
            {INNOVATION_PILLARS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <div className="segmented-tabs" role="tablist" aria-label="Estado das ideias">
            {(["all", "Implementada", "Em evolução"] as const).map((st) => (
              <button
                type="button"
                key={st}
                role="tab"
                aria-selected={statusFilter === st}
                className={statusFilter === st ? "seg-tab active" : "seg-tab"}
                onClick={() => setStatusFilter(st)}
              >
                {st === "all" ? "Todas (100)" : st}
              </button>
            ))}
          </div>
        </div>

        <div className="inline-search">
          <Search size={15} />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Procurar ideia (ex.: Kelly, xG, 11, CLV)…"
            aria-label="Procurar ideia de prognóstico"
          />
        </div>
      </div>

      <div className="innovations-grid">
        {filtered.map((item) => (
          <article
            key={item.id}
            className={
              item.status === "Implementada" ? "innovation-card is-done" : "innovation-card"
            }
          >
            <div className="innovation-card-head">
              <span className="innovation-num mono-num">
                #{String(item.id).padStart(3, "0")}
              </span>
              <span className="innovation-meta">{item.phase} · Impacto {item.impact}</span>
              <span
                className={
                  item.status === "Implementada"
                    ? "innovation-status is-done"
                    : "innovation-status is-next"
                }
              >
                {item.status}
              </span>
            </div>
            <strong>{item.title}</strong>
            <p className="card-body-text">{item.detail}</p>
            <small className="muted-inline">{item.pillar}</small>
          </article>
        ))}
      </div>
    </div>
  );
}

function DailyAgentReportView({
  auditRecords,
  learningState,
  onRecalibrateLearning,
}: {
  auditRecords: DailyAgentPredictionRecord[];
  learningState?: AgentLearningState;
  onRecalibrateLearning?: () => void;
}) {
  const reports = useMemo(() => buildDailyAgentReports(auditRecords), [auditRecords]);
  const [selectedDate, setSelectedDate] = useState<string>(() => reports[0]?.date ?? "all");
  const [phaseFilter, setPhaseFilter] = useState<"all" | "pre" | "live">("all");
  const [learningPhaseTab, setLearningPhaseTab] = useState<"all" | "pre" | "live">("all");

  const activeDate =
    selectedDate === "all" || reports.some((r) => r.date === selectedDate)
      ? selectedDate
      : reports[0]?.date ?? "all";

  const scopedRecords = useMemo(() => {
    const base =
      activeDate === "all"
        ? auditRecords
        : auditRecords.filter((r) => r.date === activeDate);
    if (phaseFilter === "all") return base;
    return base.filter((r) => r.phase === phaseFilter);
  }, [auditRecords, activeDate, phaseFilter]);

  const activeReport: DailyAgentReport | null = useMemo(() => {
    if (!scopedRecords.length) return null;
    if (activeDate !== "all" && phaseFilter === "all") {
      return reports.find((r) => r.date === activeDate) ?? null;
    }
    const synthetic = buildDailyAgentReports(
      scopedRecords.map((r) => ({ ...r, date: activeDate === "all" ? "acumulado" : activeDate }))
    );
    return synthetic[0] ?? null;
  }, [scopedRecords, activeDate, phaseFilter, reports]);

  const agentStatsList = useMemo(() => {
    const all = Object.values(learningState?.agentStats ?? {});
    const filtered =
      learningPhaseTab === "all"
        ? all
        : all.filter((s) => s.phase === learningPhaseTab);
    return filtered.sort((a, b) => b.learnedWeight - a.learnedWeight || b.resolved - a.resolved);
  }, [learningState, learningPhaseTab]);

  const specialistStatsList = useMemo(
    () =>
      Object.values(learningState?.marketSpecialistStats ?? {}).sort(
        (a, b) => b.resolved - a.resolved || a.specialist.localeCompare(b.specialist)
      ),
    [learningState]
  );

  const leagueBiasList = useMemo(
    () =>
      Object.values(learningState?.leagueMarketBias ?? {})
        .filter((b) => b.resolved >= 5)
        .sort((a, b) => a.calibrationGapPp - b.calibrationGapPp),
    [learningState]
  );

  const liveCategoryList = useMemo(
    () =>
      Object.values(learningState?.liveCategoryBias ?? {}).sort(
        (a, b) => b.resolved - a.resolved
      ),
    [learningState]
  );

  const currentIdx = reports.findIndex((r) => r.date === activeDate);

  const handleExportCsv = () => {
    const csv = exportDailyReportsCsv(reports);
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `marb0ro-relatorio-agentes-${activeDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const reinforcedCount = Object.values(learningState?.agentStats ?? {}).filter(
    (a) => a.status === "reforçado"
  ).length;
  const penalizedCount = Object.values(learningState?.agentStats ?? {}).filter(
    (a) => a.status === "penalizado"
  ).length;
  const evolutionSeries = useMemo(
    () => buildAgentEvolutionSeries(auditRecords, phaseFilter),
    [auditRecords, phaseFilter]
  );

  return (
    <div className="stack-lg">
      <div className="notice-box success">
        <BrainCircuit size={16} />
        <span>
          <strong>Ciclo fechado de aprendizagem ativo:</strong>{" "}
          {learningState && learningState.settledCount > 0
            ? `${learningState.settledCount} prognósticos resolvidos (${learningState.preSettledCount} pré-jogo · ${learningState.liveSettledCount} live). ${reinforcedCount} agente(s) reforçado(s), ${penalizedCount} penalizado(s) por erros; temperatura ${learningState.temperatureActive ? `T=${learningState.temperature.toFixed(2)} ativa` : "T=1.00 (em calibração até 20 resolvidos)"}${
                learningState.recentWindowHitRate !== null
                  ? ` · Últimos 15 jogos: ${pct(learningState.recentWindowHitRate)}${
                      learningState.recentWindowBrier !== null
                        ? ` (Brier ${learningState.recentWindowBrier.toFixed(3)})`
                        : ""
                    }${
                      learningState.recentDeltaBrier !== null
                        ? ` · Δ Brier ${learningState.recentDeltaBrier >= 0 ? "+" : ""}${learningState.recentDeltaBrier.toFixed(3)} vs base`
                        : ""
                    }`
                  : ""
              }.${learningState.lastLesson ? ` Última lição: ${learningState.lastLesson}` : ""}`
            : "Os prognósticos pré-jogo e live são registados automaticamente por data. Assim que cada jogo termina, os agentes acertados ganham peso e os que falharem são penalizados automaticamente."}
        </span>
      </div>

      <div className="filter-bar">
        <div className="filter-controls">
          <button
            type="button"
            className="secondary-btn"
            disabled={activeDate === "all" || currentIdx < 0 || currentIdx >= reports.length - 1}
            onClick={() => {
              if (currentIdx >= 0 && currentIdx < reports.length - 1) {
                setSelectedDate(reports[currentIdx + 1].date);
              }
            }}
          >
            Dia anterior
          </button>

          <select
            value={activeDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            aria-label="Selecionar data do relatório histórico"
          >
            <option value="all">Histórico acumulado ({reports.length} dias)</option>
            {reports.map((rep) => (
              <option key={rep.date} value={rep.date}>
                {rep.dateLabel} · {rep.won}V / {rep.lost}D ({rep.total} jogos)
              </option>
            ))}
          </select>

          <button
            type="button"
            className="secondary-btn"
            disabled={activeDate === "all" || currentIdx <= 0}
            onClick={() => {
              if (currentIdx > 0) setSelectedDate(reports[currentIdx - 1].date);
            }}
          >
            Dia seguinte
          </button>

          <div className="segmented-tabs" role="tablist" aria-label="Filtrar por fase do prognóstico">
            {(["all", "pre", "live"] as const).map((ph) => (
              <button
                type="button"
                key={ph}
                role="tab"
                aria-selected={phaseFilter === ph}
                className={phaseFilter === ph ? "seg-tab active" : "seg-tab"}
                onClick={() => setPhaseFilter(ph)}
              >
                {ph === "all" ? "Todos" : ph === "pre" ? "Pré-jogo" : "Live"}
              </button>
            ))}
          </div>
        </div>

        <div className="toolbar-actions">
          {onRecalibrateLearning && (
            <button type="button" className="secondary-btn" onClick={onRecalibrateLearning}>
              <RefreshCw size={14} /> Recalibrar pesos
            </button>
          )}
          <button
            type="button"
            className="secondary-btn"
            disabled={!reports.length}
            onClick={handleExportCsv}
          >
            <Download size={14} /> Exportar CSV
          </button>
        </div>
      </div>

      {!auditRecords.length || !activeReport ? (
        <div className="empty-box">
          <ChartNoAxesCombined size={26} />
          <h4>Ainda sem histórico diário registado</h4>
          <p>
            A aplicação captura automaticamente cada prognóstico pré-jogo e cada estudo live validado. À medida que os jogos terminam, o relatório diário separa acertos, erros e causas-raiz.
          </p>
        </div>
      ) : (
        <>
          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-head">
                <span>Prognósticos ({activeDate === "all" ? "acumulado" : activeReport.dateLabel})</span>
              </div>
              <strong className="mono-num">{activeReport.total}</strong>
              <small>
                {activeReport.settled} resolvidos · {activeReport.pending} em aberto
              </small>
            </div>
            <div className="kpi-card">
              <div className="kpi-head">
                <span>Acertados / Errados</span>
              </div>
              <strong className="mono-num">
                <span className="text-positive">{activeReport.won}</span> /{" "}
                <span className="text-negative">{activeReport.lost}</span>
              </strong>
              <small>
                Acerto:{" "}
                {activeReport.hitRate !== null ? pct(activeReport.hitRate) : "—"} · Pré{" "}
                {activeReport.preWon}V/{activeReport.preLost}D · Live {activeReport.liveWon}V/
                {activeReport.liveLost}D
              </small>
            </div>
            <div className="kpi-card">
              <div className="kpi-head">
                <span>Brier &amp; Calibração</span>
              </div>
              <strong className="mono-num">
                {activeReport.brier !== null ? activeReport.brier.toFixed(4) : "—"}
              </strong>
              <small>
                Gap{" "}
                {activeReport.calibrationGapPp !== null
                  ? `${activeReport.calibrationGapPp >= 0 ? "+" : ""}${activeReport.calibrationGapPp.toFixed(1)} p.p.`
                  : "—"}
              </small>
            </div>
            <div className="kpi-card">
              <div className="kpi-head">
                <span>Retorno Simulado (1u)</span>
              </div>
              <strong
                className={
                  activeReport.simulatedProfitUnits !== null
                    ? activeReport.simulatedProfitUnits >= 0
                      ? "mono-num text-positive"
                      : "mono-num text-negative"
                    : "mono-num"
                }
              >
                {activeReport.simulatedProfitUnits !== null
                  ? `${activeReport.simulatedProfitUnits >= 0 ? "+" : ""}${activeReport.simulatedProfitUnits.toFixed(2)}u`
                  : "—"}
              </strong>
              <small>
                {activeReport.topErrorCause
                  ? `Principal erro: ${activeReport.topErrorCause}`
                  : `${activeReport.pricedCount} jogos com odd avaliada`}
              </small>
            </div>
          </div>

          {activeReport.lessonsSummary.length > 0 && (
            <div className="notice-box">
              <Sparkles size={16} />
              <div>
                <strong>Aprendizagens registadas a partir dos erros:</strong>{" "}
                {activeReport.lessonsSummary.join(" · ")}
              </div>
            </div>
          )}

          <AICopilotCard
            task="daily_postmortem"
            cacheKey={`postmortem:${activeDate}:${phaseFilter}:${activeReport.settled}:${activeReport.won}:${activeReport.lost}:${learningState?.settledCount ?? 0}`}
            title={`Autópsia IA · ${activeDate === "all" ? "Histórico acumulado" : activeReport.dateLabel}`}
            subtitle="Cruza taxa de acerto pré-jogo vs live, causas-raiz dos erros, pesos aprendidos e desvios por liga."
            questionPlaceholder="Ex.: Onde concentrar ajustes entre pré-jogo e live?"
            compact
            buildContext={() =>
              buildDailyPostMortemAiContext({
                scopeLabel: activeDate === "all" ? "Histórico acumulado" : activeReport.dateLabel,
                phaseFilter,
                report: activeReport,
                learningState,
                topAgents: agentStatsList,
                topSpecialists: specialistStatsList,
                leagueBiases: leagueBiasList,
              })
            }
          />

          {evolutionSeries.length >= 2 && (
            <section className="subpanel">
              <div className="subpanel-head">
                <div>
                  <h3>Evolução de Acerto &amp; Brier Score</h3>
                  <p>
                    Acompanhamento cronológico da taxa de acerto (%) e erro probabilístico (Brier — quanto menor, melhor).
                  </p>
                </div>
                <div className="evolution-legend-row mono-num">
                  <span className="text-positive">Acerto (%)</span>
                  <span className="muted-inline">·</span>
                  <span className="legend-brier">Brier Score</span>
                </div>
              </div>
              <div className="chart-area-wrap-sm">
                <ResponsiveContainer width="100%" height={200} minWidth={0} debounce={80}>
                  <LineChart data={evolutionSeries} margin={EVOLUTION_CHART_MARGIN}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                    <XAxis dataKey="label" height={30} stroke="var(--text-muted)" fontSize={11} />
                    <YAxis
                      yAxisId="hit"
                      width={44}
                      domain={EVOLUTION_HIT_DOMAIN}
                      stroke="var(--accent)"
                      fontSize={11}
                      tickFormatter={formatEvolutionHitTick}
                    />
                    <YAxis
                      yAxisId="brier"
                      orientation="right"
                      width={46}
                      domain={EVOLUTION_BRIER_DOMAIN}
                      stroke="var(--info)"
                      fontSize={11}
                      tickFormatter={formatEvolutionBrierTick}
                    />
                    <Tooltip
                      contentStyle={EVOLUTION_TOOLTIP_STYLE}
                      formatter={formatEvolutionTooltip}
                    />
                    <Line
                      yAxisId="hit"
                      type="monotone"
                      dataKey="hitRatePct"
                      name="Acerto"
                      stroke="var(--accent)"
                      strokeWidth={2}
                      dot={EVOLUTION_DOT}
                      activeDot={EVOLUTION_ACTIVE_DOT}
                    />
                    <Line
                      yAxisId="brier"
                      type="monotone"
                      dataKey="brier"
                      name="Brier"
                      stroke="var(--info)"
                      strokeWidth={2}
                      dot={EVOLUTION_DOT}
                      activeDot={EVOLUTION_ACTIVE_DOT}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </section>
          )}

          <div className="daily-split-grid">
            <section className="subpanel">
              <div className="subpanel-head">
                <div>
                  <h3 className="text-positive">
                    <CheckCircle2 size={16} className="inline-icon" /> O que foi acertado (
                    {activeReport.wonItems.length})
                  </h3>
                  <p>Prognósticos confirmados no marcador final que reforçaram os respetivos agentes.</p>
                </div>
              </div>

              {activeReport.wonItems.length === 0 ? (
                <div className="empty-box">Sem prognósticos acertados resolvidos neste filtro.</div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Fase</th>
                        <th>Jogo</th>
                        <th>Mercado previsto</th>
                        <th className="num-col">Prob.</th>
                        <th className="num-col">Marcador</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeReport.wonItems.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <strong>{item.phase === "pre" ? "Pré-jogo" : "Live"}</strong>
                            <small>{item.minuteWindow ?? item.date}</small>
                          </td>
                          <td>
                            <strong>{item.match}</strong>
                            <small>{item.league}</small>
                          </td>
                          <td>
                            <strong className="text-positive">{item.market}</strong>
                            <small>{item.selection}</small>
                          </td>
                          <td className="mono-num num-col">
                            <strong>{pct(item.probability)}</strong>
                            {item.odds ? <small>@{item.odds.toFixed(2)}</small> : null}
                          </td>
                          <td className="mono-num num-col">
                            <strong>
                              {item.finalScore
                                ? `${item.finalScore.home}–${item.finalScore.away}`
                                : "—"}
                            </strong>
                            {item.phase === "live" && item.scoreAtForecast ? (
                              <small>
                                cap. {item.scoreAtForecast.home}–{item.scoreAtForecast.away}
                              </small>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="subpanel">
              <div className="subpanel-head">
                <div>
                  <h3 className="text-negative">
                    <XCircle size={16} className="inline-icon" /> O que foi errado (
                    {activeReport.lostItems.length})
                  </h3>
                  <p>Falhas auditadas com causa-raiz e ajuste automático aplicado aos agentes.</p>
                </div>
              </div>

              {activeReport.lostItems.length === 0 ? (
                <div className="empty-box">Sem falhas registadas neste filtro.</div>
              ) : (
                <div className="cards-list">
                  {activeReport.lostItems.map((item) => {
                    const wrongAgents = item.votes
                      .filter(
                        (v) =>
                          v.status === "executed" &&
                          v.vote !== "neutro" &&
                          item.actualOutcome &&
                          v.vote !== item.actualOutcome
                      )
                      .slice(0, 4)
                      .map((v) => v.agent);
                    return (
                      <article key={item.id} className="daily-error-card">
                        <div className="daily-error-head">
                          <div>
                            <span className="muted-label">
                              {item.phase === "pre"
                                ? `Pré-jogo · ${item.league}`
                                : `Live (${item.minuteWindow ?? `${item.minute}'`}) · ${item.league}`}
                            </span>
                            <strong>{item.match}</strong>
                          </div>
                          <div className="daily-error-score mono-num">
                            <span>
                              Previsto: <b>{item.market}</b> ({pct(item.probability)})
                            </span>
                            <small>
                              Final:{" "}
                              {item.finalScore
                                ? `${item.finalScore.home}–${item.finalScore.away}`
                                : "—"}
                              {item.phase === "live" && item.scoreAtForecast
                                ? ` (cap. ${item.scoreAtForecast.home}–${item.scoreAtForecast.away})`
                                : ""}
                            </small>
                          </div>
                        </div>
                        <div className="daily-error-cause">
                          <strong className="text-warning">
                            Causa-raiz: {item.rootCauseLabel ?? "Leitura direcional contrariada"}
                          </strong>
                        </div>
                        {item.lessonNote && <p className="card-body-text">{item.lessonNote}</p>}
                        {wrongAgents.length > 0 && (
                          <small className="muted-inline">
                            Agentes desalinhados penalizados: {wrongAgents.join(", ")}
                          </small>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {activeReport.pendingItems.length > 0 && (
            <details className="clean-details">
              <summary>
                Prognósticos em aberto neste período ({activeReport.pendingItems.length})
              </summary>
              <div className="table-wrap mt-md">
                <table>
                  <thead>
                    <tr>
                      <th>Fase</th>
                      <th>Jogo</th>
                      <th>Mercado previsto</th>
                      <th className="num-col">Prob.</th>
                      <th className="num-col">Fiabilidade</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeReport.pendingItems.slice(0, 25).map((item) => (
                      <tr key={item.id}>
                        <td>{item.phase === "pre" ? "Pré-jogo" : `Live ${item.minute ?? ""}'`}</td>
                        <td>
                          <strong>{item.match}</strong>
                          <small>{item.league}</small>
                        </td>
                        <td>
                          <strong>{item.market}</strong>
                          <small>{item.selection}</small>
                        </td>
                        <td className="mono-num num-col">{pct(item.probability)}</td>
                        <td className="mono-num num-col">{item.reliabilityScore}/100</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}

          <section className="subpanel">
            <div className="subpanel-head">
              <div>
                <h3>Aprendizagem dos agentes — pesos adaptativos</h3>
                <p>
                  Cada agente começa com peso 1,00×. Acertos recorrentes reforçam o voto até 1,40×; erros repetidos reduzem influência até 0,45×.
                </p>
              </div>
              <div className="segmented-tabs" role="tablist" aria-label="Fase dos pesos">
                {(["all", "pre", "live"] as const).map((ph) => (
                  <button
                    type="button"
                    key={ph}
                    role="tab"
                    aria-selected={learningPhaseTab === ph}
                    className={learningPhaseTab === ph ? "seg-tab active" : "seg-tab"}
                    onClick={() => setLearningPhaseTab(ph)}
                  >
                    {ph === "all" ? "Todas" : ph === "pre" ? "Pré-jogo" : "Live"}
                  </button>
                ))}
              </div>
            </div>

            {agentStatsList.length === 0 ? (
              <div className="empty-box">
                Os pesos por agente aparecem assim que houver jogos resolvidos no histórico diário.
              </div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Agente</th>
                      <th>Fase</th>
                      <th className="num-col">V / D</th>
                      <th className="num-col">Acerto</th>
                      <th className="num-col">Brier</th>
                      <th className="num-col">Peso aprendido</th>
                      <th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {agentStatsList.map((st) => (
                      <tr key={st.key}>
                        <td>
                          <strong>{st.agent}</strong>
                          <small>{st.family}</small>
                        </td>
                        <td>{st.phase === "pre" ? "Pré-jogo" : "Live"}</td>
                        <td className="mono-num num-col">
                          {st.wins}/{st.losses} ({st.resolved})
                        </td>
                        <td className="mono-num num-col">{pct(st.hitRate)}</td>
                        <td className="mono-num num-col">{st.brier.toFixed(4)}</td>
                        <td className="mono-num num-col">
                          <strong
                            className={
                              st.learnedWeight >= 1.06
                                ? "text-positive"
                                : st.learnedWeight <= 0.94
                                  ? "text-negative"
                                  : ""
                            }
                          >
                            {st.learnedWeight.toFixed(2)}×
                          </strong>
                        </td>
                        <td>
                          <span
                            className={
                              st.status === "reforçado"
                                ? "text-positive"
                                : st.status === "penalizado"
                                  ? "text-negative"
                                  : "muted-inline"
                            }
                          >
                            {st.status === "reforçado"
                              ? "Reforçado"
                              : st.status === "penalizado"
                                ? "Penalizado"
                                : "Neutro"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {specialistStatsList.length > 0 && (
            <section className="subpanel">
              <div className="subpanel-head">
                <div>
                  <h3>Aprendizagem dos especialistas por mercado</h3>
                  <p>Probabilidades de cada especialista avaliadas contra o desfecho real do respetivo mercado. Amostras inferiores a 20 permanecem neutras.</p>
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Liga · Especialista · Mercado</th>
                      <th>Fase</th>
                      <th className="num-col">Amostra</th>
                      <th className="num-col">Acerto</th>
                      <th className="num-col">Brier</th>
                      <th className="num-col">Peso</th>
                      <th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {specialistStatsList.map((st) => (
                      <tr key={st.key}>
                        <td><strong>{st.league} · {st.specialist}</strong><small>{st.market}</small></td>
                        <td>{st.phase === "pre" ? "Pré-jogo" : "Live"}</td>
                        <td className="mono-num num-col">{st.resolved}</td>
                        <td className="mono-num num-col">{pct(st.hitRate)}</td>
                        <td className="mono-num num-col">{st.brier.toFixed(4)}</td>
                        <td className="mono-num num-col">{st.learnedWeight.toFixed(2)}×</td>
                        <td>
                          <span className={st.status === "degradada" ? "text-negative" : st.status === "validada" ? "text-positive" : "muted-inline"}>
                            {st.status === "degradada" ? "Degradada" : st.status === "validada" ? "Validada" : "Provisória"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {(leagueBiasList.length > 0 || liveCategoryList.length > 0) && (
            <div className="daily-split-grid">
              {leagueBiasList.length > 0 && (
                <section className="subpanel">
                  <div className="subpanel-head">
                    <div>
                      <h3>Correção por liga e mercado</h3>
                      <p>Comprime probabilidades quando há sobreconfiança histórica.</p>
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Liga · Mercado</th>
                          <th className="num-col">Amostra</th>
                          <th className="num-col">Acerto vs Prev.</th>
                          <th className="num-col">Multiplicador</th>
                        </tr>
                      </thead>
                      <tbody>
                        {leagueBiasList.slice(0, 10).map((b) => (
                          <tr key={b.key}>
                            <td>
                              <strong>
                                {b.league} · {b.market}
                              </strong>
                            </td>
                            <td className="mono-num num-col">{b.resolved}</td>
                            <td className="mono-num num-col">
                              {pct(b.actualHitRate)} vs {pct(b.expectedHitRate)}
                            </td>
                            <td className="mono-num num-col">
                              <strong
                                className={
                                  b.status === "sobreconfiante" ? "text-warning" : "text-positive"
                                }
                              >
                                ×{b.probMultiplier.toFixed(2)}
                              </strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {liveCategoryList.length > 0 && (
                <section className="subpanel">
                  <div className="subpanel-head">
                    <div>
                      <h3>Aprendizagem por categoria Live</h3>
                      <p>Ajusta automaticamente a pontuação e probabilidade de cada categoria.</p>
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Categoria Live</th>
                          <th className="num-col">V / Total</th>
                          <th className="num-col">Brier</th>
                          <th className="num-col">Ajuste score</th>
                        </tr>
                      </thead>
                      <tbody>
                        {liveCategoryList.map((c) => (
                          <tr key={c.category}>
                            <td>
                              <strong>{c.category}</strong>
                            </td>
                            <td className="mono-num num-col">
                              {c.wins}/{c.resolved} ({pct(c.actualHitRate)})
                            </td>
                            <td className="mono-num num-col">{c.brier.toFixed(3)}</td>
                            <td className="mono-num num-col">
                              <strong
                                className={
                                  c.scoreAdjustment < 0
                                    ? "text-negative"
                                    : c.scoreAdjustment > 0
                                      ? "text-positive"
                                      : ""
                                }
                              >
                                {c.scoreAdjustment > 0 ? `+${c.scoreAdjustment}` : c.scoreAdjustment}{" "}
                                pts
                              </strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}


