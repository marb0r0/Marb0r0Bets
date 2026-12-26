import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { toSafeCsv } from "../lib/csv";
import { Activity, ChartNoAxesCombined, CheckCircle2, Clock3, Download, Plus, Search, ShieldCheck, Upload, TrendingUp } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  calculateBetMetrics,
  BET_LEDGER_SCHEMA,
  importBetLedger,
  loadBetLedger,
  recordBet,
  settleBet,
  type BetRecord,
  type BetStatus,
} from "../lib/bet-ledger";
import { buildClvReport, buildPerformanceExportRows, enrichBetsWithLocalClv, persistLocalClvToLedger } from "../lib/bet-ledger-clv";
import { buildPerformanceAiContext } from "../lib/ai-copilot";
import { getExposureStatus } from "../lib/bankroll";
import { settleTipBankrollOnServer } from "../lib/bankroll-remote";
import { buildBacktestReport } from "../lib/backtest";
import { TIPSTER_STRICT } from "../lib/tipster-engine";
import { generateUniqueId } from "../lib/prng";
import { updateTipOutcome } from "../lib/tip-journal";
import AICopilotCard from "./AICopilotCard";
import BankrollPanel from "./BankrollPanel";
import TipJournalPanel from "./TipJournalPanel";
import AgentBrierPanel from "./AgentBrierPanel";
import LeagueMarketScorecards from "./LeagueMarketScorecards";

const euro = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" });
const dateTimeLocal = () => {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
};
const id = () => generateUniqueId("bet");

const statusLabel: Record<BetStatus, string> = {
  pending: "Pendente",
  won: "Ganha",
  lost: "Perdida",
  void: "Anulada",
};

const EQUITY_CHART_MARGIN = { top: 10, right: 12, left: -12, bottom: 0 };
const EQUITY_TOOLTIP_STYLE = {
  background: "var(--surface-raised)",
  border: "1px solid var(--line-strong)",
  borderRadius: 8,
  color: "var(--text)",
  fontSize: 12,
};
const formatEquityTooltip = (val: unknown): [string, string] => [`${val} €`, "Acumulado"];

