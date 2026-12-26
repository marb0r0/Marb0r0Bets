import { useMemo } from "react";
import { isAdmin } from "../lib/role";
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
          <h2>Onde te corre melhor</h2>
          <p>O retorno diz quanto ganhaste por cada euro apostado. As anuladas e as que faltam decidir não contam.</p>
        </div>
        <span className="status-text">{rows.length > 0 && `${rows.length} combinações`}</span>
      </div>
      {!rows.length ? (
        <div className="empty-box">Aparece quando tiveres apostas decididas.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr>
              <th>Liga</th><th>Aposta</th><th className="num-col">Quantas</th>
              {isAdmin() && <><th className="num-col">Erro</th><th className="num-col">Erro logarítmico</th></>}
              <th className="num-col">Retorno</th><th className="num-col">Preço face à final</th><th>O que dizer</th>
            </tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.league + "|" + row.market}>
                  <td><strong>{row.league}</strong></td>
                  <td>{row.market}</td>
                  <td className="mono-num num-col">{row.observations}</td>
                  {isAdmin() && <><td className="mono-num num-col">{row.brier.toFixed(3)}</td><td className="mono-num num-col">{row.logLoss.toFixed(3)}</td></>}
                  <td className={`mono-num num-col ${(row.roi ?? 0) >= 0 ? "text-positive" : "text-danger"}`}>{pct(row.roi)}</td>
                  <td className="mono-num num-col">{row.averageClv === null ? "—" : pct(row.averageClv)}</td>
                  <td>
                    {!row.eligible ? (
                      <span className="muted-inline">
                        Cedo para dizer: faltam {Math.max(0, SEGMENT_SCORECARD_MIN_SAMPLE - row.observations)}
                      </span>
                    ) : (row.roi ?? 0) < -0.05 && row.brier >= 0.24 ? (
                      <span className="text-danger">Está a correr mal: a app deixa de a sugerir</span>
                    ) : (
                      <span className="text-positive">Já há apostas que cheguem para comparar</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="notice-box">
        <span>Só com {SEGMENT_SCORECARD_MIN_SAMPLE} apostas decididas numa linha é que ela começa a dizer alguma coisa. Mesmo assim, um bom período não garante o seguinte.</span>
      </div>
    </section>
  );
}
