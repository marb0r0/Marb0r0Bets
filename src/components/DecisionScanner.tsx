import { useEffect, useMemo, useState } from "react";
import { Activity, Download, ShieldCheck, Target, TrendingUp, Award, AlertTriangle, BookPlus } from "lucide-react";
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
import { addTipEntry } from "../lib/tip-journal";
import type { LineAlert } from "../lib/line-alerts";

type Props = {
  matches: MatchView[];
  records: HistoricalMarketRecord[];
  board: Board | null;
  consensusMap?: Record<string, number>;
  lineAlerts?: LineAlert[];
};

const percent = (value: number | null) =>
  value === null ? "—" : (value * 100).toFixed(1) + "%";
const marketName = (market: "1" | "X" | "2") =>
  market === "1" ? "Vitória casa" : market === "X" ? "Empate" : "Vitória fora";

function GradeBadge({ grade }: { grade: ConfidenceGrade }) {
  return <span className={`grade-badge grade-${grade.replace("+", "plus").toLowerCase()}`}>{grade}</span>;
}

export default function DecisionScanner({
  matches,
  records,
  board,
  consensusMap,
  lineAlerts = [],
}: Props) {
  const [tipsterMode, setTipsterMode] = useState(true);
  const [journalMsg, setJournalMsg] = useState("");

  const leagueRoiMap = useMemo(() => buildLeagueRoiMap(records, 0.55, 1.5, 20), [records]);

  const scan = useMemo(
    () =>
      buildDecisionScan(matches, {
        feedStatus: board?.feedStatus,
        generatedAt: board?.generatedAt,
        tipsterMode,
        leagueRoiMap,
        consensusMap,
      }),
    [matches, board?.feedStatus, board?.generatedAt, tipsterMode, leagueRoiMap, consensusMap]
  );

  useEffect(() => {
    if (typeof window === "undefined" || !scan.candidates.length) return;
    let added = 0;
    for (const item of scan.candidates) {
      if (item.grade === "C") continue;
      const before = window.localStorage.getItem("marb0ro-bets:tip-journal:v1");
      addTipEntry(window.localStorage, {
        id: `tip:${item.matchId}:${item.market}`,
        matchId: item.matchId,
        match: item.match,
        league: item.league,
        market: item.market,
        selection: item.selection,
        grade: item.grade,
        probability: item.probability,
        odds: item.odds,
        edge: item.edge,
        expectedValue: item.expectedValue,
        stakePct: item.recommendedStakePct,
        reasons: item.reasons,
        cautions: item.cautions,
        capturedAt: new Date().toISOString(),
        kickoff: item.kickoff,
      });
      const after = window.localStorage.getItem("marb0ro-bets:tip-journal:v1");
      if (before !== after) added++;
    }
    if (added > 0) {
      setJournalMsg(`${added} tip(s) adicionada(s) ao diário.`);
      window.setTimeout(() => setJournalMsg(""), 4000);
    }
  }, [scan.candidates]);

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
    ? scan.candidates.reduce((sum, item) => sum + item.expectedValue, 0) / scan.candidates.length
    : null;
  const actionable = scan.candidates.filter((c) => c.grade === "A+" || c.grade === "A");

  const csvRows = [
    ["Grau", "Jogo", "Liga", "Mercado", "Seleção", "Prob", "Odd", "Edge", "EV", "Stake %", "Motivos"],
    ...scan.candidates.map((item) => [
      item.grade,
      item.match,
      item.league,
      item.market,
      item.selection,
      item.probability.toFixed(4),
      item.odds.toFixed(2),
      item.edge.toFixed(4),
      item.expectedValue.toFixed(4),
      (item.recommendedStakePct * 100).toFixed(2) + "%",
      item.reasons.join(" | "),
    ]),
  ];
  const downloadUrl = "data:text/csv;charset=utf-8," + encodeURIComponent(toSafeCsv(csvRows));

  return (
    <section className="panel stack-lg">
      <div className="panel-head">
        <div>
          <span className="eyebrow">
            {tipsterMode ? "Modo Tipster · Qualidade de agentes · A+/A/B" : "Modo Standard"}
          </span>
          <h2>Scanner inteligente de valor</h2>
          <p>
            {tipsterMode
              ? "Shrinkage de probabilidade, edge residual e consenso ponderado. Tips A+/A/B vão para o diário."
              : "Filtros clássicos de probabilidade, odd e valor esperado."}
          </p>
        </div>
        <div className="panel-actions">
          <button type="button" className={tipsterMode ? "primary-btn" : "secondary-btn"} onClick={() => setTipsterMode(true)}>
            Modo Tipster
          </button>
          <button type="button" className={!tipsterMode ? "primary-btn" : "secondary-btn"} onClick={() => setTipsterMode(false)}>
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
          <div className="kpi-head"><span>Limiar</span><Target size={17} /></div>
          <strong>{scan.threshold === null ? "—" : `${scan.threshold}%`}</strong>
          <small>Probabilidade mínima</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head"><span>Oportunidades</span><Activity size={17} /></div>
          <strong>{scan.candidates.length}</strong>
          <small>{actionable.length} acionáveis (A+/A)</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head"><span>EV médio</span><TrendingUp size={17} /></div>
          <strong>{averageExpectedValue === null ? "—" : percent(averageExpectedValue)}</strong>
          <small>Após calibração</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head"><span>Graus</span><Award size={17} /></div>
          <strong className="grade-dist">
            <span className="grade-badge grade-aplus">A+ {scan.gradeCounts["A+"]}</span>{" "}
            <span className="grade-badge grade-a">A {scan.gradeCounts.A}</span>{" "}
            <span className="grade-badge grade-b">B {scan.gradeCounts.B}</span>
          </strong>
          <small>Confiança tipster</small>
        </div>
      </div>

      {journalMsg && (
        <div className="notice-box success" role="status">
          <BookPlus size={16} />
          <span>{journalMsg}</span>
        </div>
      )}

      {scan.blockedReason && (
        <div className="notice-box error" role="alert">
          <ShieldCheck size={16} />
          <span>{scan.blockedReason}</span>
        </div>
      )}

      {lineAlerts.length > 0 && (
        <div className="stack-md">
          {lineAlerts.slice(0, 6).map((a, i) => (
            <div
              key={`${a.matchId}-${i}`}
              className={`notice-box ${a.kind === "against" ? "error" : a.kind === "support" ? "success" : ""}`}
            >
              <AlertTriangle size={16} />
              <span>
                <strong>{a.match}</strong> · {a.message}
              </span>
            </div>
          ))}
        </div>
      )}

      {tipsterMode && (
        <div className="notice-box tipster-notice">
          <Award size={16} />
          <span>
            <strong>Qualidade ativa:</strong> shrinkage por amostra, gate de edge residual ≥ 4%, consenso de agentes quando disponível.
            {consensusMap && Object.keys(consensusMap).length > 0
              ? ` ${Object.keys(consensusMap).length} jogos com consenso.`
              : " Sem mapa de consenso nesta sessão — graus usam modelo/liga."}
          </span>
        </div>
      )}

      <div>
        <div className="subpanel-head">
          <div>
            <h3>Seleções filtradas</h3>
            <p>Uma por jogo · ordenadas por grau e EV.</p>
          </div>
        </div>
        {!scan.candidates.length ? (
          <div className="empty-box">
            {scan.blockedReason ??
              (tipsterMode
                ? "Nenhuma oportunidade passou o portão de qualidade. Normal — prioriza ROI."
                : "Sem jogos a passar os filtros standard.")}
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
                  <th>EV</th>
                  <th>Stake</th>
                  <th>Motivos</th>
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
                      {item.recommendedStakePct > 0 ? (item.recommendedStakePct * 100).toFixed(2) + "%" : "—"}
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
            <h3>Desempenho histórico por mercado</h3>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Mercado</th>
                <th>Amostra</th>
                <th>Acerto</th>
                <th>Wilson 95%</th>
                <th>ROI Flat</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {history.map((row) => (
                <tr key={row.market}>
                  <td><strong>{marketName(row.market)}</strong></td>
                  <td className="mono-num">{row.observations}</td>
                  <td className="mono-num">{percent(row.hitRate)}</td>
                  <td className="mono-num">{percent(row.wilsonLower)}</td>
                  <td className="mono-num">{percent(row.roi)}</td>
                  <td>
                    {row.eligible
                      ? row.roi !== null && row.roi > 0
                        ? "ROI positivo"
                        : "ROI não positivo"
                      : "A acumular"}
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
              <h3>ROI por competição</h3>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Liga</th>
                  <th>Mercado</th>
                  <th>Amostra</th>
                  <th>ROI</th>
                </tr>
              </thead>
              <tbody>
                {leagueHistory.slice(0, 24).map((row) => (
                  <tr key={`${row.league}:${row.market}`}>
                    <td><strong>{row.league}</strong></td>
                    <td>{marketName(row.market)}</td>
                    <td className="mono-num">{row.observations}</td>
                    <td className="mono-num">{percent(row.roi)}</td>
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
          Prognósticos passam por shrinkage e portão de qualidade antes de aparecer como tip.
          Menos volume, mais exigência — objetivo ROI, não número de tips.
        </span>
      </div>
    </section>
  );
}