export default function BetPerformance() {
  const [records, setRecords] = useState<BetRecord[]>(() =>
    typeof window === "undefined" ? [] : loadBetLedger(window.localStorage)
  );
  const [match, setMatch] = useState("");
  const [league, setLeague] = useState("");
  const [market, setMarket] = useState("1X2");
  const [selection, setSelection] = useState("");
  const [probability, setProbability] = useState("75");
  const [odds, setOdds] = useState("1.50");
  const [stake, setStake] = useState("10");
  const [kickoff, setKickoff] = useState(dateTimeLocal);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [settlingBetId, setSettlingBetId] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState<"all" | "pending" | "won" | "lost">("all");
  const [historySearch, setHistorySearch] = useState("");
  const [historyDays, setHistoryDays] = useState(0);
  const [historyLeague, setHistoryLeague] = useState("all");
  const [sectionTab, setSectionTab] = useState<"summary" | "clv" | "journal">("summary");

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
  const ordered = useMemo(
    () => [...enrichedRecords].sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt)),
    [enrichedRecords]
  );

  const historyLeagues = useMemo(() => [...new Set(ordered.map((b) => b.league))].sort((a, b) => a.localeCompare(b, "pt")), [ordered]);
  // O período e a liga valem para as contagens; o estado escolhe-se depois.
  const inPeriod = useMemo(() => {
    const from = historyDays ? Date.now() - historyDays * 86_400_000 : 0;
    return ordered.filter((bet) => Date.parse(bet.kickoff) >= from && (historyLeague === "all" || bet.league === historyLeague));
  }, [ordered, historyDays, historyLeague]);
  const filteredOrdered = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return inPeriod.filter((bet) => {
      if (historyFilter !== "all" && bet.status !== historyFilter) return false;
      if (!q) return true;
      return `${bet.match} ${bet.league} ${bet.market} ${bet.selection}`.toLowerCase().includes(q);
    });
  }, [inPeriod, historyFilter, historySearch]);
  const filteredMetrics = useMemo(() => calculateBetMetrics(filteredOrdered), [filteredOrdered]);
  const isFiltered = filteredOrdered.length !== ordered.length;

  const equityCurve = useMemo(() => {
    const settled = enrichedRecords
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
  }, [enrichedRecords]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    const p = Number(probability) / 100;
    const price = Number(odds);
    const amount = Number(stake);
    if (
      !Number.isFinite(p) || p <= 0 || p > 1 ||
      !Number.isFinite(price) || price <= 1 ||
      !Number.isFinite(amount) || amount <= 0 ||
      !Number.isFinite(Date.parse(kickoff))
    ) {
      setError("Confirma probabilidade, odd, stake e data válidas.");
      return;
    }
    try {
      recordBet(window.localStorage, {
        id: id(),
        matchId: "manual-" + id(),
        match: match.trim(),
        league: league.trim(),
        market: market.trim(),
        selection: selection.trim(),
        capturedAt: new Date().toISOString(),
        kickoff: new Date(kickoff).toISOString(),
        probability: p,
        odds: price,
        stake: amount,
      });
      setRecords(loadBetLedger(window.localStorage));
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
      setMatch("");
      setLeague("");
      setSelection("");
      setKickoff(dateTimeLocal());
      setMessage("Aposta registada no histórico local.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível guardar o registo.");
    }
  };

  const settle = async (betId: string, result: Exclude<BetStatus, "pending">) => {
    if (settlingBetId) return;
    setError("");
    setMessage("");
    setSettlingBetId(betId);
    try {
      const server = await settleTipBankrollOnServer(window.localStorage, betId, result);
      if (server.hasBet && !server.ok) {
        setError(server.message ?? "O servidor não confirmou a liquidação.");
        return;
      }
      const existing = loadBetLedger(window.localStorage).find((item) => item.id === betId);
      const updated =
        existing && existing.status === "pending"
          ? settleBet(window.localStorage, betId, result)
          : loadBetLedger(window.localStorage);
      updateTipOutcome(window.localStorage, betId, result, {
        skipBankrollSettlement: server.hasBet,
      });
      setRecords(updated);
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
      setMessage("Resultado atualizado.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível liquidar o registo.");
    } finally {
      setSettlingBetId(null);
    }
  };

  const money = (value: number) => euro.format(value);
  const roi = metrics.roi === null ? "—" : (metrics.roi * 100).toFixed(1) + "%";
  const hitRate = metrics.hitRate === null ? "—" : (metrics.hitRate * 100).toFixed(1) + "%";
  const clv =
    clvReport.averageClv === null
      ? "—"
      : (clvReport.averageClv * 100).toFixed(1) + "%";
  const positiveClv =
    clvReport.positiveClvRate === null
      ? "—"
      : (clvReport.positiveClvRate * 100).toFixed(0) + "%";

  const exportRows = [
    [
      "Encontro",
      "Competição",
      "Mercado",
      "Seleção",
      "Probabilidade",
      "Odd",
      "Closing",
      "CLV",
      "Stake EUR",
      "PnL",
      "Grau",
      "Estado",
      "Data do jogo",
      "Registada em",
      "Liquidada em",
    ],
    ...buildPerformanceExportRows(filteredOrdered).map((row) => [
      row.match,
      row.league,
      row.market,
      row.selection,
      row.probability,
      row.odds,
      row.closingOdds ?? "",
      row.clv ?? "",
      row.stake,
      row.pnl ?? "",
      row.grade ?? "",
      statusLabel[row.status as BetStatus] ?? row.status,
      ordered.find((b) => b.id === row.id)?.kickoff ?? "",
      row.capturedAt,
      row.settledAt ?? "",
    ]),
  ];
  const exportUrl = "data:text/csv;charset=utf-8," + encodeURIComponent(toSafeCsv(exportRows));
  const backupUrl =
    "data:application/json;charset=utf-8," +
    encodeURIComponent(
      JSON.stringify(
        { schema: BET_LEDGER_SCHEMA, exportedAt: new Date().toISOString(), records: ordered },
        null,
        2
      )
    );

  const restoreBackup = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    setMessage("");
    if (file.size > 5 * 1024 * 1024) {
      setError("O ficheiro excede o limite de 5 MB.");
      return;
    }
    try {
      const result = importBetLedger(window.localStorage, await file.text());
      setRecords(loadBetLedger(window.localStorage));
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
      setMessage(`Cópia restaurada: ${result.imported} novos; ${result.skipped} ignorados.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível restaurar a cópia.");
    }
  };

  return (
    <div className="stack-lg">
      <div className="sub-section-tabs">
        <div className="segmented-tabs" role="tablist" aria-label="Secções de desempenho">
          <button
            type="button"
            role="tab"
            aria-selected={sectionTab === "summary"}
            className={sectionTab === "summary" ? "seg-tab active" : "seg-tab"}
            onClick={() => setSectionTab("summary")}
          >
            Resumo e histórico
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sectionTab === "clv"}
            className={sectionTab === "clv" ? "seg-tab active" : "seg-tab"}
            onClick={() => setSectionTab("clv")}
          >
            CLV e diagnóstico
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sectionTab === "journal"}
            className={sectionTab === "journal" ? "seg-tab active" : "seg-tab"}
            onClick={() => setSectionTab("journal")}
          >
            Diário e scorecards
          </button>
        </div>
        {metrics.total > 0 && <span className="status-text mono-num">{metrics.total} {metrics.total === 1 ? "registo" : "registos"}</span>}
      </div>

      {sectionTab === "journal" && (
        <div className="stack-lg">
          <TipJournalPanel />
          <AgentBrierPanel />
          <LeagueMarketScorecards records={enrichedRecords} />
        </div>
      )}

      {sectionTab === "summary" && <BankrollPanel />}

      {sectionTab !== "journal" && (
        <section className="panel stack-lg">
          <div className="panel-head">
            <div>
              <span className="eyebrow">
                {sectionTab === "summary" ? "Controlo pessoal" : "Qualidade de execução"}
              </span>
              <h2>
                {sectionTab === "summary"
                  ? "Desempenho das apostas"
                  : "Closing Line Value e diagnóstico"}
              </h2>
              <p>
                {sectionTab === "summary"
                  ? "Resultados reais, ROI e histórico sincronizado com o scanner."
                  : "Mede se bateste a odd de fecho do mercado, drawdown e janela holdout de 30 dias."}
              </p>
            </div>
          </div>

          {sectionTab === "summary" && (
            <div className="kpi-grid">
              <div className="kpi-card">
                <div className="kpi-head"><span>Lucro / prejuízo</span><TrendingUp size={17} /></div>
                <strong className={metrics.profit >= 0 ? "text-positive" : "text-danger"}>{money(metrics.profit)}</strong>
                <small>Apostas liquidadas</small>
              </div>
              <div className="kpi-card">
                <div className="kpi-head"><span>ROI</span><ChartNoAxesCombined size={17} /></div>
                <strong>{roi}</strong>
                <small>Lucro ÷ stake liquidada</small>
              </div>
              <div className="kpi-card">
                <div className="kpi-head"><span>Taxa de acerto</span><CheckCircle2 size={17} /></div>
                <strong>{hitRate}</strong>
                <small className="mono-num">{metrics.won}V · {metrics.lost}D</small>
              </div>
              <div className="kpi-card">
                <div className="kpi-head"><span>CLV médio</span><Clock3 size={17} /></div>
                <strong>{clv}</strong>
                <small>
                  {clvReport.totalWithClv > 0
                    ? `${clvReport.totalWithClv} com fecho · +CLV ${positiveClv}`
                    : "Sem odds de fecho ainda"}
                </small>
              </div>
            </div>
          )}

          {sectionTab === "clv" && (
            <div className="stack-lg">
              <div className="kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-head"><span>Holdout 30d</span><ChartNoAxesCombined size={17} /></div>
                  <strong className={(backtest.holdout.roi ?? 0) >= 0 ? "text-positive" : "text-danger"}>
                    {backtest.holdout.roi === null ? "—" : (backtest.holdout.roi * 100).toFixed(1) + "%"}
                  </strong>
                  <small className="mono-num">
                    {backtest.holdout.n} liquidadas · {backtest.holdout.won}V {backtest.holdout.lost}D
                  </small>
                </div>
                <div className="kpi-card">
                  <div className="kpi-head"><span>Drawdown máximo</span><Activity size={17} /></div>
                  <strong className="text-danger">{money(metrics.maxDrawdown)}</strong>
                  <small>
                    {metrics.sampleSufficient
                      ? `${metrics.won + metrics.lost} liquidadas válidas · amostra mínima atingida`
                      : `${metrics.won + metrics.lost}/30 liquidadas válidas · amostra ainda curta`}
                  </small>
                </div>
                <div className="kpi-card">
                  <div className="kpi-head"><span>Taxa +CLV</span><Clock3 size={17} /></div>
                  <strong>{positiveClv}</strong>
                  <small>Apostas com preço melhor que o fecho</small>
                </div>
                <div className="kpi-card">
                  <div className="kpi-head"><span>Últimas 20 (CLV)</span><TrendingUp size={17} /></div>
                  <strong>
                    {clvReport.recent20.averageClv === null
                      ? "—"
                      : (clvReport.recent20.averageClv * 100).toFixed(1) + "%"}
                  </strong>
                  <small>{clvReport.recent20.count} com CLV</small>
                </div>
              </div>

              {clvReport.totalWithClv > 0 && (
                <div className="two-col-grid">
                  {clvReport.byGrade.length > 0 && (
                    <div className="stack-sm">
                      <h4 className="subhead-sm">CLV por grau tipster</h4>
                      <div className="table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>Grau</th>
                              <th className="num-col">N</th>
                              <th className="num-col">CLV médio</th>
                              <th className="num-col">% +CLV</th>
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
                                <td className="mono-num num-col">
                                  {row.positiveRate === null ? "—" : (row.positiveRate * 100).toFixed(0) + "%"}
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
                      <h4 className="subhead-sm">CLV por mercado</h4>
                      <div className="table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>Mercado</th>
                              <th className="num-col">N</th>
                              <th className="num-col">CLV médio</th>
                              <th className="num-col">% +CLV</th>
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
                                <td className="mono-num num-col">
                                  {row.positiveRate === null ? "—" : (row.positiveRate * 100).toFixed(0) + "%"}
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
                title="Diagnóstico IA de Desempenho & CLV"
                subtitle="Avalia ROI, capacidade de bater o fecho (CLV), drawdown e gestão de banca."
                ctaLabel="Diagnosticar Desempenho"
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

          {sectionTab === "summary" && equityCurve.length >= 2 && (
            <div className="chart-box">
              <div className="subpanel-head"><div><h3>Evolução acumulada (€)</h3></div></div>
              <div className="chart-area-wrap-sm">
                <ResponsiveContainer width="100%" height={220} minWidth={0} debounce={80}>
                  <AreaChart data={equityCurve} margin={EQUITY_CHART_MARGIN}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                    <XAxis dataKey="index" height={30} stroke="var(--text-muted)" fontSize={12} />
                    <YAxis width={54} stroke="var(--text-muted)" fontSize={12} unit=" €" />
                    <Tooltip contentStyle={EQUITY_TOOLTIP_STYLE} formatter={formatEquityTooltip} />
                    <Area type="monotone" dataKey="acumulado" stroke="var(--accent)" fill="color-mix(in srgb, var(--accent) 16%, transparent)" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {sectionTab === "summary" && (
            <details className="essential-disclosure">
              <summary>
                <span className="essential-disclosure-meta">
                  <span>Adicionar aposta manualmente</span>
                  <small>Regista entradas feitas fora do scanner com odd e stake</small>
                </span>
              </summary>
              <div className="essential-disclosure-body">
                <form className="bet-entry-form" onSubmit={submit}>
                  <label>Encontro<input required type="text" maxLength={160} value={match} onChange={(e) => setMatch(e.target.value)} placeholder="Ex.: Benfica vs Porto" /></label>
                  <label>Competição<input required type="text" maxLength={160} value={league} onChange={(e) => setLeague(e.target.value)} /></label>
                  <label>Mercado<input required type="text" maxLength={160} value={market} onChange={(e) => setMarket(e.target.value)} /></label>
                  <label>Seleção<input required type="text" maxLength={160} value={selection} onChange={(e) => setSelection(e.target.value)} /></label>
                  <label>Probabilidade (%)<input required type="number" inputMode="decimal" min="0.1" max="100" step="0.1" value={probability} onChange={(e) => setProbability(e.target.value)} /></label>
                  <label>Odd decimal<input required type="number" inputMode="decimal" min="1.01" max="1000" step="0.01" value={odds} onChange={(e) => setOdds(e.target.value)} /></label>
                  <label>Stake (€)<input required type="number" inputMode="decimal" min="0.01" max="100000" step="0.01" value={stake} onChange={(e) => setStake(e.target.value)} /></label>
                  <label>Data/hora<input required type="datetime-local" value={kickoff} onChange={(e) => setKickoff(e.target.value)} /></label>
                  <button className="primary-btn" type="submit"><Plus size={15} /> Guardar aposta</button>
                </form>
                {error && <div className="notice-box error" role="alert">{error}</div>}
                {message && <div className="notice-box success" role="status">{message}</div>}
              </div>
            </details>
          )}

          {sectionTab === "summary" && (
            <div>
          <div className="subpanel-head">
            <div><h3>Histórico</h3></div>
            <div className="toolbar-actions">
              {ordered.length > 0 && (
                <>
                  <a className="secondary-btn" href={exportUrl} download="marb0ro-historico-apostas.csv"><Download size={14} /> CSV</a>
                  <a className="secondary-btn" href={backupUrl} download="marb0ro-copia-seguranca.json"><ShieldCheck size={14} /> JSON</a>
                </>
              )}
              <label className="secondary-btn file-btn">
                <Upload size={14} /> Restaurar
                <input type="file" accept="application/json,.json" onChange={restoreBackup} aria-label="Restaurar JSON" />
              </label>
            </div>
          </div>
          {ordered.length > 0 && (
            <div className="filter-bar">
              <div className="segmented-tabs" role="tablist" aria-label="Filtrar estado das apostas">
                <button
                  type="button"
                  role="tab"
                  aria-selected={historyFilter === "all"}
                  className={historyFilter === "all" ? "seg-tab active" : "seg-tab"}
                  onClick={() => setHistoryFilter("all")}
                >
                  Todas ({inPeriod.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={historyFilter === "pending"}
                  className={historyFilter === "pending" ? "seg-tab active" : "seg-tab"}
                  onClick={() => setHistoryFilter("pending")}
                >
                  Pendentes ({inPeriod.filter((b) => b.status === "pending").length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={historyFilter === "won"}
                  className={historyFilter === "won" ? "seg-tab active" : "seg-tab"}
                  onClick={() => setHistoryFilter("won")}
                >
                  Ganhas ({inPeriod.filter((b) => b.status === "won").length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={historyFilter === "lost"}
                  className={historyFilter === "lost" ? "seg-tab active" : "seg-tab"}
                  onClick={() => setHistoryFilter("lost")}
                >
                  Perdidas ({inPeriod.filter((b) => b.status === "lost").length})
                </button>
              </div>
              <div className="filter-controls">
                <select value={historyDays} onChange={(e) => setHistoryDays(Number(e.target.value))} aria-label="Período">
                  <option value={0}>Desde sempre</option>
                  <option value={7}>Últimos 7 dias</option>
                  <option value={30}>Últimos 30 dias</option>
                  <option value={90}>Últimos 3 meses</option>
                  <option value={365}>Último ano</option>
                </select>
                {historyLeagues.length > 1 && (
                  <select value={historyLeague} onChange={(e) => setHistoryLeague(e.target.value)} aria-label="Competição">
                    <option value="all">Todas as competições</option>
                    {historyLeagues.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                )}
                <div className="inline-search">
                  <Search size={15} />
                  <input
                    type="search"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Filtrar encontro, liga ou mercado…"
                    aria-label="Filtrar histórico de apostas"
                  />
                </div>
              </div>
            </div>
          )}
          {isFiltered && filteredOrdered.length > 0 && (
            <p className="muted-inline">
              {filteredOrdered.length} {filteredOrdered.length === 1 ? "aposta" : "apostas"}: {filteredMetrics.won} ganhas, {filteredMetrics.lost} perdidas, {filteredMetrics.profit >= 0 ? "lucro" : "prejuízo"} de {money(Math.abs(filteredMetrics.profit))}. O ficheiro CSV leva só estas.
            </p>
          )}
          {!ordered.length ? (
            <div className="empty-box"><Activity size={26} /><h4>Sem apostas registadas</h4></div>
          ) : !filteredOrdered.length ? (
            <div className="empty-box"><Activity size={26} /><h4>Nenhuma aposta corresponde aos filtros aplicados</h4></div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Encontro</th>
                    <th>Mercado</th>
                    <th className="num-col">Prob.</th>
                    <th className="num-col">Odd</th>
                    <th className="num-col">CLV</th>
                    <th className="num-col">Stake</th>
                    <th>Estado</th>
                    <th className="num-col">Resultado</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrdered.map((bet) => (
                    <tr key={bet.id}>
                      <td>
                        <strong>{bet.match}</strong>
                        <small>{bet.league}</small>
                      </td>
                      <td>{bet.market}<small>{bet.selection}</small></td>
                      <td className="mono-num num-col">{(bet.probability * 100).toFixed(1)}%</td>
                      <td className="mono-num num-col">{bet.odds.toFixed(2)}</td>
                      <td className={`mono-num num-col ${typeof bet.clv === "number" && bet.clv >= 0 ? "text-positive" : typeof bet.clv === "number" ? "text-danger" : ""}`}>
                        {typeof bet.clv === "number" ? (bet.clv * 100).toFixed(1) + "%" : "—"}
                      </td>
                      <td className="mono-num num-col">{money(bet.stake)}</td>
                      <td><span className={`bet-state bet-state-${bet.status}`}>{statusLabel[bet.status]}</span></td>
                      <td className="num-col">
                        {bet.status === "pending" ? (
                          <div className="bet-settle-actions">
                            <button
                              type="button"
                              disabled={settlingBetId !== null}
                              onClick={() => void settle(bet.id, "won")}
                            >
                              Ganha
                            </button>
                            <button
                              type="button"
                              disabled={settlingBetId !== null}
                              onClick={() => void settle(bet.id, "lost")}
                            >
                              Perdida
                            </button>
                            <button
                              type="button"
                              disabled={settlingBetId !== null}
                              onClick={() => void settle(bet.id, "void")}
                            >
                              Anulada
                            </button>
                          </div>
                        ) : (
                          <strong className={bet.status === "won" ? "mono-num text-positive" : bet.status === "lost" ? "mono-num text-danger" : "mono-num"}>
                            {bet.status === "void" ? "—" : money(bet.status === "won" ? bet.stake * (bet.odds - 1) : -bet.stake)}
                          </strong>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          </div>
          )}
        </section>
      )}
    </div>
  );
}
