import { useMemo } from "react";
import { Activity, Download, ShieldCheck, Target, TrendingUp } from "lucide-react";
import type { Board, MatchView } from "../lib/football";
import { toSafeCsv } from "../lib/csv";
import {
  buildDecisionScan,
  calculateHistoricalLeagueMarketPerformance,
  calculateHistoricalMarketPerformance,
  type HistoricalMarketRecord,
} from "../lib/decision-engine";

type Props = { matches: MatchView[]; records: HistoricalMarketRecord[]; board: Board | null };
const percent = (value: number | null) =>
  value === null ? "—" : (value * 100).toFixed(1) + "%";
const marketName = (market: "1" | "X" | "2") =>
  market === "1" ? "Vitória casa" : market === "X" ? "Empate" : "Vitória fora";

export default function DecisionScanner({ matches, records, board }: Props) {
  const scan = useMemo(
    () =>
      buildDecisionScan(matches, {
        feedStatus: board?.feedStatus,
        generatedAt: board?.generatedAt,
      }),
    [matches, board?.feedStatus, board?.generatedAt]
  );
  const history = useMemo(
    () => calculateHistoricalMarketPerformance(records, (scan.threshold ?? 75) / 100),
    [records, scan.threshold]
  );
  const leagueHistory = useMemo(
    () =>
      calculateHistoricalLeagueMarketPerformance(records, (scan.threshold ?? 75) / 100),
    [records, scan.threshold]
  );
  const averageExpectedValue = scan.candidates.length
    ? scan.candidates.reduce((sum, item) => sum + item.expectedValue, 0) /
      scan.candidates.length
    : null;

  const csvRows = [
    [
      "Jogo",
      "Liga",
      "Mercado",
      "Seleção",
      "Probabilidade",
      "Odd",
      "Probabilidade justa mercado",
      "Edge",
      "Valor esperado",
      "Limiar aplicado",
      "Base do modelo",
      "Jogos históricos",
    ],
    ...scan.candidates.map((item) => [
      item.match,
      item.league,
      item.market,
      item.selection,
      item.probability.toFixed(4),
      item.odds.toFixed(2),
      item.fairMarketProbability.toFixed(4),
      item.edge.toFixed(4),
      item.expectedValue.toFixed(4),
      String(item.threshold),
      item.modelBasis,
      String(item.historicalMatches),
    ]),
  ];
  const csv = toSafeCsv(csvRows);
  const downloadUrl = "data:text/csv;charset=utf-8," + encodeURIComponent(csv);

  return (
    <section className="panel stack-lg">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Seleção matemática · Limiar dinâmico 75% → 1%</span>
          <h2>Scanner inteligente de valor</h2>
          <p>
            Procura jogos pré-live com odds verificadas superiores a 1,40, edge mínimo de 3% e valor esperado mínimo de 2%, escolhendo apenas uma seleção por jogo.
          </p>
        </div>
        {scan.candidates.length > 0 && (
          <a className="secondary-btn" href={downloadUrl} download="marb0ro-decisao.csv">
            <Download size={14} /> Exportar CSV
          </a>
        )}
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Limiar aplicado</span>
            <Target size={17} />
          </div>
          <strong>{scan.threshold === null ? "—" : `${scan.threshold}%`}</strong>
          <small>Probabilidade mínima encontrada</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Oportunidades elegíveis</span>
            <Activity size={17} />
          </div>
          <strong>{scan.candidates.length}</strong>
          <small>Uma seleção por encontro</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Valor esperado médio</span>
            <TrendingUp size={17} />
          </div>
          <strong>{averageExpectedValue === null ? "—" : percent(averageExpectedValue)}</strong>
          <small>Estimativa do modelo</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Jogos pré-live</span>
            <ShieldCheck size={17} />
          </div>
          <strong>{scan.preMatchCount}</strong>
          <small>Analisados no feed atual</small>
        </div>
      </div>

      {scan.blockedReason && (
        <div className="notice-box error" role="alert">
          <ShieldCheck size={16} />
          <span>{scan.blockedReason}</span>
        </div>
      )}

      {board?.feedStatus === "partial" && (
        <div className="notice-box">
          <Activity size={16} />
          <span>
            Feed parcial: algumas competições não responderam nesta consulta.
          </span>
        </div>
      )}

      <div>
        <div className="subpanel-head">
          <div>
            <h3>Seleções que passaram os filtros</h3>
            <p>Jogos em direto, odds ausentes ou preços sem vantagem matemática ficam excluídos.</p>
          </div>
        </div>

        {!scan.candidates.length ? (
          <div className="empty-box">
            {scan.blockedReason ??
              (scan.preMatchCount === 0
                ? "Não existem jogos pré-live futuros elegíveis neste feed."
                : scan.missingOddsCount === scan.preMatchCount
                  ? "A fonte não forneceu odds verificáveis para estes jogos."
                  : "Nenhum jogo passou simultaneamente os filtros de probabilidade, odd > 1,40 e valor esperado.")}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Jogo</th>
                  <th>Mercado</th>
                  <th>Prob.</th>
                  <th>Odd</th>
                  <th>Edge</th>
                  <th>Valor esp.</th>
                  <th>Base do modelo</th>
                </tr>
              </thead>
              <tbody>
                {scan.candidates.map((item) => (
                  <tr key={item.matchId}>
                    <td>
                      <strong>{item.match}</strong>
                      <small>
                        {item.league} ·{" "}
                        {new Date(item.kickoff).toLocaleString("pt-PT", {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </small>
                    </td>
                    <td>
                      {marketName(item.market)}
                      <small>{item.selection}</small>
                    </td>
                    <td className="mono-num">{percent(item.probability)}</td>
                    <td className="mono-num">{item.odds.toFixed(2)}</td>
                    <td className="mono-num text-positive">
                      <strong>+{percent(item.edge)}</strong>
                    </td>
                    <td className="mono-num">{percent(item.expectedValue)}</td>
                    <td>
                      {item.modelBasis === "historical-strength"
                        ? "Histórico ajustado"
                        : "Forma recente"}
                      <small>{item.historicalMatches} jogos</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div>
        <div className="subpanel-head">
          <div>
            <h3>Desempenho histórico por mercado (amostra mínima: 30)</h3>
            <p>Calculado apenas com previsões e odds registadas antes do jogo e resultados confirmados.</p>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Mercado</th>
                <th>Amostra</th>
                <th>Acerto</th>
                <th>Limite inf. 95%</th>
                <th>Odd média</th>
                <th>ROI Flat</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {history.map((row) => (
                <tr key={row.market}>
                  <td>
                    <strong>{marketName(row.market)}</strong>
                  </td>
                  <td className="mono-num">{row.observations}</td>
                  <td className="mono-num">{percent(row.hitRate)}</td>
                  <td className="mono-num">{percent(row.wilsonLower)}</td>
                  <td className="mono-num">
                    {row.averageOdds === null ? "—" : row.averageOdds.toFixed(2)}
                  </td>
                  <td className="mono-num">{percent(row.roi)}</td>
                  <td>
                    {row.eligible
                      ? row.roi !== null && row.roi > 0
                        ? "ROI histórico positivo"
                        : "ROI histórico não positivo"
                      : "A acumular amostra"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {leagueHistory.length > 0 && (
        <div>
          <div className="subpanel-head">
            <div>
              <h3>ROI histórico por competição</h3>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Liga</th>
                  <th>Mercado</th>
                  <th>Amostra</th>
                  <th>Acerto</th>
                  <th>Limite inf. 95%</th>
                  <th>Odd média</th>
                  <th>ROI Flat</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {leagueHistory.map((row) => (
                  <tr key={`${row.league}:${row.market}`}>
                    <td>
                      <strong>{row.league}</strong>
                    </td>
                    <td>{marketName(row.market)}</td>
                    <td className="mono-num">{row.observations}</td>
                    <td className="mono-num">{percent(row.hitRate)}</td>
                    <td className="mono-num">{percent(row.wilsonLower)}</td>
                    <td className="mono-num">
                      {row.averageOdds === null ? "—" : row.averageOdds.toFixed(2)}
                    </td>
                    <td className="mono-num">{percent(row.roi)}</td>
                    <td>
                      {row.eligible
                        ? row.roi !== null && row.roi > 0
                          ? "ROI histórico positivo"
                          : "ROI histórico não positivo"
                        : "A acumular amostra"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="notice-box">
        <ShieldCheck size={16} />
        <span>
          O limite inferior de 95% usa o intervalo de Wilson como estimativa conservadora da taxa de acerto; não é garantia de rentabilidade.
        </span>
      </div>
    </section>
  );
}
