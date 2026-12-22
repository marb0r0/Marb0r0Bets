import { useMemo, useState } from "react";
import { BrainCircuit, CheckCircle2, RefreshCw, Search, Sparkles, XCircle } from "lucide-react";
import { buildPhaseOperationalBoard, loadMatchAgentContext, runAgentsForBoard, type MatchAgentContext } from "../../lib/agent-engine";
import { synthesizeLiveCouncil, synthesizePreMatchCouncil, type SuperiorAgentSynthesis } from "../../lib/agent-intelligence";
import { calculateAgentScorecards } from "../../lib/agent-performance";
import { buildCalibrationSnapshot, calculateForecastMetrics, getLeagueMarketCalibrationMetrics, getMarketDegradationAlerts, getMarketRecoveryStatuses } from "../../lib/calibration";
import { type LiveTelemetrySnapshot, type MatchDetail, type MatchView } from "../../lib/football";
import { runMarketDebate } from "../../lib/market-debate";
import { superviseForecast } from "../../lib/supervisor";
import { type AgentLearningState } from "../../lib/agent-learning";
import { pct, type ForecastRecord } from "../../types";

const LIVE_PHASE_LABEL: Record<string, string> = {
  "first-half": "1.ª parte",
  halftime: "Intervalo",
  "second-half": "2.ª parte",
  "late-game": "Reta final",
  "extra-time": "Prolongamento",
};

export function AgentDecisionsView({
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
