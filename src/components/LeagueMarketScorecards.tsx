import { useMemo } from "react";
import type { BetRecord } from "../lib/bet-ledger";
import { buildLeagueMarketScorecards, SEGMENT_SCORECARD_MIN_SAMPLE } from "../lib/league-market-scorecards";

const pct = (value: number | null) => value === null ? "—" : (value * 100).toFixed(1) + "%";

export default function LeagueMarketScorecards({ records }: { records: BetRecord[] }) {
  const rows = useMemo(() => buildLeagueMarketScorecards(records), [records]);
  return (
    <section className="panel stack-lg">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Avaliação · Fora da amostra observada</span>
          <h2>Scorecards por liga e mercado</h2>
          <p>Brier e Log Loss medem a qualidade probabilística; ROI e CLV medem resultado e qualidade do preço. Anuladas e pendentes ficam excluídas.</p>
        </div>
        <span className="status-text">{rows.length} segmentos</span>
      </div>
      {!rows.length ? (
        <div className="empty-box">Ainda não existem apostas liquidadas suficientes para criar segmentos.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr>
              <th>Liga</th><th>Mercado</th><th className="num-col">N</th>
              <th className="num-col">Brier ↓</th><th className="num-col">Log Loss ↓</th>
              <th className="num-col">ROI</th><th className="num-col">CLV médio</th><th>Validação</th>
            </tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.league + "|" + row.market}>
                  <td><strong>{row.league}</strong></td>
                  <td>{row.market}</td>
                  <td className="mono-num num-col">{row.observations}</td>
                  <td className="mono-num num-col">{row.brier.toFixed(3)}</td>
                  <td className="mono-num num-col">{row.logLoss.toFixed(3)}</td>
                  <td className={`mono-num num-col ${(row.roi ?? 0) >= 0 ? "text-positive" : "text-danger"}`}>{pct(row.roi)}</td>
                  <td className="mono-num num-col">{row.averageClv === null ? "—" : pct(row.averageClv) + " · n=" + row.clvObservations}</td>
                  <td>
                    {!row.eligible ? (
                      <span className="muted-inline">
                        Em avaliação · faltam {Math.max(0, SEGMENT_SCORECARD_MIN_SAMPLE - row.observations)}
                      </span>
                    ) : (row.roi ?? 0) < -0.05 && row.brier >= 0.24 ? (
                      <span className="text-danger">Pausa automática · degradação</span>
                    ) : (
                      <span className="text-positive">Amostra mínima atingida</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="notice-box">
        <span>Gate estatístico: {SEGMENT_SCORECARD_MIN_SAMPLE} resultados válidos por segmento. Uma amostra elegível não garante vantagem; os indicadores devem ser lidos em conjunto e confirmados ao longo do tempo.</span>
      </div>
    </section>
  );
}
