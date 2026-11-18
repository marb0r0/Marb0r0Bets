import { useMemo, useState } from "react";
import { Activity, Download, ShieldCheck, Target, TrendingUp, Award, AlertTriangle } from "lucide-react";
import type { Board, MatchView } from "../lib/football";
import { toSafeCsv } from "../lib/csv";
import {
  buildDecisionScan,
  buildLeagueRoiMap,
  calculateHistoricalLeagueMarketPerformance,
  calculateHistoricalMarketPerformance,
  type HistoricalMarketRecord,
} from "../lib/decision-engine";
import { gradeLabel, type ConfidenceGrade } from "../lib/tipster-engine";

type Props = { matches: MatchView[]; records: HistoricalMarketRecord[]; board: Board | null };
const percent = (value: number | null) =>
  value === null ? "—" : (value * 100).toFixed(1) + "%";
const marketName = (market: "1" | "X" | "2") =>
  market === "1" ? "Vitória casa" : market === "X" ? "Empate" : "Vitória fora";

function GradeBadge({ grade }: { grade: ConfidenceGrade }) {
  return <span className={`grade-badge grade-${grade.replace("+", "plus").toLowerCase()}`}>{grade}</span>;
}

export default function DecisionScanner({ matches, records, board }: Props) {
  const [tipsterMode, setTipsterMode] = useState(true);

  const leagueRoiMap = useMemo(() => buildLeagueRoiMap(records, 0.55, 1.5, 20), [records]);

  const scan = useMemo(
    () =>
      buildDecisionScan(matches, {
        feedStatus: board?.feedStatus,
        generatedAt: board?.generatedAt,
        tipsterMode,
        leagueRoiMap,
      }),
    [matches, board?.feedStatus, board?.generatedAt, tipsterMode, leagueRoiMap]
  );

  const history = useMemo(
    () => calculateHistoricalMarketPerformance(records, (scan.threshold ?? 58) / 100, 1.55),
    [records, scan.threshold]
  );
  const leagueHistory = useMemo(
    () =>
      calculateHistoricalLeagueMarketPerformance(records, (scan.threshold ?? 58) / 100, 1.55),
    [records, scan.threshold]
  );

  const averageExpectedValue = scan.candidates.length
    ? scan.candidates.reduce((sum, item) => sum + item.expectedValue, 0) /
      scan.candidates.length
    : null;

  const actionable = scan.candidates.filter((c) => c.grade === "A+" || c.grade === "A");

  const csvRows = [
    [
      "Grau",
      "Ação",
      "Jogo",
      "Liga",
      "Mercado",
      "Seleção",
      "Probabilidade",
      "Odd",
      "Probabilidade justa mercado",
      "Edge",
      "Valor esperado",
      "Stake % recomendado",
      "Limiar aplicado",
      "Base do modelo",
      "Jogos históricos",
      "Motivos",
      "Alertas",
    ],
    ...scan.candidates.map((item) => [
      item.grade,
      item.action,
      item.match,
      item.league,
      item.market,
      item.selection,
      item.probability.toFixed(4),
      item.odds.toFixed(2),
      item.fairMarketProbability.toFixed(4),
      item.edge.toFixed(4),
      item.expectedValue.toFixed(4),
      (item.recommendedStakePct * 100).toFixed(2) + "%",
      String(item.threshold),
      item.modelBasis,
      String(item.historicalMatches),
      item.reasons.join(" | "),
      item.cautions.join(" | "),
    ]),
  ];
  const csv = toSafeCsv(csvRows);
  const downloadUrl = "data:text/csv;charset=utf-8," + encodeURIComponent(csv);

  return (
    <section className="panel stack-lg">
      <div className="panel-head">
        <div>
          <span className="eyebrow">
            {tipsterMode
              ? "Modo Tipster · Filtros rigorosos · Apenas A+ / A / B"
              : "Modo Standard · Limiar dinâmico"}
          </span>
          <h2>Scanner inteligente de valor</h2>
          <p>
            {tipsterMode
              ? "Só mostra oportunidades com edge ≥ 6%, EV ≥ 5%, odd entre 1,55–2,40 e critérios de consenso/histórico. Menos apostas, mais qualidade."
              : "Procura jogos pré-live com odds verificadas, edge e valor esperado mínimos, escolhendo apenas uma seleção por jogo."}
          </p>
        </div>
        <div className="panel-actions">
          <button
            type="button"
            className={tipsterMode ? "primary-btn" : "secondary-btn"}
            onClick={() => setTipsterMode(true)}
          >
            Modo Tipster
          </button>
          <button
            type="button"
            className={!tipsterMode ? "primary-btn" : "secondary-btn"}
            onClick={() => setTipsterMode(false)}
          >
            Modo Standard
          </button>
          {scan.candidates.length > 0 && (
            <a className="secondary-btn" href={downloadUrl} download="marb0ro-decisao.csv">
              <Download size={14} /> Exportar CSV
            </a>
          )}
        </div>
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
            <span>Oportunidades</span>
            <Activity size={17} />
          </div>
          <strong>{scan.candidates.length}</strong>
          <small>
            {actionable.length} acionáveis (A+/A)
          </small>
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
            <span>Distribuição de graus</span>
            <Award size={17} />
          </div>
          <strong className="grade-dist">
            <span className="grade-badge grade-aplus">A+ {scan.gradeCounts["A+"]}</span>{" "}
            <span className="grade-badge grade-a">A {scan.gradeCounts.A}</span>{" "}
            <span className="grade-badge grade-b">B {scan.gradeCounts.B}</span>
          </strong>
          <small>Confiança tipster</small>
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

      {tipsterMode && (
        <div className="notice-box tipster-notice">
          <Award size={16} />
          <span>
            <strong>Modo Tipster ativo:</strong> edge ≥ 6%, EV ≥ 5%, odd 1,55–2,40, prioridade a ligas com ROI histórico positivo.
            Apenas graus A+ e A são recomendados para stake normal. Grau B = stake reduzido ou observação.
          </span>
        </div>
      )}

      <div>
        <div className="subpanel-head">
          <div>
            <h3>Seleções que passaram os filtros</h3>
            <p>
              {tipsterMode
                ? "Ordenadas por grau de confiança e valor esperado. Uma seleção por encontro."
                : "Jogos em direto, odds ausentes ou preços sem vantagem matemática ficam excluídos."}
            </p>
          </div>
        </div>

        {!scan.candidates.length ? (
          <div className="empty-box">
            {scan.blockedReason ??
              (scan.preMatchCount === 0
                ? "Não existem jogos pré-live futuros elegíveis neste feed."
                : scan.missingOddsCount === scan.preMatchCount
                  ? "A fonte não forneceu odds verificáveis para estes jogos."
                  : tipsterMode
                    ? "Nenhum jogo passou os filtros rigorosos do modo tipster. Isto é normal — qualidade acima de quantidade."
                    : "Nenhum jogo passou simultaneamente os filtros de probabilidade, odd e valor esperado.")}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Grau</th>
                  <th>Jogo</th>
                  <th>Mercado</th>
                  <th>Prob.</th>
                  <th>Odd</th>
                  <th>Edge</th>
                  <th>Valor esp.</th>
                  <th>Stake</th>
                  <th>Motivos / Alertas</th>
                </tr>
              </thead>
              <tbody>
                {scan.candidates.map((item) => (
                  <tr key={item.matchId} className={`row-grade-${item.grade.replace("+", "plus").toLowerCase()}`}>
                    <td>
                      <GradeBadge grade={item.grade} />
                      <small>{gradeLabel(item.grade).split("·")[1]?.trim() ?? item.action}</small>
                    </td>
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
                    <td className="mono-num">
                      {item.recommendedStakePct > 0
                        ? (item.recommendedStakePct * 100).toFixed(2) + "%"
                        : "—"}
                    </td>
                    <td className="reasons-cell">
                      {item.reasons.slice(0, 2).map((r) => (
                        <small key={r} className="reason-tag">{r}</small>
                      ))}
                      {item.cautions.slice(0, 1).map((c) => (
                        <small key={c} className="caution-tag">
                          <AlertTriangle size={11} /> {c}
                        </small>
                      ))}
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
              <p>Usado como filtro no modo tipster — ligas com ROI negativo são penalizadas.</p>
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
          No modo tipster o objetivo é maximizar ROI a longo prazo, não o número de tips.
        </span>
      </div>
    </section>
  );
}
