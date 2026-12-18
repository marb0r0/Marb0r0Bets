import { useEffect, useMemo, useState } from "react";
import { PiggyBank, ShieldAlert, Wallet, TrendingDown } from "lucide-react";
import {
  computeSettledUnitPreview,
  getExposureStatus,
  loadBankroll,
  rebalanceSettledUnit,
  setBankrollAmount,
} from "../lib/bankroll";
import { TIPSTER_STRICT } from "../lib/tipster-engine";

const euro = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" });

export default function BankrollPanel() {
  const [snap, setSnap] = useState(() =>
    typeof window === "undefined" ? null : loadBankroll(window.localStorage)
  );
  const [input, setInput] = useState(() => (snap ? String(snap.bankroll) : "1000"));
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    const sync = () => {
      const latest = loadBankroll(window.localStorage);
      setSnap(latest);
      setInput(String(latest.bankroll));
    };
    window.addEventListener("marb0ro:state-updated", sync);
    window.addEventListener("marb0ro:hydrated", sync);
    return () => {
      window.removeEventListener("marb0ro:state-updated", sync);
      window.removeEventListener("marb0ro:hydrated", sync);
    };
  }, []);

  const status = useMemo(() => {
    if (typeof window === "undefined") return null;
    return getExposureStatus(window.localStorage, TIPSTER_STRICT);
  }, [snap]);

  const settledUnit = useMemo(() => {
    if (!snap) return null;
    return computeSettledUnitPreview(snap, 0.01);
  }, [snap]);

  const save = () => {
    setErr("");
    setMsg("");
    const amount = Number(input.replace(",", "."));
    try {
      const next = setBankrollAmount(window.localStorage, amount);
      setSnap(next);
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
      setMsg("Banca atualizada.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Valor inválido.");
    }
  };

  const handleRebalance = () => {
    setErr("");
    const res = rebalanceSettledUnit(window.localStorage, 0.01);
    setSnap(loadBankroll(window.localStorage));
    window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
    setMsg(
      `Unidade reequilibrada sobre saldo fechado (${euro.format(res.closedBankroll)}): 1u = ${euro.format(res.unitEuro)}.`
    );
  };

  if (!status) return null;

  const ddHigh = status.drawdownPct >= 0.08;

  return (
    <section className="panel stack-md">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Disciplina · Teto diário {(TIPSTER_STRICT.maxDailyExposurePct * 100).toFixed(0)}%</span>
          <h2>Gestão de banca</h2>
          <p>
            Stake máx {(TIPSTER_STRICT.maxStakePct * 100).toFixed(1)}% · ¼-Kelly. Pausa automática se
            drawdown ≥ 8%.
          </p>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Banca</span>
            <Wallet size={17} />
          </div>
          <strong>{euro.format(status.bankroll)}</strong>
          <small>Pico {euro.format(status.peakBankroll)}</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Drawdown</span>
            <TrendingDown size={17} />
          </div>
          <strong className={ddHigh ? "text-danger" : undefined}>
            {(status.drawdownPct * 100).toFixed(1)}%
          </strong>
          <small>{ddHigh ? "≥8% — modo defensivo" : "desde o pico"}</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Stake hoje / Semana</span>
            <PiggyBank size={17} />
          </div>
          <strong className="mono-num">
            {euro.format(status.dailyStaked)} / {euro.format(status.weeklyStaked)}
          </strong>
          <div className="exposure-meter-row">
            <progress
              className={`exposure-progress ${status.dailyUsedPct >= 0.9 ? "is-danger" : status.dailyUsedPct >= 0.7 ? "is-warn" : ""}`}
              max={100}
              value={Math.min(100, Math.round(status.dailyUsedPct * 100))}
              aria-label="Exposição diária utilizada"
            />
            <progress
              className={`exposure-progress ${status.weeklyUsedPct >= 0.9 ? "is-danger" : status.weeklyUsedPct >= 0.7 ? "is-warn" : ""}`}
              max={100}
              value={Math.min(100, Math.round(status.weeklyUsedPct * 100))}
              aria-label="Exposição semanal utilizada"
            />
          </div>
          <small>
            Hoje {(status.dailyUsedPct * 100).toFixed(0)}% · Semana {(status.weeklyUsedPct * 100).toFixed(0)}% (teto {euro.format(status.weeklyLimit)})
          </small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Disponível hoje / Unidade</span>
            <Wallet size={17} />
          </div>
          <strong className={status.canBet ? "text-positive" : "text-danger"}>
            {euro.format(status.dailyRemaining)}
          </strong>
          <small>
            {settledUnit ? `1u fechada: ${euro.format(settledUnit.unitEuro)} · ` : ""}
            {status.message}
          </small>
        </div>
      </div>

      <div className="form-card">
        <div className="subpanel-head">
          <div>
            <h3>Definir banca</h3>
            <p>Capital base para stakes percentuais.</p>
          </div>
        </div>
        <div className="toolbar-actions">
          <label>
            Banca (€)
            <input
              type="number"
              min="10"
              step="1"
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
          </label>
          <button type="button" className="primary-btn" onClick={save}>
            Guardar banca
          </button>
          <button type="button" className="secondary-btn" onClick={handleRebalance}>
            Reequilibrar unidade (saldo fechado)
          </button>
        </div>
        {err && (
          <div className="notice-box error" role="alert">
            {err}
          </div>
        )}
        {msg && (
          <div className="notice-box success" role="status">
            {msg}
          </div>
        )}
        {(!status.canBet || ddHigh) && (
          <div className="notice-box error" role="alert">
            <ShieldAlert size={16} />
            <span>
              {!status.canBet
                ? status.message || "Exposição diária/semanal esgotada. Não abras novas posições."
                : "Drawdown elevado (≥8%). O tipster pode estar em pausa disciplinar."}
            </span>
          </div>
        )}
      </div>

      <aside className="notice-box" role="note" aria-label="Jogo responsável">
        <ShieldAlert size={16} />
        <span>
          Joga apenas por entretenimento: define um limite que possas perder e não persigas
          perdas. As probabilidades e simulações são estimativas, não garantias de resultado.
          Se apostar deixar de ser entretenimento, faz uma pausa e procura apoio local.
        </span>
      </aside>
    </section>
  );
}
