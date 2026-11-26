import { useMemo } from "react";
import { Activity, AlertTriangle, ArrowRight, ArrowUpRight, BrainCircuit, CheckCircle2, Crosshair, Database, Gauge, RefreshCw, ShieldCheck, Sparkles, Target, Ticket, Users } from "lucide-react";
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
import { superviseForecast } from "../lib/supervisor";
import { buildDailyBriefingAiContext } from "../lib/ai-copilot";
import { buildHighAccuracyCorePicks } from "../lib/high-accuracy";
import AICopilotCard from "./AICopilotCard";
import LiveValueCalculator from "./LiveValueCalculator";
import { MatchCard } from "./MatchCenter";
import { pct, type ForecastRecord, type Page, type SlipPick } from "../types";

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

  const highAccuracyScan = useMemo(
    () =>
      buildHighAccuracyCorePicks(matches, {
        records: forecastRecords,
        agentContexts,
        minProbability: 0.74,
        minHistoricalMatches: 20,
        maxPerMatch: 1,
      }),
    [matches, forecastRecords, agentContexts]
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
    ? new Date(board.generatedAt).toLocaleTimeString("pt-PT", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

  const latestDailyReport = useMemo(() => {
    const reports = buildDailyAgentReports(agentAuditRecords);
    return reports.find((r) => r.settled > 0) ?? reports[0] ?? null;
  }, [agentAuditRecords]);

  return (
    <div className="stack-lg">
      <section className="hero-banner">
        <div className="hero-main">
          <div className="kicker-text">
            Inteligência Desportiva · {new Date().toLocaleDateString("pt-PT", { weekday: "long", day: "2-digit", month: "long" })}
          </div>
          <h2>Decisões claras com base estatística verificável.</h2>
          <p>
            Acompanha jogos reais da ESPN, cruza o modelo Dixon–Coles ajustado ao histórico de cada liga com o mercado justo sem margem e audita cada previsão ao longo do tempo.
          </p>
          <div className="hero-actions">
            <button type="button" className="primary-btn" onClick={() => setPage("Jogos e mercados")}>
              Explorar jogos e mercados <ArrowRight size={16} />
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={onBootstrapHistory}
              disabled={historyBootstrapping || historyDetailSyncing || !matches.length}
            >
              <Database size={16} className={historyBootstrapping ? "spin" : ""} />
              {historyBootstrapping
                ? "A sincronizar histórico…"
                : "Sincronizar histórico das ligas"}
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={onSyncHistoricalStats}
              disabled={historyDetailSyncing || historyBootstrapping || !matches.length}
            >
              <Database size={16} className={historyDetailSyncing ? "spin" : ""} />
              {historyDetailSyncing ? "A recolher cantos/cartões…" : "Sincronizar cantos e cartões"}
            </button>
          </div>
          {historyDetailStatus && <p className="muted-label" role="status">{historyDetailStatus}</p>}
        </div>

        <div className="hero-summary">
          <div className="hero-summary-head">
            <span className="muted-label">Estado do feed e base histórica</span>
            <button type="button" className="ghost-btn" onClick={refresh} disabled={refreshing}>
              <RefreshCw size={14} className={refreshing ? "spin" : ""} />
              {refreshing ? "A atualizar…" : "Atualizar"}
            </button>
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
            <span>{statusLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{COMPETITIONS.length} competições</span>
            <span aria-hidden="true">·</span>
            <span>Atualizado {lastUpdate}</span>
          </div>
        </div>
      </section>

      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Jogos no calendário</span>
            <Activity size={17} />
          </div>
          <strong>{loading ? "—" : matches.length}</strong>
          <small>{liveCount} em direto agora</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Prognóstico histórico</span>
            <Database size={17} />
          </div>
          <strong>{loading ? "—" : historicalModelCount}</strong>
          <small>{historyCount.toLocaleString("pt-PT")} jogos guardados</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Com odds 1X2 publicadas</span>
            <Target size={17} />
          </div>
          <strong>{loading ? "—" : pricedCount}</strong>
          <small>{confluenceRanking.filter((m) => m.consensus?.highConfluence).length} em alta confluência</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Core ≥74% / +EV</span>
            <Gauge size={17} />
          </div>
          <strong className="mono-num">
            {highAccuracyScan.picks.length} · {actionableVerdicts.filter((x) => x.report.recommendation.action === "apostar").length}
          </strong>
          <small>
            {highAccuracyScan.eliteCount} Elite ≥80% · {consensus75Verdicts.length} consenso &gt;75% · {scan.candidates.length} +EV
          </small>
        </div>
      </section>

      <section className="daily-teaser-bar">
        <div className="daily-teaser-info">
          <BrainCircuit size={18} className="text-positive" />
          <div>
            <strong>
              Histórico Diário &amp; Aprendizagem dos Agentes{" "}
              {latestDailyReport ? `(${latestDailyReport.dateLabel})` : ""}
            </strong>
            <span className="mono-num">
              {latestDailyReport
                ? `${latestDailyReport.won} acertado(s) · ${latestDailyReport.lost} errado(s) · ${latestDailyReport.pending} em aberto${
                    agentLearningState && agentLearningState.settledCount > 0
                      ? ` · ${agentLearningState.settledCount} resolvidos (T=${agentLearningState.temperature.toFixed(2)}${
                          agentLearningState.recentWindowHitRate !== null
                            ? ` · Últ. 15: ${pct(agentLearningState.recentWindowHitRate)}`
                            : ""
                        }${
                          agentLearningState.recentDeltaBrier !== null
                            ? ` · Δ Brier ${agentLearningState.recentDeltaBrier >= 0 ? "+" : ""}${agentLearningState.recentDeltaBrier.toFixed(3)}`
                            : ""
                        })`
                      : ""
                  }`
                : "Captura automática pré-jogo e live ativa; os acertos e erros ficam registados dia a dia."}
            </span>
          </div>
        </div>
        <button
          type="button"
          className="secondary-btn"
          onClick={() => (onOpenDailyReport ? onOpenDailyReport() : setPage("Modelos e auditoria"))}
        >
          Ver Relatório Diário <ArrowRight size={15} />
        </button>
      </section>

      <AICopilotCard
        task="daily_briefing"
        cacheKey={`daily:${board?.generatedAt ?? ""}:${matches.length}:${liveCount}:${highAccuracyScan.picks.length}:${consensus75Verdicts.length}`}
        title="Briefing IA do Dia"
        subtitle="Resumo tático dos jogos em direto, consenso >75%, Core ≥74% e melhores oportunidades multi-mercado."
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

      <section className="panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Conselho dos {RUNTIME_PREGAME_COUNT} Agentes Pré-Jogo</span>
            <h3>Consenso &gt; 75% dos Agentes ({consensus75Verdicts.length})</h3>
            <p>
              Sempre que mais de 75% dos agentes decisivos (mín. 4 votos decisivos e ≥ 3 a favor) convergem no mesmo desfecho, o jogo surge aqui — mesmo antes da publicação final de odds.
            </p>
          </div>
          <button type="button" className="link-btn" onClick={() => setPage("Jogos e mercados")}>
            Filtrar em Jogos <ArrowRight size={15} />
          </button>
        </div>

        {loading && !preMatches.length ? (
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
                        {report.league} · {new Date(report.kickoff).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}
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
                    <span>Neutros/Espera: {ac.breakdown.neutro + (ac.totalAgents - ac.executedAgents)}</span>
                    {modelProb !== null && <span>Modelo: {pct(modelProb)}</span>}
                    <span>Fiab.: {report.reliabilityScore}/100</span>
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
        )}
      </section>

      {topPreMatchOpportunities.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <span className="eyebrow">Mestres Multi-Mercado Pré-Jogo</span>
              <h3>Top {topPreMatchOpportunities.length} Oportunidades Pré-Live em Todos os Mercados</h3>
              <p>
                Varre 1X2, Dupla Hipótese, Handicap Asiático/DNB, Totais Mais/Menos (incluindo linha ESPN), Ambas Marcam, Golos por Equipa e Baliza Inviolada com filtragem anti-armadilha.
              </p>
            </div>
            <button type="button" className="link-btn" onClick={() => setPage("Modelos e auditoria")}>
              Ver estudo dos {RUNTIME_PREGAME_COUNT} agentes <ArrowRight size={15} />
            </button>
          </div>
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
                        {new Date(item.report.kickoff).toLocaleTimeString("pt-PT", {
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
                    <span>Rank: {item.compositeRankScore}</span>
                    <span>Estudo: {item.bestPick.studyScore}/100</span>
                    <span>Fiab.: {item.report.reliabilityScore}/100</span>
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
                      {item.match && item.bestPick.bookOdds !== null && (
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
                              odds: item.bestPick.bookOdds!,
                              probability: item.bestPick.probability,
                            })
                          }
                        >
                          <Ticket size={13} />
                          {inSlip ? "No Boletim" : `@ ${item.bestPick.bookOdds.toFixed(2)}`}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {liveMatches.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <span className="eyebrow">Acompanhamento em tempo real</span>
              <h3>Em Direto — Estudo Individual &amp; Melhores Oportunidades ({liveMatches.length})</h3>
              <p>
                Ranking global dos jogos ao vivo com maior score de estudo multi-mercado, momentum recente e telemetria verificada, além da calculadora instantânea +EV e ¼-Kelly para validar odds da sua casa.
              </p>
            </div>
            <button type="button" className="link-btn" onClick={() => setPage("Jogos e mercados")}>
              Abrir centro live <ArrowRight size={15} />
            </button>
          </div>

          {topLiveOpportunities.length > 0 && (
            <div className="subpanel-box mb-md">
              <div className="clean-card-head">
                <div>
                  <span className="eyebrow">Ranking Transversal Live</span>
                  <h4>Top {topLiveOpportunities.length} Melhores Oportunidades Live Agora</h4>
                </div>
                <span className="muted-inline mono-num">
                  Ordenado por Score Estudo × Fiabilidade Telemetria (≥ 52/100)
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
                    <div className="card-meta-line mono-num">
                      <span>Rank: {item.compositeRankScore}</span>
                      <span>Estudo: {item.bestPick.studyScore}/100</span>
                      <span>Fiab.: {item.report.reliabilityScore}/100</span>
                    </div>
                    <div className="top-live-actions">
                      <span className="muted-inline">{item.bestPick.category} · {item.report.liveStudy?.paceLabel}</span>
                      {onInspectMatch && (
                        <button
                          type="button"
                          className="secondary-btn xray-trigger-btn"
                          onClick={() => onInspectMatch(item.match.id)}
                        >
                          <Crosshair size={13} />
                          Raio-X &amp; +EV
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
                    <div className="subpanel-box">
                      {bestPick ? (
                        <>
                          <div className="clean-card-head">
                            <div>
                              <span className="muted-label">
                                Estudo Live · {bestPick.category} · {study.paceLabel} (×{study.paceRatio.toFixed(2)})
                              </span>
                              <strong className="text-positive">
                                Melhor prognóstico: {bestPick.market} — {bestPick.selection}
                              </strong>
                            </div>
                            <span className="verdict-action-tag is-bet mono-num">
                              {pct(bestPick.probability)}
                              {bestPick.fairOdds ? ` · @${bestPick.fairOdds.toFixed(2)}` : ""}
                            </span>
                          </div>
                          <p className="card-body-text">{bestPick.thesis}</p>
                          <div className="card-meta-line mono-num">
                            <span>Confiança: {bestPick.confidenceLabel} ({bestPick.studyScore}/100)</span>
                            <span>Δ Live: {bestPick.liveShiftPp >= 0 ? "+" : ""}{bestPick.liveShiftPp.toFixed(1)} p.p.</span>
                            {study.topOpportunities.length > 1 && (
                              <span>
                                Alt.: {study.topOpportunities.slice(1, 3).map((o) => `${o.market} (${pct(o.probability)})`).join(" · ")}
                              </span>
                            )}
                          </div>
                        </>
                      ) : (
                        <p className="muted-inline">
                          {study.blockedReason ?? study.studySummary}
                        </p>
                      )}
                    </div>
                  )}

                  {study && study.topOpportunities.length > 0 && (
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
                        : "A sincronizar alinhamentos…"}
                      {fc ? ` · Final proj. ${fc.projectedFinal.home.toFixed(2)}–${fc.projectedFinal.away.toFixed(2)}` : ""}
                    </span>
                  </div>

                  {(fc?.varFreezeAlert || fc?.scoreReconciled === false) && (
                    <div className="text-warning">
                      {fc.varFreezeAlert
                        ? "Congelamento VAR ativo — leitura em espera."
                        : "Marcador vs timeline em reconciliação."}
                    </div>
                  )}

                  {fc?.recentMomentum && (
                    <div className="muted-inline">
                      Momentum recente ({fc.recentMomentum.windowMinutes}&apos;): {fc.recentMomentum.summary}
                    </div>
                  )}

                  {fc?.liveFactors && fc.liveFactors.length > 0 && (
                    <div className="muted-inline">
                      Fatores live ativos: {fc.liveFactors.join(" · ")}
                    </div>
                  )}

                  {events.length > 0 ? (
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
                  ) : (
                    <div className="muted-inline">Sem cartões, golos ou substituições registados até ao momento.</div>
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
                Ver todos os {liveMatches.length} jogos em direto <ArrowRight size={14} />
              </button>
            </div>
          )}
        </section>
      )}

      <section className="panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Veredicto dos Agentes e Supervisor</span>
            <h3>Em quem apostar hoje e porquê</h3>
            <p>
              Recomendação direta gerada pelos agentes (Dixon–Coles histórico, consenso mercado, ¼-Kelly e contexto ESPN Summary). Quando não há margem matemática suficiente, os agentes dizem explicitamente para não apostar.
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
              {agentBatchBusy ? "A aprofundar ESPN…" : "Atualizar contexto ESPN"}
            </button>
            <button type="button" className="link-btn" onClick={() => setPage("Modelos e auditoria")}>
              Ver todos os agentes <ArrowRight size={15} />
            </button>
          </div>
        </div>

        {loading && !preMatches.length ? (
          <OverviewSkeletonGrid count={2} />
        ) : !preMatches.length ? (
          <div className="empty-box">
            Não há jogos por iniciar nesta data; o veredicto pré-jogo aguarda novos encontros.
          </div>
        ) : actionableVerdicts.length === 0 ? (
          <div className="notice-box">
            <ShieldCheck size={16} />
            <span>
              Sem apostas recomendadas hoje ({preMatches.length} jogos analisados · {pricedCount} com odds 1X2). Nenhuma seleção atingiu simultaneamente +EV ≥ 2%, edge ≥ 3% e odd &gt; 1,40, nem alta confluência segura — disciplina estatística recomenda não apostar.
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
                        {report.league} · {new Date(report.kickoff).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}
                        {report.enriched ? " · ESPN Summary ativo" : ""}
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
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Alta Probabilidade de Acerto · Anti-Degradação</span>
            <h3>Core Alta Precisão (≥ 74%)</h3>
            <p>
              Seleções pré-jogo de elevado acerto (1X, X2, Over 1,5, Under 3,5 e golos equipa) apenas com histórico Dixon–Coles ≥20 jogos e sem divergência ou degradação.
            </p>
          </div>
          <button type="button" className="link-btn" onClick={() => setPage("Scanner e simulador")}>
            Abrir scanner completo <ArrowRight size={15} />
          </button>
        </div>

        {loading && !preMatches.length ? (
          <OverviewSkeletonGrid count={2} />
        ) : highAccuracyScan.picks.length === 0 ? (
          <div className="empty-box">
            Sem seleções Core ≥74% elegíveis nesta data ({highAccuracyScan.eligibleFixtures} encontros com histórico ≥20j avaliados).
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Patamar</th>
                  <th>Jogo</th>
                  <th>Mercado</th>
                  <th className="num-col">Prob.</th>
                  <th className="num-col">Odd justa</th>
                  <th className="num-col">Acordo</th>
                  <th className="num-col">Score</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {highAccuracyScan.picks.slice(0, 6).map((pick) => {
                  const m = matchById.get(pick.matchId);
                  const realOdd =
                    m?.odds && (pick.market === "1" || pick.market === "2")
                      ? pick.market === "1"
                        ? m.odds.home
                        : m.odds.away
                      : null;
                  const slipId = `${pick.matchId}:${pick.market}`;
                  const inSlip = slip.some((s) => s.id === slipId);
                  return (
                    <tr key={`ov-core-${pick.id}`}>
                      <td>
                        <strong className={pick.tier.startsWith("Elite") ? "text-positive" : ""}>
                          {pick.tier}
                        </strong>
                        <small>{pick.historicalMatches}j liga</small>
                      </td>
                      <td>
                        <strong>{pick.match}</strong>
                        <small>
                          {pick.league} ·{" "}
                          {new Date(pick.kickoff).toLocaleTimeString("pt-PT", {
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
                      </td>
                      <td className="mono-num num-col">≤ {pick.fairOdds.toFixed(2)}</td>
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
        )}
      </section>

      <div className="two-col-grid">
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
              {featuredMatches.map((m) => (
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

        <div className="stack-md">
          <section className="panel">
            <div className="panel-head">
              <div>
                <span className="eyebrow">Ensemble Modelo + Mercado</span>
                <h3>Prognósticos de maior confluência</h3>
                <p>
                  Combinação log-linear entre Dixon–Coles histórico e mercado justo (sem margem), ordenada por acordo e probabilidade.
                </p>
              </div>
              <button type="button" className="link-btn" onClick={() => setPage("Jogos e mercados")}>
                Filtrar jogos <ArrowUpRight size={15} />
              </button>
            </div>

            {confluenceRanking.length > 0 ? (
              <div className="signal-list">
                {confluenceRanking.map((m) => {
                  const c = m.consensus!;
                  return (
                    <div className="signal-row" key={`conf-${m.id}`}>
                      <div className="signal-main">
                        <strong>
                          {m.home} vs {m.away}
                        </strong>
                        <span>
                          {m.league} · {c.topOutcome} ({c.topSelection}) ·{" "}
                          {m.modelSource === "historical-strength"
                            ? `Histórico ${m.historicalMatches}j`
                            : "Forma recente"}
                        </span>
                      </div>
                      <div className="signal-nums">
                        <b className={c.highConfluence ? "text-positive" : ""}>
                          {pct(c.topProbability)} consenso
                        </b>
                        <span>
                          Acordo {pct(c.marketAgreement)} ·{" "}
                          {c.highConfluence ? "Alta confluência" : "Convergência"}
                        </span>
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
            ) : (
              <div className="empty-box">
                Sem jogos pré-jogo com odds completas para calcular o consenso modelo-mercado nesta data.
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <span className="eyebrow">Modelo vs Mercado</span>
                <h3>Melhores oportunidades (+EV)</h3>
                <p>Seleções pré-jogo em que o modelo puro estima probabilidade superior à odd publicada.</p>
              </div>
              <button type="button" className="link-btn" onClick={() => setPage("Scanner e simulador")}>
                Abrir scanner <ArrowUpRight size={15} />
              </button>
            </div>

            {scan.candidates.length > 0 ? (
              <div className="signal-list">
                {scan.candidates.slice(0, 5).map((item) => (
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
                        Prob. {(item.probability * 100).toFixed(1)}% · Odd {item.odds.toFixed(2)}
                      </span>
                      {onInspectMatch && (
                        <button
                          type="button"
                          className="link-btn compact-link-btn"
                          onClick={() => onInspectMatch(item.matchId)}
                        >
                          Raio-X <ArrowUpRight size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : opportunities.length > 0 ? (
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
                        Modelo {row.prob} · Odd {row.odds}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-box">
                Sem sinais calculáveis neste momento: a fonte não publicou odds 1X2 suficientes ou nenhum encontro atingiu edge positivo.
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <span className="eyebrow">Transparência do modelo</span>
                <h3>Como funciona a análise</h3>
              </div>
              <button type="button" className="link-btn" onClick={() => setPage("Modelos e auditoria")}>
                Ver auditoria <BrainCircuit size={15} />
              </button>
            </div>

            <ol className="step-list">
              <li>
                <strong>01. Ingestão automática de histórico real</strong>
                <p>Os resultados terminados do calendário e dos últimos 28 dias das ligas ativas alimentam a base local.</p>
              </li>
              <li>
                <strong>02. Modelo Poisson / Dixon–Coles com escala invariante</strong>
                <p>Estima ataque/defesa casa e fora ajustados ao adversário e correlação empírica de empates.</p>
              </li>
              <li>
                <strong>03. Separação estrita entre valor (+EV) e consenso</strong>
                <p>O scanner de valor usa apenas probabilidades independentes; o consenso agrega mercado justo para maior fiabilidade de resultado.</p>
              </li>
            </ol>

            <div className="notice-box">
              <ShieldCheck size={16} />
              <span>Nenhum modelo estatístico atinge 100% de certeza no desporto real; todas as métricas ficam auditáveis localmente.</span>
            </div>
          </section>
        </div>
      </div>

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
