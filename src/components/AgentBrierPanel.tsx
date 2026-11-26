import { useEffect, useMemo, useState } from "react";
import { Activity, RefreshCw } from "lucide-react";
import {
  computeRollingBrierByFamily,
  updateCalibrationFromJournal,
} from "../lib/agent-evolution";

export default function AgentBrierPanel() {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const sync = () => setTick((t) => t + 1);
    window.addEventListener("marb0ro:state-updated", sync);
    window.addEventListener("marb0ro:hydrated", sync);
    return () => {
      window.removeEventListener("marb0ro:state-updated", sync);
      window.removeEventListener("marb0ro:hydrated", sync);
    };
  }, []);

  const rows = useMemo(() => {
    if (typeof window === "undefined") return [];
    return computeRollingBrierByFamily(window.localStorage);
  }, [tick]);

  const refresh = () => {
    if (typeof window === "undefined") return;
    updateCalibrationFromJournal(window.localStorage);
    setTick((t) => t + 1);
  };

  return (
    <section className="panel stack-lg">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Agentes · Calibração</span>
          <h2>Brier rolling 30 / 90 dias</h2>
          <p>
            Brier mais baixo = melhor calibração. Usado nos pesos de fiabilidade (holdout + acumulado).
          </p>
        </div>
        <div className="panel-actions">
          <button type="button" className="secondary-btn" onClick={refresh}>
            <RefreshCw size={14} /> Atualizar calibração
          </button>
        </div>
      </div>

      {!rows.length ? (
        <div className="empty-box">
          Ainda sem settles com famílias de agentes. Liquida tips no diário para popular.
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Família</th>
                <th>Jogos 30d</th>
                <th>Brier 30d</th>
                <th>Acerto 30d</th>
                <th>Jogos 90d</th>
                <th>Brier 90d</th>
                <th>Acerto 90d</th>
                <th>Peso</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.family}>
                  <td>
                    <strong>{r.family}</strong>
                  </td>
                  <td className="mono-num">{r.n30}</td>
                  <td className="mono-num">
                    {r.brier30 === null ? "—" : r.brier30.toFixed(3)}
                  </td>
                  <td className="mono-num">
                    {r.hit30 === null ? "—" : (r.hit30 * 100).toFixed(0) + "%"}
                  </td>
                  <td className="mono-num">{r.n90}</td>
                  <td className="mono-num">
                    {r.brier90 === null ? "—" : r.brier90.toFixed(3)}
                  </td>
                  <td className="mono-num">
                    {r.hit90 === null ? "—" : (r.hit90 * 100).toFixed(0) + "%"}
                  </td>
                  <td className="mono-num">{(r.reliability * 100).toFixed(0)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="notice-box">
        <Activity size={16} />
        <span>
          Holdout 14 dias nos pesos · calibração liga×mercado · blend CLV · agente de linha ·
          correlação · supervisor TVD.
        </span>
      </div>
    </section>
  );
}
