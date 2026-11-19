import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { toSafeCsv } from "../lib/csv";
import { Activity, ChartNoAxesCombined, CheckCircle2, Clock3, Download, Plus, ShieldCheck, Upload, TrendingUp } from "lucide-react";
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
import { settleBankrollBet } from "../lib/bankroll";
import { updateTipOutcome } from "../lib/tip-journal";
import BankrollPanel from "./BankrollPanel";
import TipJournalPanel from "./TipJournalPanel";
import AgentBrierPanel from "./AgentBrierPanel";

const euro = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" });
const dateTimeLocal = () => {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
};
const id = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "bet-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);

const statusLabel: Record<BetStatus, string> = {
  pending: "Pendente",
  won: "Ganha",
  lost: "Perdida",
  void: "Anulada",
};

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

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === "marb0ro-bets:bet-ledger:v1" || event.key === null) {
        setRecords(loadBetLedger(window.localStorage));
      }
    };
    const refreshFromBus = () => setRecords(loadBetLedger(window.localStorage));
    window.addEventListener("storage", sync);
    window.addEventListener("marb0ro:state-updated", refreshFromBus);
    window.addEventListener("marb0ro:hydrated", refreshFromBus);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("marb0ro:state-updated", refreshFromBus);
      window.removeEventListener("marb0ro:hydrated", refreshFromBus);
    };
  }, []);

  const metrics = useMemo(() => calculateBetMetrics(records), [records]);
  const ordered = useMemo(
    () => [...records].sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt)),
    [records]
  );

  const equityCurve = useMemo(() => {
    const settled = records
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
  }, [records]);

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

  const settle = (betId: string, result: Exclude<BetStatus, "pending">) => {
    setError("");
    setMessage("");
    try {
      const updated = settleBet(window.localStorage, betId, result);
      settleBankrollBet(window.localStorage, betId, result);
      updateTipOutcome(window.localStorage, betId, result);
      setRecords(updated);
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
      setMessage("Resultado atualizado.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível liquidar o registo.");
    }
  };

  const money = (value: number) => euro.format(value);
  const roi = metrics.roi === null ? "—" : (metrics.roi * 100).toFixed(1) + "%";
  const hitRate = metrics.hitRate === null ? "—" : (metrics.hitRate * 100).toFixed(1) + "%";
  const clv =
    metrics.averageClv === null || metrics.averageClv === undefined
      ? "—"
      : (metrics.averageClv * 100).toFixed(1) + "%";

  const exportRows = [
    ["Encontro", "Competição", "Mercado", "Seleção", "Probabilidade", "Odd", "Stake EUR", "Estado", "Data do jogo", "Registada em", "Liquidada em"],
    ...ordered.map((bet) => [
      bet.match, bet.league, bet.market, bet.selection, bet.probability, bet.odds, bet.stake,
      statusLabel[bet.status], bet.kickoff, bet.capturedAt, bet.settledAt ?? "",
    ]),
  ];
  const exportUrl = "data:text/csv;charset=utf-8," + encodeURIComponent(toSafeCsv(exportRows));
  const backupUrl =
    "data:application/json;charset=utf-8," +
    encodeURIComponent(JSON.stringify({ schema: BET_LEDGER_SCHEMA, exportedAt: new Date().toISOString(), records: ordered }, null, 2));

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
      <BankrollPanel />
      <TipJournalPanel />
      <AgentBrierPanel />

      <section className="panel stack-lg">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Controlo pessoal · Histórico local</span>
            <h2>Desempenho das apostas</h2>
            <p>
              Stakes do scanner tipster sincronizam aqui automaticamente. CLV quando há closing odds.
            </p>
          </div>
          <span className="status-text">{metrics.total} registos</span>
        </div>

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
            <small>{metrics.won}W · {metrics.lost}L</small>
          </div>
          <div className="kpi-card">
            <div className="kpi-head"><span>CLV médio</span><Clock3 size={17} /></div>
            <strong>{clv}</strong>
            <small>Skill vs closing line</small>
          </div>
        </div>

        {equityCurve.length >= 2 && (
          <div className="chart-box">
            <div className="subpanel-head"><div><h3>Evolução acumulada (€)</h3></div></div>
            <div style={{ width: "100%", height: 200 }}>
              <ResponsiveContainer>
                <AreaChart data={equityCurve} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(128,158,130,0.14)" />
                  <XAxis dataKey="index" stroke="#96a899" fontSize={12} />
                  <YAxis stroke="#96a899" fontSize={12} unit=" €" />
                  <Tooltip contentStyle={{ background: "#121b15", border: "1px solid #354739", borderRadius: 8, color: "#edf4ec", fontSize: 12 }} formatter={(val) => [`${val} €`, "Acumulado"]} />
                  <Area type="monotone" dataKey="acumulado" stroke="#9cd673" fill="rgba(156, 214, 115, 0.16)" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        <div className="form-card">
          <div className="subpanel-head"><div><h3>Adicionar aposta realizada</h3></div></div>
          <form className="bet-entry-form" onSubmit={submit}>
            <label>Encontro<input required maxLength={160} value={match} onChange={(e) => setMatch(e.target.value)} placeholder="Ex.: Benfica vs Porto" /></label>
            <label>Competição<input required maxLength={160} value={league} onChange={(e) => setLeague(e.target.value)} /></label>
            <label>Mercado<input required maxLength={160} value={market} onChange={(e) => setMarket(e.target.value)} /></label>
            <label>Seleção<input required maxLength={160} value={selection} onChange={(e) => setSelection(e.target.value)} /></label>
            <label>Probabilidade (%)<input required type="number" min="0.1" max="100" step="0.1" value={probability} onChange={(e) => setProbability(e.target.value)} /></label>
            <label>Odd decimal<input required type="number" min="1.01" max="1000" step="0.01" value={odds} onChange={(e) => setOdds(e.target.value)} /></label>
            <label>Stake (€)<input required type="number" min="0.01" max="100000" step="0.01" value={stake} onChange={(e) => setStake(e.target.value)} /></label>
            <label>Data/hora<input required type="datetime-local" value={kickoff} onChange={(e) => setKickoff(e.target.value)} /></label>
            <button className="primary-btn" type="submit"><Plus size={15} /> Guardar aposta</button>
          </form>
          {error && <div className="notice-box error" role="alert">{error}</div>}
          {message && <div className="notice-box success" role="status">{message}</div>}
        </div>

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
          {!ordered.length ? (
            <div className="empty-box"><Activity size={26} /><h4>Sem apostas registadas</h4></div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Encontro</th><th>Mercado</th><th className="num-col">Prob.</th><th className="num-col">Odd</th><th className="num-col">Stake</th><th>Estado</th><th className="num-col">Resultado</th>
                  </tr>
                </thead>
                <tbody>
                  {ordered.map((bet) => (
                    <tr key={bet.id}>
                      <td>
                        <strong>{bet.match}</strong>
                        <small>{bet.league}</small>
                      </td>
                      <td>{bet.market}<small>{bet.selection}</small></td>
                      <td className="mono-num num-col">{(bet.probability * 100).toFixed(1)}%</td>
                      <td className="mono-num num-col">{bet.odds.toFixed(2)}</td>
                      <td className="mono-num num-col">{money(bet.stake)}</td>
                      <td><span className={`bet-state bet-state-${bet.status}`}>{statusLabel[bet.status]}</span></td>
                      <td className="num-col">
                        {bet.status === "pending" ? (
                          <div className="bet-settle-actions">
                            <button type="button" onClick={() => settle(bet.id, "won")}>Ganha</button>
                            <button type="button" onClick={() => settle(bet.id, "lost")}>Perdida</button>
                            <button type="button" onClick={() => settle(bet.id, "void")}>Anulada</button>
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
      </section>
    </div>
  );
}
