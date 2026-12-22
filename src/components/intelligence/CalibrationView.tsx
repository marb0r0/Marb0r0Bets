import { useMemo, useState } from "react";
import { ChartNoAxesCombined, ShieldCheck } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { calculateForecastMetrics, computeCalibrationDecomposition, getForecastCalibrationBins, getLeagueForecastMetrics, getLeagueMarketCalibrationMetrics, getMarketCalibrationMetrics, getMarketDegradationAlerts, getMarketRecoveryStatuses, getModelVersionValidation, getOutcomeCalibrationMetrics, getTemporalValidation } from "../../lib/calibration";
import { summarizeLiveLedger, type LiveForecastSnapshot } from "../../lib/live-ledger";
import { computeOptimalTimingByLeague, dieboldMarianoTest, fitTemperatureScaling } from "../../lib/evolution-agents";
import { loadTipJournal } from "../../lib/tip-journal";
import { type AgentLearningState } from "../../lib/agent-learning";
import { buildPerformanceAiContext } from "../../lib/ai-copilot";
import AICopilotCard from "../AICopilotCard";
import { pct, type ForecastRecord } from "../../types";
import { CALIBRATION_CHART_MARGIN, CALIBRATION_Y_DOMAIN, CALIBRATION_TOOLTIP_STYLE, CALIBRATION_DOT, type CalibSubTab } from "./chart-style";

export function CalibrationView({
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
                                {x.league} · {new Date(x.kickoff).toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon" })}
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
