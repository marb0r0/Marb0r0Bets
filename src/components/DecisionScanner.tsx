import { useMemo } from "react";
import { Activity, Download, ShieldCheck, Target, TrendingUp } from "lucide-react";
import type { Board, MatchView } from "../lib/football";
import { toSafeCsv } from "../lib/csv";
import { buildDecisionScan, calculateHistoricalMarketPerformance, calculateHistoricalLeagueMarketPerformance, type HistoricalMarketRecord } from "../lib/decision-engine";

type Props = { matches: MatchView[]; records: HistoricalMarketRecord[]; board: Board | null };
const percent = (value: number | null) => value === null ? "—" : (value * 100).toFixed(1) + "%";
const marketName = (market: "1" | "X" | "2") => market === "1" ? "Vitória casa" : market === "X" ? "Empate" : "Vitória fora";

export default function DecisionScanner({ matches, records, board }: Props) {
  const scan = useMemo(() => buildDecisionScan(matches, { feedStatus: board?.feedStatus, generatedAt: board?.generatedAt }), [matches, board?.feedStatus, board?.generatedAt]);
  const history = useMemo(() => calculateHistoricalMarketPerformance(records, (scan.threshold ?? 75) / 100), [records, scan.threshold]);
  const leagueHistory = useMemo(() => calculateHistoricalLeagueMarketPerformance(records, (scan.threshold ?? 75) / 100), [records, scan.threshold]);
  const averageExpectedValue = scan.candidates.length
    ? scan.candidates.reduce((sum, item) => sum + item.expectedValue, 0) / scan.candidates.length
    : null;
  const csvRows = [
    ["Jogo", "Liga", "Mercado", "Seleção", "Probabilidade", "Odd", "Probabilidade justa mercado", "Edge", "Valor esperado", "Limiar aplicado", "Base do modelo", "Jogos históricos"],
    ...scan.candidates.map(item => [
      item.match, item.league, item.market, item.selection, item.probability.toFixed(4), item.odds.toFixed(2),
      item.fairMarketProbability.toFixed(4), item.edge.toFixed(4), item.expectedValue.toFixed(4),
      String(item.threshold), item.modelBasis, String(item.historicalMatches)
    ])
  ];
  const csv = toSafeCsv(csvRows);
  const downloadUrl = "data:text/csv;charset=utf-8," + encodeURIComponent(csv);

  return <section className="panel">
    <div className="panel-head">
      <div>
        <div className="eyebrow">SELEÇÃO MATEMÁTICA · 1X2</div>
        <h2>Scanner inteligente de decisão</h2>
        <p>Procura primeiro probabilidades de 75%, depois 74%, 73% e assim sucessivamente. Só apresenta jogos pré-live com odds verificadas superiores a 1.40, edge mínimo de 3% e valor esperado mínimo de 2%.</p>
      </div>
      <span className="tag"><Target size={14}/> LIMIAR DINÂMICO</span>
    </div>

    <div className="metric-grid">
      <div className="metric-card"><div className="metric-top"><div className="metric-icon green"><Target size={17}/></div></div><div className="metric-value">{scan.threshold === null ? "—" : scan.threshold + "%"}</div><div className="metric-label">Probabilidade mínima encontrada</div></div>
      <div className="metric-card"><div className="metric-top"><div className="metric-icon blue"><Activity size={17}/></div></div><div className="metric-value">{scan.candidates.length}</div><div className="metric-label">Oportunidades elegíveis</div></div>
      <div className="metric-card"><div className="metric-top"><div className="metric-icon purple"><TrendingUp size={17}/></div></div><div className="metric-value">{averageExpectedValue === null ? "—" : percent(averageExpectedValue)}</div><div className="metric-label">Valor esperado médio</div></div>
      <div className="metric-card"><div className="metric-top"><div className="metric-icon blue"><ShieldCheck size={17}/></div></div><div className="metric-value">{scan.preMatchCount}</div><div className="metric-label">Jogos pré-live analisados</div></div>
    </div>

    <div className="notice"><ShieldCheck size={16}/> O scanner não recomenda apostas em direto. Odds ausentes, preços anómalos, probabilidades sem mercado correspondente ou sinais sem vantagem matemática são excluídos.</div>
    {scan.blockedReason && <div className="notice" role="alert"><ShieldCheck size={16}/> {scan.blockedReason}</div>}
    {board?.feedStatus === "partial" && <div className="notice"><Activity size={16}/> Feed parcial: algumas competições não responderam. As oportunidades apresentadas podem não cobrir todas as ligas.</div>}
    {board?.fromCache && <div className="notice"><Activity size={16}/> Dados servidos a partir de cache; hora da última atualização: {new Date(board.generatedAt).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}.</div>}

    <div className="panel-head">
      <div><div className="eyebrow">OPORTUNIDADES ATUAIS</div><h2>Seleções que passaram os filtros</h2><p>Uma seleção por jogo para evitar duplicar exposição ao mesmo encontro. O valor esperado é uma estimativa do modelo, não lucro garantido.</p></div>
      {scan.candidates.length > 0 && <a className="subtle-btn" href={downloadUrl} download="marb0ro-decisao.csv"><Download size={14}/> Exportar CSV</a>}
    </div>
    <div className="table-wrap">
      <table>
        <thead><tr><th>JOGO</th><th>MERCADO</th><th>PROB.</th><th>ODD</th><th>EDGE</th><th>VALOR ESP.</th><th>BASE</th></tr></thead>
        <tbody>
          {scan.candidates.map(item => <tr key={item.matchId}>
            <td><b>{item.match}</b><small>{item.league} · {new Date(item.kickoff).toLocaleString("pt-PT", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</small></td>
            <td>{marketName(item.market)}<small>{item.selection}</small></td>
            <td>{percent(item.probability)}</td><td>{item.odds.toFixed(2)}</td>
            <td><span className="edge">{percent(item.edge)}</span></td><td>{percent(item.expectedValue)}</td>
            <td>{item.modelBasis === "historical-strength" ? "Histórico ajustado" : "Forma recente"}<small>{item.historicalMatches} jogos de liga</small></td>
          </tr>)}
        </tbody>
      </table>
      {!scan.candidates.length && <div className="empty">{scan.blockedReason ?? (scan.preMatchCount === 0 ? "Não existem jogos pré-live futuros elegíveis neste feed." : scan.missingOddsCount === scan.preMatchCount ? "A fonte não forneceu odds verificáveis para estes jogos. Não serão inventadas cotações." : "Nenhum jogo passou simultaneamente os filtros de probabilidade, preço e valor esperado. Não forçamos uma seleção.")}</div>}
    </div>

    <div className="panel-head">
      <div><div className="eyebrow">VALIDAÇÃO HISTÓRICA · ODDS CAPTURADAS</div><h2>Desempenho real por mercado</h2><p>Calculado apenas com previsões registadas antes do jogo, odds guardadas nesse momento e resultados finais confirmados. Amostra mínima: 30 seleções.</p></div>
    </div>
    <div className="table-wrap">
      <table>
        <thead><tr><th>MERCADO</th><th>AMOSTRA</th><th>ACERTO</th><th>LIMITE INF. 95%</th><th>ODD MÉDIA</th><th>ROI FLAT</th><th>ESTADO</th></tr></thead>
        <tbody>{history.map(row => <tr key={row.market}>
          <td>{marketName(row.market)}</td><td>{row.observations}</td><td>{percent(row.hitRate)}</td><td>{percent(row.wilsonLower)}</td>
          <td>{row.averageOdds === null ? "—" : row.averageOdds.toFixed(2)}</td>
          <td>{percent(row.roi)}</td>
          <td>{row.eligible ? row.roi !== null && row.roi > 0 ? "ROI histórico positivo" : "ROI histórico não positivo" : "A acumular amostra"}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <div className="panel-head">
      <div><div className="eyebrow">VALIDAÇÃO POR COMPETIÇÃO · MERCADO</div><h2>ROI histórico por liga</h2><p>Cada combinação liga/mercado é avaliada separadamente. Só entram odds capturadas antes do jogo e resultados confirmados; amostra mínima: 30.</p></div>
    </div>
    <div className="table-wrap">
      <table>
        <thead><tr><th>LIGA</th><th>MERCADO</th><th>AMOSTRA</th><th>ACERTO</th><th>LIMITE INF. 95%</th><th>ODD MÉDIA</th><th>ROI FLAT</th><th>ESTADO</th></tr></thead>
        <tbody>{leagueHistory.map(row => <tr key={row.league + ":" + row.market}>
          <td><b>{row.league}</b></td><td>{marketName(row.market)}</td><td>{row.observations}</td>
          <td>{percent(row.hitRate)}</td><td>{percent(row.wilsonLower)}</td><td>{row.averageOdds === null ? "—" : row.averageOdds.toFixed(2)}</td>
          <td>{percent(row.roi)}</td><td>{row.eligible ? row.roi !== null && row.roi > 0 ? "ROI histórico positivo" : "ROI histórico não positivo" : "A acumular amostra"}</td>
        </tr>)}</tbody>
      </table>
      {!leagueHistory.length && <div className="empty">Ainda não existem resultados liquidados com odds capturadas e liga identificada.</div>}
    </div>
    <div className="notice"><ShieldCheck size={16}/> O limite inferior de 95% usa o intervalo de Wilson para mostrar uma estimativa conservadora da taxa de acerto. Não é um intervalo de confiança do ROI nem garante rentabilidade. As previsões antigas sem odds capturadas não entram no ROI; os resultados por liga não alteram automaticamente as probabilidades do modelo.</div>
  </section>;
}
