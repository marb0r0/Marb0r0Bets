import { useMemo, useState } from "react";
import { BrainCircuit, ChartNoAxesCombined, CheckCircle2, Download, RefreshCw, Sparkles, XCircle } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { buildAgentEvolutionSeries, buildDailyAgentReports, exportDailyReportsCsv, type AgentLearningState, type DailyAgentPredictionRecord, type DailyAgentReport } from "../../lib/agent-learning";
import { buildDailyPostMortemAiContext } from "../../lib/ai-copilot";
import AICopilotCard from "../AICopilotCard";
import { pct } from "../../types";
import { EVOLUTION_CHART_MARGIN, EVOLUTION_HIT_DOMAIN, EVOLUTION_BRIER_DOMAIN, EVOLUTION_TOOLTIP_STYLE, EVOLUTION_DOT, EVOLUTION_ACTIVE_DOT, formatEvolutionHitTick, formatEvolutionBrierTick, formatEvolutionTooltip } from "./chart-style";

export function DailyAgentReportView({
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
