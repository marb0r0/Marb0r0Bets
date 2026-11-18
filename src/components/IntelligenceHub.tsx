import { useMemo, useState, type ChangeEvent } from "react";
import { BrainCircuit, ChartNoAxesCombined, Database, Download, Search, ShieldCheck, Upload } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AGENT_PHASES, AGENT_REGISTRY } from "../lib/agents";
import { runAgentsForBoard } from "../lib/agent-engine";
import { calculateAgentScorecards } from "../lib/agent-performance";
import {
  calculateForecastMetrics,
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
import { COMPETITIONS, type MatchView, type ValueRow } from "../lib/football";
import {
  exportHistoricalResults,
  importHistoricalResults,
  loadHistoricalResults,
  type StoredHistoricalResult,
} from "../lib/historical-ledger";
import { syncEspnHistoricalResults } from "../lib/historical-sync";
import { buildHistoricalTeamTable } from "../lib/historical-team-stats";
import { runMarketDebate } from "../lib/market-debate";
import { superviseForecast } from "../lib/supervisor";
import { pct, type ForecastRecord } from "../types";

type HubTab = "decisions" | "calibration" | "history" | "catalog";
type CalibSubTab = "overview" | "leagues" | "health";

export default function IntelligenceHub({
  matches,
  opportunities,
  statusLabel,
  records,
}: {
  matches: MatchView[];
  opportunities: ValueRow[];
  statusLabel: string;
  records: ForecastRecord[];
}) {
  const [tab, setTab] = useState<HubTab>("decisions");

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Agentes · Calibração · Base Histórica</span>
          <h2>Modelos e auditoria</h2>
          <p>
            Supervisão de prognósticos, debate entre perfis de decisão, calibração histórica Walk-Forward e gestão da base de resultados.
          </p>
        </div>
        <span className="status-text">{records.length} previsões registadas</span>
      </div>

      <div className="segmented-tabs" role="tablist" aria-label="Secções de modelos e auditoria">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "decisions"}
          className={tab === "decisions" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("decisions")}
        >
          Decisão dos agentes
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "calibration"}
          className={tab === "calibration" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("calibration")}
        >
          Calibração e backtesting
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "history"}
          className={tab === "history" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("history")}
        >
          Base histórica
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
      </div>

      {tab === "decisions" && (
        <AgentDecisionsView matches={matches} records={records} />
      )}
      {tab === "calibration" && <CalibrationView records={records} />}
      {tab === "history" && <HistoricalDatabaseView />}
      {tab === "catalog" && (
        <AgentCatalogView
          matchesCount={matches.length}
          liveCount={matches.filter((m) => m.phase === "in").length}
          opportunitiesCount={opportunities.length}
          statusLabel={statusLabel}
        />
      )}
    </section>
  );
}

