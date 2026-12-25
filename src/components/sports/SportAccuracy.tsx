import { useMemo, useState } from "react";
import type { OtherSport } from "../../lib/multi-sport";
import { MULTI_SPORT_AGENT_SPECS, type computeMultiSportAgentWeights } from "../../lib/multi-sport-agents";
import {
  computeMultiSportConfidenceBuckets, type MultiSportCalibrationAdjustment, type MultiSportValidationReport,
} from "../../lib/multi-sport-calibration";
import { summarizeMultiSportLedger, type MultiSportForecastLedgerRecord } from "../../lib/multi-sport-ledger";
import SportExperts from "./SportExperts";
import { SPORT_NAME } from "../../lib/sport-card";
import { pct } from "../../types";

const COUNCIL_FAMILIES = [
  "Todas",
  "Força estrutural",
  "Forma e contexto",
  "Mercados e preços",
  "Modelo de totais",
  "Contexto avançado",
  "Ritmo live & risco",
] as const;

/** Quanto acertam o modelo e os agentes em cada modalidade. */
export default function SportAccuracy({ records, validationBySport, calibrationBySport, learning }: {
  records: MultiSportForecastLedgerRecord[];
  validationBySport: Record<string, MultiSportValidationReport>;
  calibrationBySport: Record<string, MultiSportCalibrationAdjustment>;
  learning: ReturnType<typeof computeMultiSportAgentWeights>;
}) {
  const [agentFamilyFilter, setAgentFamilyFilter] = useState<string>("Todas");
  const ledgerSummary = useMemo(() => summarizeMultiSportLedger(records), [records]);
  const confidenceBuckets = useMemo(() => computeMultiSportConfidenceBuckets(records), [records]);
  const filteredLeaderboardStats = useMemo(
    () => learning.stats.filter((s) => agentFamilyFilter === "Todas" || s.family === agentFamilyFilter),
    [learning.stats, agentFamilyFilter]
  );

  return (
    <div className="stack-lg">
      <SportExperts />
      <div className="subpanel">
        <div className="clean-card-head">
          <div>
            <h3>Acerto por modalidade</h3>
            <p className="card-body-text">
              Cada previsão pré-evento é congelada antes do início e comparada com as odds sem margem para desbloquear apenas quando supera Brier e Log Loss com amostra mínima.
            </p>
          </div>
                  </div>

        {ledgerSummary.length === 0 ? (
          <p className="muted-inline">
            Ainda não existem previsões pré-evento registadas. A recolha começa ao abrires jogos por começar.
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Modalidade</th>
                  <th className="num-col">Registos</th>
                  <th className="num-col">Liquidados</th>
                  <th className="num-col">Acerto</th>
                  <th className="num-col">Brier Modelo</th>
                  <th className="num-col">Brier Mercado</th>
                  <th className="num-col">Log Loss</th>
                  <th>Estado de Validação</th>
                </tr>
              </thead>
              <tbody>
                {ledgerSummary.map((item) => {
                  const val = validationBySport[item.sport];
                  const cal = calibrationBySport[item.sport];
                  return (
                    <tr key={item.sport}>
                      <td>
                        <strong>{SPORT_NAME[item.sport as OtherSport] ?? item.sport}</strong>
                      </td>
                      <td className="num-col mono-num">{item.forecasts}</td>
                      <td className="num-col mono-num">
                        {item.settled} <small>({item.pending} pend.)</small>
                      </td>
                      <td className="num-col mono-num">
                        {item.accuracy !== null ? `${(item.accuracy * 100).toFixed(1)}%` : "—"}
                      </td>
                      <td className="num-col mono-num">
                        {item.brier !== null ? item.brier.toFixed(3) : "—"}
                      </td>
                      <td className="num-col mono-num">
                        {val?.market.brier !== null && val?.market.brier !== undefined
                          ? val.market.brier.toFixed(3)
                          : "—"}
                      </td>
                      <td className="num-col mono-num">
                        {item.logLoss !== null ? item.logLoss.toFixed(3) : "—"}
                      </td>
                      <td>
                        <span className={val?.eligible ? "text-positive" : "muted-inline"}>
                          {val?.eligible
                            ? "Validada vs mercado"
                            : cal?.calibrationApplied
                              ? `Compressão ${(cal.shrinkageTowardCenter * 100).toFixed(0)}% ativa`
                              : `Em recolha (${item.settled}/20)`}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="subpanel">
        <h3>O que o modelo previa e o que aconteceu</h3>
        <p className="card-body-text">
          Compara a probabilidade média atribuída pelo modelo em cada faixa com a taxa real observada após o fecho dos encontros.
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Faixa de Probabilidade</th>
                <th className="num-col">Jogos</th>
                <th className="num-col">Média Prevista</th>
                <th className="num-col">Taxa Real</th>
                <th className="num-col">Desvio (pp)</th>
              </tr>
            </thead>
            <tbody>
              {confidenceBuckets.map((b) => (
                <tr key={b.label}>
                  <td className="mono-num">
                    <strong>{b.label}</strong>
                  </td>
                  <td className="num-col mono-num">{b.count}</td>
                  <td className="num-col mono-num">
                    {b.avgPredicted !== null ? pct(b.avgPredicted) : "—"}
                  </td>
                  <td className="num-col mono-num">
                    {b.realizedRate !== null ? pct(b.realizedRate) : "—"}
                  </td>
                  <td
                    className={`num-col mono-num ${
                      b.gapPp === null
                        ? ""
                        : b.gapPp >= -2
                          ? "text-positive"
                          : "text-warning"
                    }`}
                  >
                    {b.gapPp !== null ? `${b.gapPp >= 0 ? "+" : ""}${b.gapPp} pp` : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="subpanel">
        <div className="clean-card-head">
          <div>
            <h3>Desempenho dos {MULTI_SPORT_AGENT_SPECS.length} Agentes Autônomos Multidesportivos</h3>
            <p className="card-body-text">
              Cada agente recebe peso adaptativo (0,55x a 1,45x) conforme o seu Brier Score histórico fora da amostra.
            </p>
          </div>
        </div>
        <div className="segmented-tabs" role="tablist" aria-label="Filtrar família de agentes">
          {COUNCIL_FAMILIES.map((fam) => (
            <button
              key={fam}
              type="button"
              role="tab"
              aria-selected={agentFamilyFilter === fam}
              className={agentFamilyFilter === fam ? "seg-tab active" : "seg-tab"}
              onClick={() => setAgentFamilyFilter(fam)}
            >
              {fam}
            </button>
          ))}
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Agente</th>
                <th>Família</th>
                <th className="num-col">Resolvidos</th>
                <th className="num-col">Acerto</th>
                <th className="num-col">Brier</th>
                <th className="num-col">Peso</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {filteredLeaderboardStats.map((st) => (
                <tr key={st.id}>
                  <td>
                    <strong>{st.name}</strong>
                  </td>
                  <td className="muted-inline">{st.family}</td>
                  <td className="num-col mono-num">{st.resolved}</td>
                  <td className="num-col mono-num">
                    {st.hitRate !== null ? `${(st.hitRate * 100).toFixed(1)}%` : "—"}
                  </td>
                  <td className="num-col mono-num">
                    {st.brier !== null ? st.brier.toFixed(3) : "—"}
                  </td>
                  <td className="num-col mono-num">{st.learnedWeight.toFixed(2)}x</td>
                  <td>
                    <span
                      className={
                        st.status === "reforçado"
                          ? "text-positive"
                          : st.status === "penalizado"
                            ? "text-warning"
                            : "muted-inline"
                      }
                    >
                      {st.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
