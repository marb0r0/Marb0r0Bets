import { useEffect, useMemo, useState } from "react";
import { Eye, EyeOff, PiggyBank, ShieldAlert, Wallet, TrendingDown } from "lucide-react";
import {
  computeSettledUnitPreview,
  getExposureStatus,
  loadBankroll,
  loadBankrollBets,
  rebalanceSettledUnit,
  setBankrollAmount,
} from "../lib/bankroll";
import { TIPSTER_STRICT } from "../lib/tipster-engine";
import {
  isLimitIncreaseRequiringConfirmation,
  reconcileBankrollLedger,
  RESPONSIBLE_GAMING_RESOURCES,
} from "../lib/trust-audit";
import TelegramAlertsCard from "./TelegramAlertsCard";

const euro = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" });
const PRIVACY_KEY = "marb0ro-bets:privacy-hide-amounts:v1";

export default function BankrollPanel() {
  const [snap, setSnap] = useState(() =>
    typeof window === "undefined" ? null : loadBankroll(window.localStorage)
  );
  const [input, setInput] = useState(() => (snap ? String(snap.bankroll) : "1000"));
  const [hideAmounts, setHideAmounts] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(PRIVACY_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [pendingIncrease, setPendingIncrease] = useState<number | null>(null);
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

  const fmt = (value: number) => (hideAmounts ? "•••• €" : euro.format(value));

  const togglePrivacy = () => {
    const next = !hideAmounts;
    setHideAmounts(next);
    try {
      window.localStorage.setItem(PRIVACY_KEY, next ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
  };

  const status = useMemo(() => {
    if (typeof window === "undefined") return null;
    return getExposureStatus(window.localStorage, TIPSTER_STRICT);
  }, [snap]);

  const reconciliation = useMemo(() => {
    if (typeof window === "undefined" || !snap) return null;
    const bets = loadBankrollBets(window.localStorage);
    return reconcileBankrollLedger({
      bankroll: snap.bankroll,
      peakBankroll: snap.peakBankroll,
      openExposure: snap.openExposure,
      bets,
    });
  }, [snap]);

  const settledUnit = useMemo(() => {
    if (!snap) return null;
    return computeSettledUnitPreview(snap, 0.01);
  }, [snap]);

  const applySave = (amount: number) => {
    try {
      const next = setBankrollAmount(window.localStorage, amount);
      setSnap(next);
      setPendingIncrease(null);
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
      setMsg("Banca atualizada.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Valor inválido.");
    }
  };

  const save = () => {
    setErr("");
    setMsg("");
    const amount = Number(input.replace(",", "."));
    if (!Number.isFinite(amount) || amount < 10) {
      setErr("Insere um valor numérico igual ou superior a 10 €.");
      return;
    }
    if (snap && isLimitIncreaseRequiringConfirmation(snap.bankroll, amount)) {
      setPendingIncrease(amount);
      return;
    }
    applySave(amount);
  };

  const handleRebalance = () => {
    setErr("");
    const res = rebalanceSettledUnit(window.localStorage, 0.01);
    setSnap(loadBankroll(window.localStorage));
    window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
    setMsg(
      `Unidade reequilibrada sobre saldo fechado (${fmt(res.closedBankroll)}): 1u = ${fmt(res.unitEuro)}.`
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
            Stake máx {(TIPSTER_STRICT.maxStakePct * 100).toFixed(1)}% · ¼-Kelly (sujeito a perda e erro de modelo). Pausa automática se
            drawdown ≥ 8%.
          </p>
        </div>
        <button
          type="button"
          className="secondary-btn"
          onClick={togglePrivacy}
          aria-pressed={hideAmounts}
          aria-label={hideAmounts ? "Mostrar valores monetários" : "Ocultar valores monetários"}
        >
          {hideAmounts ? <Eye size={15} /> : <EyeOff size={15} />}
          <span>{hideAmounts ? "Mostrar €" : "Ocultar €"}</span>
        </button>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Banca</span>
            <Wallet size={17} />
          </div>
          <strong>{fmt(status.bankroll)}</strong>
          <small>
            Pico {fmt(status.peakBankroll)}
            {reconciliation ? ` · Disponível ${fmt(reconciliation.availableBalance)}` : ""}
          </small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Drawdown</span>
            <TrendingDown size={17} />
          </div>
          <strong className={ddHigh ? "text-danger" : undefined}>
            {(status.drawdownPct * 100).toFixed(1)}%
            {reconciliation ? ` (${fmt(reconciliation.drawdownEur)})` : ""}
          </strong>
          <small>{ddHigh ? "≥8% — modo defensivo" : "desde o pico"}</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Stake hoje / Semana</span>
            <PiggyBank size={17} />
          </div>
          <strong className="mono-num">
            {fmt(status.dailyStaked)} / {fmt(status.weeklyStaked)}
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
            Hoje {(status.dailyUsedPct * 100).toFixed(0)}% · Semana {(status.weeklyUsedPct * 100).toFixed(0)}% (teto {fmt(status.weeklyLimit)})
          </small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Disponível hoje / Unidade</span>
            <Wallet size={17} />
          </div>
          <strong className={status.canBet ? "text-positive" : "text-danger"}>
            {fmt(status.dailyRemaining)}
          </strong>
          <small>
            {settledUnit ? `1u fechada: ${fmt(settledUnit.unitEuro)} · ` : ""}
            {reconciliation ? `P&L fechado: ${fmt(reconciliation.realizedPnl)} · ` : ""}
            {status.message}
          </small>
        </div>
      </div>

      {reconciliation && !reconciliation.isReconciled && (
        <div className="notice-box error" role="alert">
          <ShieldAlert size={16} />
          <span>{reconciliation.warnings.join(" ")}</span>
        </div>
      )}

      <div className="form-card">
        <div className="subpanel-head">
          <div>
            <h3>Definir banca</h3>
            <p>Capital base para stakes percentuais (valores simulados/de acompanhamento, nunca apostas automáticas).</p>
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
              onChange={(e) => {
                setInput(e.target.value);
                if (pendingIncrease !== null) setPendingIncrease(null);
              }}
            />
          </label>
          <button type="button" className="primary-btn" onClick={save}>
            Guardar banca
          </button>
          <button type="button" className="secondary-btn" onClick={handleRebalance}>
            Reequilibrar unidade (saldo fechado)
          </button>
        </div>
        {pendingIncrease !== null && snap && (
          <div className="notice-box error" role="alert" aria-live="polite">
            <ShieldAlert size={16} />
            <span>
              Confirmas aumentar o capital base de {fmt(snap.bankroll)} para {fmt(pendingIncrease)}?
              Aumentar a banca também sobe os tetos diário e semanal de exposição.
            </span>
            <div className="toolbar-actions">
              <button
                type="button"
                className="primary-btn"
                onClick={() => applySave(pendingIncrease)}
              >
                Confirmar aumento
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setPendingIncrease(null)}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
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

      <TelegramAlertsCard />

      <aside className="notice-box" role="note" aria-label="Jogo responsável">
        <ShieldAlert size={16} />
        <span>
          Joga apenas por entretenimento: define um limite que possas perder e não persigas
          perdas. As probabilidades, ¼-Kelly e simulações são estimativas, não garantias de
          resultado. Apoio em Portugal:{" "}
          {RESPONSIBLE_GAMING_RESOURCES.map((res, idx) => (
            <span key={res.url}>
              {idx > 0 ? " · " : ""}
              <a href={res.url} target="_blank" rel="noopener noreferrer">
                {res.name} ({res.contact})
              </a>
            </span>
          ))}
          .
        </span>
      </aside>
    </section>
  );
}
