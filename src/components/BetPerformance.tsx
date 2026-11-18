import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { Activity, ChartNoAxesCombined, CheckCircle2, Clock3, Download, Plus, ShieldCheck, Upload, TrendingUp } from "lucide-react";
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

const euro = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" });
const dateTimeLocal = () => {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
};
const id = () => typeof crypto !== "undefined" && "randomUUID" in crypto
  ? crypto.randomUUID()
  : "bet-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);

const csvCell = (value: string | number) => {
  const raw = String(value);
  const safe = typeof value === "string" && /^\s*[=+\-@]/.test(raw) ? "'" + raw : raw;
  return '"' + safe.replace(/"/g, '""') + '"';
};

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
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  const metrics = useMemo(() => calculateBetMetrics(records), [records]);
  const ordered = useMemo(
    () => [...records].sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt)),
    [records]
  );

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    const p = Number(probability) / 100;
    const price = Number(odds);
    const amount = Number(stake);
    if (!Number.isFinite(p) || p <= 0 || p > 1 || !Number.isFinite(price) || price <= 1
      || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(Date.parse(kickoff))) {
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
      setMatch("");
      setLeague("");
      setSelection("");
      setKickoff("");
      setMessage("Aposta registada no histórico local.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível guardar o registo.");
    }
  };

  const settle = (betId: string, result: Exclude<BetStatus, "pending">) => {
    setError("");
    setMessage("");
    try {
      setRecords(settleBet(window.localStorage, betId, result));
      setMessage("Resultado atualizado.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível liquidar o registo.");
    }
  };

  const money = (value: number) => euro.format(value);
  const roi = metrics.roi === null ? "—" : (metrics.roi * 100).toFixed(1) + "%";
  const hitRate = metrics.hitRate === null ? "—" : (metrics.hitRate * 100).toFixed(1) + "%";
  const exportRows = [
    ["Encontro", "Competição", "Mercado", "Seleção", "Probabilidade", "Odd", "Stake EUR", "Estado", "Data do jogo", "Registada em", "Liquidada em"],
    ...ordered.map(bet => [bet.match, bet.league, bet.market, bet.selection, bet.probability, bet.odds, bet.stake, statusLabel[bet.status], bet.kickoff, bet.capturedAt, bet.settledAt ?? ""])
  ];
  const exportCsv = "\uFEFF" + exportRows.map(row => row.map(csvCell).join(";")).join("\r\n");
  const exportUrl = "data:text/csv;charset=utf-8," + encodeURIComponent(exportCsv);
  const backupJson = JSON.stringify({ schema: BET_LEDGER_SCHEMA, exportedAt: new Date().toISOString(), records: ordered }, null, 2);
  const backupUrl = "data:application/json;charset=utf-8," + encodeURIComponent(backupJson);

  const restoreBackup = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    setMessage("");
    if (file.size > 5 * 1024 * 1024) { setError("O ficheiro excede o limite de 5 MB."); return; }
    try {
      const result = importBetLedger(window.localStorage, await file.text());
      setRecords(loadBetLedger(window.localStorage));
      setMessage(`Cópia restaurada: ${result.imported} novos registos adicionados; ${result.skipped} ignorados (duplicados ou inválidos).`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível restaurar a cópia.");
    }
  };

  return (
    <section className="panel bet-performance">
      <div className="panel-head">
        <div>
          <div className="eyebrow">CONTROLO DE RESULTADOS · HISTÓRICO LOCAL</div>
          <h2>Desempenho das apostas</h2>
          <p>Regista apenas apostas que efetivamente fizeste. As odds e probabilidades ficam guardadas como fotografia do momento do registo.</p>
        </div>
        <span className="tag"><Activity size={14} /> {metrics.total} REGISTOS</span>
      </div>

      <div className="notice"><ShieldCheck size={16} /> Registo manual e privado neste navegador. A aplicação não consegue confirmar apostas feitas numa casa de apostas. Não sincroniza nem transmite os teus dados.</div>

      <div className="metric-grid bet-metric-grid">
        <div className="metric-card"><div className="metric-top"><div className="metric-icon green"><TrendingUp size={17} /></div></div><div className="metric-value">{money(metrics.profit)}</div><div className="metric-label">Lucro / prejuízo</div><div className="metric-change">Apostas liquidadas · anuladas excluídas</div></div>
        <div className="metric-card"><div className="metric-top"><div className="metric-icon blue"><ChartNoAxesCombined size={17} /></div></div><div className="metric-value">{roi}</div><div className="metric-label">ROI</div><div className="metric-change">Lucro ÷ stake liquidada</div></div>
        <div className="metric-card"><div className="metric-top"><div className="metric-icon purple"><CheckCircle2 size={17} /></div></div><div className="metric-value">{hitRate}</div><div className="metric-label">Taxa de acerto</div><div className="metric-change">{metrics.won} ganhas · {metrics.lost} perdidas</div></div>
        <div className="metric-card"><div className="metric-top"><div className="metric-icon blue"><Clock3 size={17} /></div></div><div className="metric-value">{metrics.pending}</div><div className="metric-label">Por liquidar</div><div className="metric-change">De {metrics.total} registos totais</div></div>
      </div>

      <div className="bet-performance-extra">
        <div><span>Stake liquidada</span><b>{money(metrics.staked)}</b></div>
        <div><span>Odd média</span><b>{metrics.averageOdds === null ? "—" : metrics.averageOdds.toFixed(2)}</b></div>
        <div><span>Drawdown máximo</span><b>{money(metrics.maxDrawdown)}</b></div>
        <div><span>EV teórico à odd registada</span><b>{money(metrics.expectedProfitAtCapture)}</b></div>
      </div>

      {!metrics.sampleSufficient && <p className="detail-empty bet-sample-note">Amostra ainda reduzida: são necessárias pelo menos 30 apostas liquidadas (sem anuladas) para considerar a amostra mínima do painel. Os valores atuais são descritivos, não prova de vantagem.</p>}
      {metrics.sampleSufficient && <p className="detail-empty bet-sample-note">A amostra mínima de 30 apostas liquidadas foi atingida. Continua a ser importante avaliar períodos, ligas e mercados separadamente.</p>}

      <div className="inner">
        <div className="panel-head"><div><div className="eyebrow">NOVO REGISTO</div><h2>Adicionar aposta realizada</h2><p>Introduz a odd realmente disponível quando colocaste a aposta, não uma cotação estimada.</p></div></div>
        <form className="bet-entry-form" onSubmit={submit}>
          <label>Encontro<input required maxLength={160} value={match} onChange={e => setMatch(e.target.value)} placeholder="Ex.: Benfica vs Porto" /></label>
          <label>Competição<input required maxLength={160} value={league} onChange={e => setLeague(e.target.value)} placeholder="Ex.: Liga Portugal" /></label>
          <label>Mercado<input required maxLength={160} value={market} onChange={e => setMarket(e.target.value)} placeholder="Ex.: 1X2" /></label>
          <label>Seleção<input required maxLength={160} value={selection} onChange={e => setSelection(e.target.value)} placeholder="Ex.: Benfica" /></label>
          <label>Probabilidade estimada (%)<input required type="number" min="0.1" max="100" step="0.1" value={probability} onChange={e => setProbability(e.target.value)} /></label>
          <label>Odd decimal<input required type="number" min="1.01" max="1000" step="0.01" value={odds} onChange={e => setOdds(e.target.value)} /></label>
          <label>Stake (€)<input required type="number" min="0.01" max="100000" step="0.01" value={stake} onChange={e => setStake(e.target.value)} /></label>
          <label>Data/hora do jogo<input required type="datetime-local" value={kickoff} onChange={e => setKickoff(e.target.value)} /></label>
          <button className="primary-btn" type="submit"><Plus size={15} /> Guardar aposta realizada</button>
        </form>
        {error && <div className="notice bet-error" role="alert">{error}</div>}
        {message && <div className="notice bet-success" role="status">{message}</div>}
      </div>

      <div className="inner">
        <div className="panel-head"><div><div className="eyebrow">REGISTOS E LIQUIDAÇÃO</div><h2>Histórico de apostas</h2><p>Quando o evento terminar, marca cada registo como ganho, perdido ou anulado.</p></div><div className="bet-history-actions">{ordered.length > 0 && <>
            <a className="subtle-btn" href={exportUrl} download="marb0ro-historico-apostas.csv" aria-label="Exportar histórico completo de apostas em CSV"><Download size={14} /> Exportar CSV</a>
            <a className="subtle-btn" href={backupUrl} download="marb0ro-copia-seguranca.json" aria-label="Descarregar cópia de segurança restaurável"><ShieldCheck size={14} /> Cópia JSON</a>
          </>}
          <label className="subtle-btn bet-import-label"><Upload size={14} /> Restaurar cópia
            <input type="file" accept="application/json,.json" onChange={restoreBackup} aria-label="Selecionar cópia de segurança JSON" />
          </label><span className="tag">{metrics.settled} LIQUIDADAS</span></div></div>
        {!ordered.length ? <div className="empty-state"><Activity size={26} /><h3>Ainda não tens apostas registadas</h3><p>Adiciona acima uma aposta que tenhas efetivamente realizado. O boletim virtual não é registado automaticamente.</p></div> :
          <div className="table-wrap"><table className="bet-ledger-table"><thead><tr><th>ENCONTRO / COMPETIÇÃO</th><th>MERCADO</th><th>PROB.</th><th>ODD</th><th>STAKE</th><th>ESTADO</th><th>RESULTADO</th></tr></thead><tbody>
            {ordered.map(bet => <tr key={bet.id}>
              <td><b>{bet.match}</b><small>{bet.league} · {new Date(bet.kickoff).toLocaleString("pt-PT", { dateStyle: "short", timeStyle: "short" })}</small></td>
              <td>{bet.market}<small>{bet.selection}</small></td>
              <td>{(bet.probability * 100).toFixed(1)}%</td>
              <td>{bet.odds.toFixed(2)}</td>
              <td>{money(bet.stake)}</td>
              <td><span className={"bet-status bet-status-" + bet.status}>{statusLabel[bet.status]}</span></td>
              <td>{bet.status === "pending" ? <div className="bet-settle-actions">
                <button type="button" onClick={() => settle(bet.id, "won")}>Ganha</button>
                <button type="button" onClick={() => settle(bet.id, "lost")}>Perdida</button>
                <button type="button" onClick={() => settle(bet.id, "void")}>Anulada</button>
              </div> : <b className={bet.status === "won" ? "bet-profit-positive" : bet.status === "lost" ? "bet-profit-negative" : ""}>{bet.status === "void" ? "Sem impacto" : money(bet.status === "won" ? bet.stake * (bet.odds - 1) : -bet.stake)}</b>}</td>
            </tr>)}
          </tbody></table></div>}
      </div>
      <div className="notice"><ShieldCheck size={16} /> Lucro calculado com odds decimais e stake fixa por aposta. ROI e taxa de acerto usam apenas apostas liquidadas; apostas anuladas são excluídas. O EV é uma estimativa baseada na probabilidade que registaste e não é lucro garantido.</div>
    </section>
  );
}

