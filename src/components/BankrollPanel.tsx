import { useMemo, useState } from "react";
import { PiggyBank, ShieldAlert, Wallet } from "lucide-react";
import {
  getExposureStatus,
  loadBankroll,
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

  const status = useMemo(() => {
    if (typeof window === "undefined") return null;
    return getExposureStatus(window.localStorage, TIPSTER_STRICT);
  }, [snap]);

  const save = () => {
    setErr("");
    setMsg("");
    const amount = Number(input.replace(",", "."));
    try {
      const next = setBankrollAmount(window.localStorage, amount);
      setSnap(next);
      setMsg("Banca atualizada.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Valor inválido.");
    }
  };

  if (!status) return null;

  return (
    <section className="panel stack-md">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Disciplina · Teto diário {(TIPSTER_STRICT.maxDailyExposurePct * 100).toFixed(0)}%</span>
          <h2>Gestão de banca</h2>
          <p>
            Stake máxima por aposta {(TIPSTER_STRICT.maxStakePct * 100).toFixed(1)}% · ¼-Kelly com teto.
            Quando a exposição diária esgota, o modo tipster deixa de sugerir novos stakes.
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
          <small>Capital de trabalho</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Stake hoje</span>
            <PiggyBank size={17} />
          </div>
          <strong>{euro.format(status.dailyStaked)}</strong>
          <small>{(status.dailyUsedPct * 100).toFixed(0)}% do teto diário</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Exposição aberta</span>
            <ShieldAlert size={17} />
          </div>
          <strong>{euro.format(status.openExposure)}</strong>
          <small>Apostas ainda pendentes</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Disponível hoje</span>
            <Wallet size={17} />
          </div>
          <strong className={status.canBet ? "text-positive" : "text-danger"}>
            {euro.format(status.dailyRemaining)}
          </strong>
          <small>{status.message}</small>
        </div>
      </div>

      <div className="form-card">
        <div className="subpanel-head">
          <div>
            <h3>Definir banca</h3>
            <p>Atualiza o capital base usado para calcular stakes percentuais.</p>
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
        {!status.canBet && (
          <div className="notice-box error" role="alert">
            <ShieldAlert size={16} />
            <span>Modo defensivo: exposição diária esgotada. Não abras novas posições hoje.</span>
          </div>
        )}
      </div>
    </section>
  );
}