function AgentDecisionsView({
  matches,
  records,
}: {
  matches: MatchView[];
  records: ForecastRecord[];
}) {
  const reports = useMemo(() => runAgentsForBoard(matches), [matches]);
  const leagueMarketMetrics = useMemo(
    () => getLeagueMarketCalibrationMetrics(records, 30),
    [records]
  );
  const degradationAlerts = useMemo(
    () => getMarketDegradationAlerts(records, { windowSize: 30, minimumSample: 20 }),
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
          dataQuality: report.dataQuality,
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
    () => matches.filter((m) => m.phase === "pre").map(runMarketDebate),
    [matches]
  );
  const scorecards = useMemo(() => calculateAgentScorecards(records), [records]);

  if (!reports.length) {
    return (
      <div className="empty-box">
        <BrainCircuit size={26} />
        <h4>Sem jogos por iniciar nesta data</h4>
        <p>
          Quando o feed ESPN disponibilizar encontros pré-jogo, o supervisor e o conselho de especialistas executam a avaliação automaticamente.
        </p>
      </div>
    );
  }

  return (
    <div className="stack-lg">
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Jogos pré-jogo avaliados</span>
          </div>
          <strong>{reports.length}</strong>
          <small>Motor Poisson / Dixon–Coles</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Abstenções do supervisor</span>
          </div>
          <strong>{supervised.filter((x) => x.result.decision === "abster").length}</strong>
          <small>Falta de amostra ou qualidade</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Seleções aprovadas pelo juiz</span>
          </div>
          <strong>{verdicts.filter((v) => v.selection).length}</strong>
          <small>Exigem voto neutro favorável</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Perfis auditados</span>
          </div>
          <strong>{scorecards.length}</strong>
          <small>Simulação retrospectiva</small>
        </div>
      </div>

      <div>
        <div className="subpanel-head">
          <div>
            <h3>Supervisor de prognósticos</h3>
            <p>
              Valida a qualidade dos dados, compara o modelo com o mercado justo e suspende mercados com degradação histórica.
            </p>
          </div>
        </div>
        <div className="cards-list">
          {supervised.map(({ report: r, result }) => (
            <article className="clean-card" key={`sup-${r.matchId}`}>
              <div className="clean-card-head">
                <div>
                  <strong>{r.match}</strong>
                  <span className="muted-inline">
                    {r.league} · Confiança {result.confidence}
                  </span>
                </div>
                <span className={`verdict-label verdict-${result.decision}`}>
                  {result.decision.toUpperCase()}
                </span>
              </div>
              <p className="card-body-text">{result.reason}</p>
              <div className="card-meta-line">
                <span>Modelo: {result.modelPick ?? "indisponível"}</span>
                <span aria-hidden="true">·</span>
                <span>Mercado: {result.marketPick ?? "sem odds"}</span>
                {result.disagreement && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-warning">Divergência detetada</span>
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
            </article>
          ))}
        </div>
      </div>

      {verdicts.length > 0 && (
        <div>
          <div className="subpanel-head">
            <div>
              <h3>Conselho de especialistas (Agressivo · Neutro · Positivo)</h3>
              <p>
                Os três perfis partilham a mesma probabilidade base; o juiz exige maioria com voto neutro favorável, odd &gt; 1,40 e EV positivo.
              </p>
            </div>
          </div>

          <div className="cards-list">
            {verdicts.map((v) => (
              <article className="clean-card" key={`debate-${v.matchId}`}>
                <div className="clean-card-head">
                  <div>
                    <strong>{v.match}</strong>
                    <span className="muted-inline">
                      {v.debates.length} mercados · {v.debates.length * 3} avaliações
                    </span>
                  </div>
                  <span className="verdict-label">{v.decision.toUpperCase()}</span>
                </div>
                <p className="card-body-text">{v.reason}</p>
                {v.selection && (
                  <p className="text-positive">
                    Escolha do juiz: {v.selection.market} · {pct(v.selection.probability)} · odd{" "}
                    {v.selection.odds.toFixed(2)} · EV {pct(v.selection.expectedValue)} (limiar{" "}
                    {pct(v.selection.threshold)})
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
                          {d.judgeDecision}
                        </strong>
                        {d.agents.map((a) => (
                          <p key={a.stance}>
                            <b>{a.name}</b> ({a.vote.toUpperCase()}): {a.argument} —{" "}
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
            <h3>Relatórios detalhados por encontro</h3>
            <p>Auditoria de coerência entre mercados e execução dos módulos analíticos.</p>
          </div>
        </div>
        <div className="cards-list">
          {reports.map((r) => (
            <article className="clean-card" key={r.matchId}>
              <div className="clean-card-head">
                <div>
                  <strong>{r.match}</strong>
                  <span className="muted-inline">
                    {r.league} · Confiança {r.confidence} · {r.activeModules} módulos executados
                  </span>
                </div>
                <span className="verdict-label">{r.decision.toUpperCase()}</span>
              </div>
              {r.forecastAvailable && r.probabilities && r.topPick ? (
                <p className="card-body-text">
                  1X2: Casa <b>{pct(r.probabilities.home)}</b> · Empate{" "}
                  <b>{pct(r.probabilities.draw)}</b> · Fora <b>{pct(r.probabilities.away)}</b> — Tendência:{" "}
                  <b>{r.topPick.label}</b>
                </p>
              ) : (
                <p className="card-body-text">
                  Prognóstico 1X2 indisponível: dados de forma ou histórico insuficientes.
                </p>
              )}
              <details className="clean-details">
                <summary>Ver relatório de módulos e coerência</summary>
                <div className="details-stack">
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
          ))}
        </div>
      </div>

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

function CalibrationView({ records }: { records: ForecastRecord[] }) {
  const [subTab, setSubTab] = useState<CalibSubTab>("overview");
  const metrics = calculateForecastMetrics(records);
  const bins = getForecastCalibrationBins(records, 5);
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

  const calibrationChartData = bins.map((bin) => ({
    label: bin.label,
    previsto: Number((bin.meanConfidence * 100).toFixed(1)),
    observado: Number((bin.accuracy * 100).toFixed(1)),
    jogos: bin.count,
  }));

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
      </div>

      {metrics.observations === 0 ? (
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
                  <div style={{ width: "100%", height: 220 }}>
                    <ResponsiveContainer>
                      <LineChart
                        data={calibrationChartData}
                        margin={{ top: 10, right: 16, left: -12, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(128,158,130,0.14)" />
                        <XAxis dataKey="label" stroke="#96a899" fontSize={12} />
                        <YAxis stroke="#96a899" fontSize={12} unit="%" domain={[0, 100]} />
                        <Tooltip
                          contentStyle={{
                            background: "#121b15",
                            border: "1px solid #354739",
                            borderRadius: 8,
                            color: "#edf4ec",
                            fontSize: 12,
                          }}
                        />
                        <Line
                          type="monotone"
                          dataKey="previsto"
                          name="Confiança prevista (%)"
                          stroke="#80c5dd"
                          strokeWidth={2}
                          dot={{ r: 4 }}
                        />
                        <Line
                          type="monotone"
                          dataKey="observado"
                          name="Acerto observado (%)"
                          stroke="#9cd673"
                          strokeWidth={2.5}
                          dot={{ r: 4 }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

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
                  <div className="table-wrap" style={{ marginTop: 14 }}>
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
      )}

      <div className="notice-box">
        <ShieldCheck size={16} />
        <span>
          Todas as métricas de calibração são descritivas e ficam guardadas localmente neste navegador; não ajustam pesos automaticamente.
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
                            {item}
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
          Catálogo completo dos {AGENT_REGISTRY.length} especialistas organizados em {AGENT_PHASES.length} fases. Apenas os módulos com dados disponíveis na ESPN executam cálculo real ({matchesCount} jogos no feed · {liveCount} em direto · {opportunitiesCount} sinais · {statusLabel}).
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
