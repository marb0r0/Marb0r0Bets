import { useEffect, useMemo, useState } from "react";
import { Activity, ChartNoAxesCombined, CheckCircle2, Clock3, TrendingUp, ShieldCheck } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { calculateBetMetrics, loadBetLedger, type BetRecord } from "../lib/bet-ledger";
import { buildClvReport, enrichBetsWithLocalClv, persistLocalClvToLedger } from "../lib/bet-ledger-clv";
import { buildBacktestReport } from "../lib/backtest";
import BankrollPanel from "./BankrollPanel";
import TipJournalPanel from "./TipJournalPanel";
import AgentBrierPanel from "./AgentBrierPanel";
import LeagueMarketScorecards from "./LeagueMarketScorecards";

const euro = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" });

export default function BetPerformance() {
  const [records, setRecords] = useState<BetRecord[]>(() =>
    typeof window === "undefined" ? [] : loadBetLedger(window.localStorage)
  );

  useEffect(() => {
    const refresh = () => {
      try {
        persistLocalClvToLedger(window.localStorage);
      } catch {
        /* */
      }
      setRecords(loadBetLedger(window.localStorage));
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === "marb0ro-bets:bet-ledger:v1" || e.key === null) refresh();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("marb0ro:state-updated", refresh);
    window.addEventListener("marb0ro:hydrated", refresh);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("marb0ro:state-updated", refresh);
      window.removeEventListener("marb0ro:hydrated", refresh);
    };
  }, []);

  const enriched = useMemo(() => {
    if (typeof window === "undefined") return records;
    return enrichBetsWithLocalClv(window.localStorage, records);
  }, [records]);

  const metrics = useMemo(() => calculateBetMetrics(enriched), [enriched]);
  const clvReport = useMemo(() => buildClvReport(enriched), [enriched]);
  const backtest = useMemo(() => buildBacktestReport(enriched), [enriched]);
  const coverage = clvReport.coverage;

  const equityCurve = useMemo(() => {
    const settled = enriched
      .filter((r) => r.status === "won" || r.status === "lost")
      .slice()
      .sort(
        (a, b) =>
          Date.parse(a.settledAt ?? a.kickoff) - Date.parse(b.settledAt ?? b.kickoff)
      );
    let cumulative = 0;
    return settled.map((bet, idx) => {
      const delta = bet.status === "won" ? bet.stake * (bet.odds - 1) : -bet.stake;
      cumulative += delta;
      return { index: `#${idx + 1}`, match: bet.match, acumulado: Number(cumulative.toFixed(2)) };
    });
  }, [enriched]);

  const money = (v: number) => euro.format(v);
  const pct = (v: number | null, digits = 1) =>
    v === null ? "—" : (v * 100).toFixed(digits) + "%";
  const coverageOk = coverage.coverageRate >= 0.95;

  return (
    <div className="stack-lg">
      <BankrollPanel />
      <TipJournalPanel />
      <AgentBrierPanel />
      <LeagueMarketScorecards records={enriched} />

      <section className="panel stack-lg">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Controlo pessoal · Histórico local</span>
            <h2>Desempenho das apostas</h2>
            <p>CLV e cobertura quando há odds de fecho. Stakes do tipster sincronizam automaticamente.</p>
          </div>
          <span className="status-text">{metrics.total} registos</span>
        </div>

        <div className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-head">
              <span>Lucro / prejuízo</span>
              <TrendingUp size={17} />
            </div>
            <strong className={metrics.profit >= 0 ? "text-positive" : "text-danger"}>
              {money(metrics.profit)}
            </strong>
            <small>Apostas liquidadas</small>
          </div>
          <div className="kpi-card">
            <div className="kpi-head">
              <span>ROI</span>
              <ChartNoAxesCombined size={17} />
            </div>
            <strong>{pct(metrics.roi)}</strong>
            <small>Lucro ÷ stake liquidada</small>
          </div>
          <div className="kpi-card">
            <div className="kpi-head">
              <span>Taxa de acerto</span>
              <CheckCircle2 size={17} />
            </div>
            <strong>{pct(metrics.hitRate)}</strong>
            <small className="mono-num">
              {metrics.won}V · {metrics.lost}D
            </small>
          </div>
          <div className="kpi-card">
            <div className="kpi-head">
              <span>CLV médio</span>
              <Clock3 size={17} />
            </div>
            <strong>{pct(clvReport.averageClv)}</strong>
            <small>
              {clvReport.totalWithClv > 0
                ? `${clvReport.totalWithClv} com fecho · +CLV ${pct(clvReport.positiveClvRate, 0)}`
                : "Sem odds de fecho ainda"}
            </small>
          </div>
          <div className="kpi-card">
            <div className="kpi-head">
              <span>Cobertura CLV</span>
              <ShieldCheck size={17} />
            </div>
            <strong
              className={
                coverage.totalBets === 0 ? undefined : coverageOk ? "text-positive" : "text-danger"
              }
            >
              {coverage.totalBets === 0 ? "—" : pct(coverage.coverageRate, 0)}
            </strong>
            <small>
              {coverage.totalBets === 0
                ? "Sem registos ainda"
                : coverageOk
                  ? `${coverage.withClv}/${coverage.totalBets} · alvo ≥95%`
                  : `${coverage.missingClv} sem fecho · alvo ≥95%`}
            </small>
          </div>
          <div className="kpi-card">
            <div className="kpi-head">
              <span>Holdout 30d</span>
              <ChartNoAxesCombined size={17} />
            </div>
            <strong className={(backtest.holdout.roi ?? 0) >= 0 ? "text-positive" : "text-danger"}>
              {pct(backtest.holdout.roi)}
            </strong>
            <small className="mono-num">
              {backtest.holdout.n} liquidadas · {backtest.holdout.won}V {backtest.holdout.lost}D
            </small>
          </div>
          <div className="kpi-card">
            <div className="kpi-head">
              <span>Drawdown máximo</span>
              <Activity size={17} />
            </div>
            <strong className="text-danger">{money(metrics.maxDrawdown)}</strong>
            <small>
              {metrics.sampleSufficient
                ? `${metrics.won + metrics.lost} liquidadas · amostra ok`
                : `${metrics.won + metrics.lost}/30 liquidadas · amostra curta`}
            </small>
          </div>
        </div>

        {equityCurve.length >= 2 && (
          <div className="chart-box">
            <div className="subpanel-head">
              <div>
                <h3>Evolução acumulada (€)</h3>
              </div>
            </div>
            <div className="chart-area-wrap-sm">
              <ResponsiveContainer>
                <AreaChart data={equityCurve} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis dataKey="index" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area type="monotone" dataKey="acumulado" stroke="var(--accent)" fill="var(--accent)" fillOpacity={0.15} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
