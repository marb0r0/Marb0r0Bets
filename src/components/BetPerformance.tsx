import { useEffect, useMemo, useState } from "react";
import { Activity, ChartNoAxesCombined, Clock3, TrendingUp } from "lucide-react";
import {
  calculateBetMetrics,
  loadBetLedger,
  type BetRecord,
} from "../lib/bet-ledger";
import { buildClvReport, enrichBetsWithLocalClv, persistLocalClvToLedger } from "../lib/bet-ledger-clv";
import { buildPerformanceAiContext } from "../lib/ai-copilot";
import { getExposureStatus } from "../lib/bankroll";
import { buildBacktestReport } from "../lib/backtest";
import { TIPSTER_STRICT } from "../lib/tipster-engine";
import { loadTipJournal } from "../lib/tip-journal";
import AICopilotCard from "./AICopilotCard";
import TipJournalPanel from "./TipJournalPanel";
import { isAdmin } from "../lib/role";
import AgentBrierPanel from "./AgentBrierPanel";
import LeagueMarketScorecards from "./LeagueMarketScorecards";

const euro = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" });
export default function BetPerformance() {
  const [records, setRecords] = useState<BetRecord[]>(() =>
    typeof window === "undefined" ? [] : loadBetLedger(window.localStorage)
  );
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === "marb0ro-bets:bet-ledger:v1" || event.key === null) {
        setRecords(loadBetLedger(window.localStorage));
      }
    };
    const refreshFromBus = () => {
      try { persistLocalClvToLedger(window.localStorage); } catch { /* */ }
      setRecords(loadBetLedger(window.localStorage));
    };
    window.addEventListener("storage", sync);
    window.addEventListener("marb0ro:state-updated", refreshFromBus);
    window.addEventListener("marb0ro:hydrated", refreshFromBus);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("marb0ro:state-updated", refreshFromBus);
      window.removeEventListener("marb0ro:hydrated", refreshFromBus);
    };
  }, []);

  const enrichedRecords = useMemo(() => {
    if (typeof window === "undefined") return records;
    return enrichBetsWithLocalClv(window.localStorage, records);
  }, [records]);

  const metrics = useMemo(() => calculateBetMetrics(enrichedRecords), [enrichedRecords]);
  const clvReport = useMemo(() => buildClvReport(enrichedRecords), [enrichedRecords]);
  const backtest = useMemo(() => buildBacktestReport(enrichedRecords), [enrichedRecords]);
  const money = (value: number) => euro.format(value);
  const positiveClv =
    clvReport.positiveClvRate === null
      ? "—"
      : (clvReport.positiveClvRate * 100).toFixed(0) + "%";

  if (!metrics.total && !loadTipJournal(window.localStorage).length) {
    return <div className="empty-box"><Activity size={26} /><h4>Ainda não há nada para analisar</h4><p>Regista apostas em As minhas apostas ou no Boletim. Aqui vais ver se apanhaste melhores preços do que a odd final e em que ligas te corre melhor.</p></div>;
  }

  return (
    <div className="stack-lg">

        <section className="panel stack-lg">
          <div className="panel-head">
            <div>
              <h2>Apanhas bons preços?</h2>
              <p>Comparamos a odd a que apostaste com a última antes do jogo. Quem costuma apanhar melhor do que a final está a escolher bem, mesmo quando perde.</p>
            </div>
          </div>

          {(
            <div className="stack-lg">
              <div className="kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-head"><span>Retorno nos últimos 30 dias</span><ChartNoAxesCombined size={17} /></div>
                  <strong className={(backtest.holdout.roi ?? 0) >= 0 ? "text-positive" : "text-danger"}>
                    {backtest.holdout.roi === null ? "—" : (backtest.holdout.roi * 100).toFixed(1) + "%"}
                  </strong>
                  <small>{backtest.holdout.won} certas, {backtest.holdout.lost} erradas</small>
                </div>
                <div className="kpi-card">
                  <div className="kpi-head"><span>Maior queda da banca</span><Activity size={17} /></div>
                  <strong className="text-danger">{money(metrics.maxDrawdown)}</strong>
                  <small>
                    {metrics.sampleSufficient ? `Em ${metrics.won + metrics.lost} apostas decididas` : `Com ${metrics.won + metrics.lost} apostas ainda diz pouco: espera por 30`}
                  </small>
                </div>
                <div className="kpi-card">
                  <div className="kpi-head"><span>Apostas com melhor preço</span><Clock3 size={17} /></div>
                  <strong>{positiveClv}</strong>
                  <small>Do que a odd final</small>
                </div>
                <div className="kpi-card">
                  <div className="kpi-head"><span>Preço nas últimas 20</span><TrendingUp size={17} /></div>
                  <strong>
                    {clvReport.recent20.averageClv === null
                      ? "—"
                      : (clvReport.recent20.averageClv * 100).toFixed(1) + "%"}
                  </strong>
                  <small>Diferença média para a odd final</small>
                </div>
              </div>

              {clvReport.totalWithClv > 0 && (
                <div className="two-col-grid">
                  {clvReport.byGrade.length > 0 && (
                    <div className="stack-sm">
                      <h4 className="subhead-sm">Por nota da aposta</h4>
                      <div className="table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>Nota</th>
                              <th className="num-col">Quantas</th>
                              <th className="num-col">Preço face à final</th>
                            </tr>
                          </thead>
                          <tbody>
                            {clvReport.byGrade.map((row) => (
                              <tr key={row.label}>
                                <td><strong>{row.label}</strong></td>
                                <td className="mono-num num-col">{row.count}</td>
                                <td className={`mono-num num-col ${(row.averageClv ?? 0) >= 0 ? "text-positive" : "text-danger"}`}>
                                  {row.averageClv === null ? "—" : (row.averageClv * 100).toFixed(1) + "%"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {clvReport.byMarket.length > 0 && (
                    <div className="stack-sm">
                      <h4 className="subhead-sm">Por tipo de aposta</h4>
                      <div className="table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>Aposta</th>
                              <th className="num-col">Quantas</th>
                              <th className="num-col">Preço face à final</th>
                            </tr>
                          </thead>
                          <tbody>
                            {clvReport.byMarket.slice(0, 8).map((row) => (
                              <tr key={row.label}>
                                <td><strong>{row.label}</strong></td>
                                <td className="mono-num num-col">{row.count}</td>
                                <td className={`mono-num num-col ${(row.averageClv ?? 0) >= 0 ? "text-positive" : "text-danger"}`}>
                                  {row.averageClv === null ? "—" : (row.averageClv * 100).toFixed(1) + "%"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <AICopilotCard
                task="performance_calibration"
                cacheKey={`perf:${metrics.total}:${metrics.won}:${metrics.lost}:${clvReport.totalWithClv}`}
                title="Perguntar à inteligência artificial"
                subtitle="Lê os teus resultados e diz-te em que estás a acertar e onde podes melhorar."
                ctaLabel="Analisar as minhas apostas"
                buildContext={() =>
                  buildPerformanceAiContext({
                    scope: "betting_performance",
                    betMetrics: metrics,
                    clvReport,
                    exposure:
                      typeof window !== "undefined"
                        ? getExposureStatus(window.localStorage, TIPSTER_STRICT)
                        : null,
                  })
                }
              />
            </div>
          )}

        </section>


      {(
        <div className="stack-lg">
          <TipJournalPanel />
          {isAdmin() && <AgentBrierPanel />}
          <LeagueMarketScorecards records={enrichedRecords} />
        </div>
      )}
    </div>
  );
}
