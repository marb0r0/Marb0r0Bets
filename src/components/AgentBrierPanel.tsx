import { useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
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
          <h2>Acerto dos especialistas nas tuas apostas</h2>
          <p>
            No erro, menos é melhor. Quanto menor, mais peso tem o especialista.
          </p>
        </div>
        <div className="panel-actions">
          <button type="button" className="secondary-btn" onClick={refresh}>
            <RefreshCw size={14} /> Atualizar
          </button>
        </div>
      </div>

      {!rows.length ? (
        <div className="empty-box">
          Aparece quando fechares apostas no diário.
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Especialista</th>
                <th>Jogos, 30 dias</th>
                <th>Erro, 30 dias</th>
                <th>Acerto, 30 dias</th>
                <th>Jogos, 90 dias</th>
                <th>Erro, 90 dias</th>
                <th>Acerto, 90 dias</th>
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
    </section>
  );
}
