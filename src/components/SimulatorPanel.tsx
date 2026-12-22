import { quarterKelly as quarterKellyStake } from "../lib/kelly";
import { useMemo, useState } from "react";
import { Calculator, FlaskConical, ShieldCheck, Zap } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { buildSimulatorAiContext } from "../lib/ai-copilot";
import { shinFairProbabilities } from "../lib/evolution-agents";
import { scoreMatrix, simulateMatch, summarize, type MatchView, type SimulationStats } from "../lib/football";
import AICopilotCard from "./AICopilotCard";
import { pct } from "../types";

/** Erro típico de uma probabilidade escrita à mão no simulador. */
const SIMULATED_ERROR = 0.04;

function parseOddInput(raw: string): number | null {
  const n = Number(raw.replace(",", "."));
  return Number.isFinite(n) && n >= 1.01 && n <= 200 ? n : null;
}

const SIM_CHART_MARGIN = { top: 10, right: 8, left: -18, bottom: 0 };
const SIM_TOOLTIP_STYLE = {
  background: "var(--surface-raised)",
  border: "1px solid var(--line-strong)",
  borderRadius: 8,
  color: "var(--text)",
  fontSize: 12,
};
const SIM_BAR_RADIUS: [number, number, number, number] = [5, 5, 0, 0];
const formatSimTooltip = (val: unknown): [string, string] => [`${val}%`, "Probabilidade"];

export default function SimulatorPanel({ matches }: { matches: MatchView[] }) {
  const [selectedMatchId, setSelectedMatchId] = useState("");
  const [runs, setRuns] = useState(10000);
  const [homeXg, setHomeXg] = useState(1.65);
  const [awayXg, setAwayXg] = useState(1.05);
  const [simResult, setSimResult] = useState<SimulationStats | null>(null);

  const [oddCasa, setOddCasa] = useState("2.05");
  const [oddEmpate, setOddEmpate] = useState("3.45");
  const [oddFora, setOddFora] = useState("3.80");
  const [oddOver25, setOddOver25] = useState("1.92");

  const preMatches = useMemo(
    () => matches.filter((m) => m.phase === "pre").slice(0, 40),
    [matches]
  );

  const matchedFixture = useMemo(
    () => matches.find((m) => m.id === selectedMatchId) ?? null,
    [matches, selectedMatchId]
  );

  const analytical = useMemo(() => {
    const matrix = scoreMatrix(homeXg, awayXg, -0.1, 8);
    const summary = summarize(matrix);
    const topExactScores: Array<{ score: string; prob: number }> = [];
    for (let h = 0; h <= 5; h++) {
      for (let a = 0; a <= 5; a++) {
        topExactScores.push({ score: `${h}-${a}`, prob: matrix[h][a] });
      }
    }
    topExactScores.sort((x, y) => y.prob - x.prob);
    const maxCellProb = Math.max(0.01, ...topExactScores.map((s) => s.prob));
    return { matrix, summary, topExactScores: topExactScores.slice(0, 6), maxCellProb };
  }, [homeXg, awayXg]);

  const evAnalysis = useMemo(() => {
    const hOdd = parseOddInput(oddCasa);
    const dOdd = parseOddInput(oddEmpate);
    const aOdd = parseOddInput(oddFora);
    const o25Odd = parseOddInput(oddOver25);
    const shin = hOdd && dOdd && aOdd ? shinFairProbabilities([hOdd, dOdd, aOdd]) : null;
    const overround = hOdd && dOdd && aOdd ? 1 / hOdd + 1 / dOdd + 1 / aOdd : null;

    const rows = [
      {
        label: "Vitória Casa (1)",
        modelProb: analytical.summary.home,
        shinProb: shin ? shin.home : null,
        bookOdd: hOdd,
      },
      {
        label: "Empate (X)",
        modelProb: analytical.summary.draw,
        shinProb: shin ? shin.draw : null,
        bookOdd: dOdd,
      },
      {
        label: "Vitória Fora (2)",
        modelProb: analytical.summary.away,
        shinProb: shin ? shin.away : null,
        bookOdd: aOdd,
      },
      {
        label: "Mais de 2,5 golos",
        modelProb: analytical.summary.over25,
        shinProb: null,
        bookOdd: o25Odd,
      },
    ].map((row) => {
      const fairOddModel = row.modelProb > 0 ? 1 / row.modelProb : null;
      const fairOddShin = row.shinProb && row.shinProb > 0 ? 1 / row.shinProb : null;
      const impliedBookProb = row.bookOdd ? 1 / row.bookOdd : null;
      const edgePp = impliedBookProb !== null ? row.modelProb - impliedBookProb : null;
      const ev = row.bookOdd ? row.modelProb * row.bookOdd - 1 : null;
      const quarterKelly =
        row.bookOdd ? quarterKellyStake(row.modelProb, row.bookOdd, { error: SIMULATED_ERROR, cap: 0.025 }) : 0;
      return {
        ...row,
        fairOddModel,
        fairOddShin,
        edgePp,
        ev,
        quarterKelly,
      };
    });

    return { shin, overround, rows };
  }, [analytical.summary, oddCasa, oddEmpate, oddFora, oddOver25]);

  const applyMatchPreset = (matchId: string) => {
    setSelectedMatchId(matchId);
    const found = matches.find((m) => m.id === matchId);
    if (found) {
      setHomeXg(Number(found.homeXg.toFixed(2)));
      setAwayXg(Number(found.awayXg.toFixed(2)));
      if (found.odds) {
        setOddCasa(found.odds.home.toFixed(2));
        setOddEmpate(found.odds.draw.toFixed(2));
        setOddFora(found.odds.away.toFixed(2));
      }
      setSimResult(simulateMatch(found.homeXg, found.awayXg, runs));
    }
  };

  const chartData = useMemo(
    () =>
      simResult
        ? simResult.mostFrequentScores.slice(0, 8).map((item) => ({
            score: item.score,
            pct: Number((item.pct * 100).toFixed(1)),
          }))
        : analytical.topExactScores.map((item) => ({
            score: item.score,
            pct: Number((item.prob * 100).toFixed(1)),
          })),
    [simResult, analytical.topExactScores]
  );

  return (
    <section className="panel stack-lg">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Monte Carlo + Matriz Analítica Dixon–Coles</span>
          <h2>Simulador de cenários &amp; Odds Justas</h2>
          <p>
            Calcula a matriz analítica Dixon–Coles em tempo real, compara com Monte Carlo e audita +EV / Shin / ¼-Kelly contra odds da casa.
          </p>
        </div>
        <span className="status-text">Cálculo local exato</span>
      </div>

      {preMatches.length > 0 && (
        <div className="preset-bar">
          <label htmlFor="sim-match-preset">Carregar estimativas de um jogo real</label>
          <select
            id="sim-match-preset"
            value={selectedMatchId}
            onChange={(e) => applyMatchPreset(e.target.value)}
          >
            <option value="">Configuração manual…</option>
            {preMatches.map((m) => (
              <option key={m.id} value={m.id}>
                {m.home} vs {m.away} ({m.league} · {m.homeXg.toFixed(2)} vs {m.awayXg.toFixed(2)})
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="sim-layout">
        <div className="sim-controls-box">
          <div className="range-field">
            <div className="range-head">
              <label htmlFor="sim-home-xg">Golos esperados · Casa</label>
              <strong className="mono-num">{homeXg.toFixed(2)}</strong>
            </div>
            <input
              id="sim-home-xg"
              type="range"
              min="0.2"
              max="3.5"
              step="0.05"
              value={homeXg}
              onChange={(e) => {
                setHomeXg(Number(e.target.value));
                setSelectedMatchId("");
                setSimResult(null);
              }}
            />
          </div>

          <div className="range-field">
            <div className="range-head">
              <label htmlFor="sim-away-xg">Golos esperados · Fora</label>
              <strong className="mono-num">{awayXg.toFixed(2)}</strong>
            </div>
            <input
              id="sim-away-xg"
              type="range"
              min="0.2"
              max="3.5"
              step="0.05"
              value={awayXg}
              onChange={(e) => {
                setAwayXg(Number(e.target.value));
                setSelectedMatchId("");
                setSimResult(null);
              }}
            />
          </div>

          <div className="select-field">
            <label htmlFor="sim-runs">Número de iterações Monte Carlo</label>
            <select
              id="sim-runs"
              value={runs}
              onChange={(e) => setRuns(Number(e.target.value))}
            >
              <option value={1000}>1.000 simulações</option>
              <option value={10000}>10.000 simulações</option>
              <option value={50000}>50.000 simulações</option>
              <option value={100000}>100.000 simulações</option>
            </select>
          </div>

          <button
            type="button"
            className="primary-btn full-width"
            onClick={() => setSimResult(simulateMatch(homeXg, awayXg, runs))}
          >
            <Zap size={16} /> Executar Monte Carlo
          </button>
        </div>

        <div className="sim-output-box">
          <div className="stack-md">
            <div className="sim-headline">
              <div>
                <span className="muted-label">
                  {simResult
                    ? `Monte Carlo (${simResult.simulations.toLocaleString("pt-PT")} jogos) vs Analítico Dixon–Coles`
                    : "Probabilidades Analíticas Dixon–Coles (ρ = −0,10)"}
                </span>
                <div className="sim-score-avg mono-num">
                  {(simResult ? simResult.avgHomeGoals : homeXg).toFixed(2)} <span>—</span>{" "}
                  {(simResult ? simResult.avgAwayGoals : awayXg).toFixed(2)}
                </div>
              </div>
            </div>

            <div className="sim-probs-grid">
              <div className="sim-prob-item">
                <span>Vitória casa</span>
                <b className="mono-num">{pct(simResult ? simResult.homeWinPct : analytical.summary.home)}</b>
                <small className="mono-num muted-inline">Justa @{(1 / Math.max(0.01, analytical.summary.home)).toFixed(2)}</small>
              </div>
              <div className="sim-prob-item">
                <span>Empate</span>
                <b className="mono-num">{pct(simResult ? simResult.drawPct : analytical.summary.draw)}</b>
                <small className="mono-num muted-inline">Justa @{(1 / Math.max(0.01, analytical.summary.draw)).toFixed(2)}</small>
              </div>
              <div className="sim-prob-item">
                <span>Vitória fora</span>
                <b className="mono-num">{pct(simResult ? simResult.awayWinPct : analytical.summary.away)}</b>
                <small className="mono-num muted-inline">Justa @{(1 / Math.max(0.01, analytical.summary.away)).toFixed(2)}</small>
              </div>
              <div className="sim-prob-item">
                <span>Mais de 2.5 golos</span>
                <b className="mono-num">{pct(simResult ? simResult.over25Pct : analytical.summary.over25)}</b>
                <small className="mono-num muted-inline">Justa @{(1 / Math.max(0.01, analytical.summary.over25)).toFixed(2)}</small>
              </div>
              <div className="sim-prob-item">
                <span>Ambas marcam</span>
                <b className="mono-num">{pct(simResult ? simResult.bttsPct : analytical.summary.btts)}</b>
                <small className="mono-num muted-inline">Justa @{(1 / Math.max(0.01, analytical.summary.btts)).toFixed(2)}</small>
              </div>
            </div>

            {chartData.length > 0 && (
              <div className="chart-box">
                <span className="muted-label">
                  {simResult ? "Marcadores exatos simulados (%)" : "Marcadores exatos analíticos mais prováveis (%)"}
                </span>
                <div className="chart-area-wrap-sm">
                  <ResponsiveContainer width="100%" height={200} minWidth={0} debounce={80}>
                    <BarChart data={chartData} margin={SIM_CHART_MARGIN}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                      <XAxis dataKey="score" height={30} stroke="var(--text-muted)" fontSize={12} />
                      <YAxis width={42} stroke="var(--text-muted)" fontSize={12} unit="%" />
                      <Tooltip
                        contentStyle={SIM_TOOLTIP_STYLE}
                        formatter={formatSimTooltip}
                      />
                      <Bar dataKey="pct" fill="var(--accent)" radius={SIM_BAR_RADIUS} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {!simResult && (
              <div className="muted-inline">
                <FlaskConical size={13} /> Executa o Monte Carlo à esquerda para validar a convergência da matriz exata.
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="two-col-grid">
        <div className="clean-card stack-md">
          <div className="clean-card-head">
            <div>
              <strong>Matriz exata Dixon–Coles (0–4 golos)</strong>
              <span className="muted-inline">Casa (linhas) × Fora (colunas) · Destaque para resultado mais provável</span>
            </div>
          </div>
          <div className="table-wrap">
            <table className="sim-matrix-table">
              <thead>
                <tr>
                  <th>C \ F</th>
                  {[0, 1, 2, 3, 4].map((a) => (
                    <th key={a} className="num-col mono-num">{a}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[0, 1, 2, 3, 4].map((h) => (
                  <tr key={h}>
                    <th className="mono-num">{h}</th>
                    {[0, 1, 2, 3, 4].map((a) => {
                      const p = analytical.matrix[h][a];
                      const isPeak = `${h}-${a}` === analytical.topExactScores[0]?.score;
                      return (
                        <td
                          key={a}
                          className={`num-col mono-num ${isPeak ? "sim-matrix-peak text-positive" : ""}`}
                        >
                          {(p * 100).toFixed(1)}%
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="clean-card stack-md">
          <div className="clean-card-head">
            <div>
              <strong>Calculadora +EV · De-vig Shin &amp; ¼-Kelly</strong>
              <span className="muted-inline">
                {evAnalysis.shin && evAnalysis.overround !== null
                  ? `Margem casa: ${((evAnalysis.overround - 1) * 100).toFixed(2)}% · Parâmetro Shin z=${evAnalysis.shin.z.toFixed(4)}`
                  : "Introduz as 3 odds 1X2 para calcular Fair Odds Shin"}
              </span>
            </div>
            <Calculator size={16} />
          </div>

          <div className="sim-odds-inputs">
            <label>
              Odd 1
              <input
                type="text"
                inputMode="decimal"
                className="mono-num"
                value={oddCasa}
                onChange={(e) => setOddCasa(e.target.value)}
              />
            </label>
            <label>
              Odd X
              <input
                type="text"
                inputMode="decimal"
                className="mono-num"
                value={oddEmpate}
                onChange={(e) => setOddEmpate(e.target.value)}
              />
            </label>
            <label>
              Odd 2
              <input
                type="text"
                inputMode="decimal"
                className="mono-num"
                value={oddFora}
                onChange={(e) => setOddFora(e.target.value)}
              />
            </label>
            <label>
              Over 2,5
              <input
                type="text"
                inputMode="decimal"
                className="mono-num"
                value={oddOver25}
                onChange={(e) => setOddOver25(e.target.value)}
              />
            </label>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Mercado</th>
                  <th className="num-col">Justa Mod / Shin</th>
                  <th className="num-col">Edge</th>
                  <th className="num-col">EV %</th>
                  <th className="num-col">¼-Kelly</th>
                </tr>
              </thead>
              <tbody>
                {evAnalysis.rows.map((r) => (
                  <tr key={r.label}>
                    <td>{r.label}</td>
                    <td className="num-col mono-num">
                      {r.fairOddModel ? `@${r.fairOddModel.toFixed(2)}` : "—"}
                      {r.fairOddShin ? ` / @${r.fairOddShin.toFixed(2)}` : ""}
                    </td>
                    <td className={`num-col mono-num ${r.edgePp !== null && r.edgePp > 0 ? "text-positive" : ""}`}>
                      {r.edgePp !== null ? `${r.edgePp >= 0 ? "+" : ""}${(r.edgePp * 100).toFixed(1)} p.p.` : "—"}
                    </td>
                    <td className={`num-col mono-num ${r.ev !== null && r.ev >= 0.02 ? "text-positive" : r.ev !== null && r.ev < 0 ? "text-danger" : ""}`}>
                      {r.ev !== null ? `${r.ev >= 0 ? "+" : ""}${(r.ev * 100).toFixed(1)}%` : "—"}
                    </td>
                    <td className="num-col mono-num">
                      {r.quarterKelly > 0 ? `${(r.quarterKelly * 100).toFixed(2)}%` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <AICopilotCard
        task="simulator_scenario"
        cacheKey={`sim:${selectedMatchId || "manual"}:${homeXg.toFixed(2)}:${awayXg.toFixed(2)}:${runs}:${simResult ? simResult.simulations : 0}`}
        title="Leitura IA do cenário Monte Carlo"
        subtitle="Interpreta sensibilidade aos golos esperados, odds justas implícitas e exposição nos mercados derivados."
        questionPlaceholder="Ex.: Qual a sensibilidade do Mais de 2.5 se o xG cair 0.25?"
        compact
        buildContext={() =>
          buildSimulatorAiContext({
            homeXg,
            awayXg,
            runs,
            simResult,
            matchedFixture,
          })
        }
      />

      <div className="notice-box">
        <ShieldCheck size={16} />
        <span>O simulador é uma ferramenta estatística descritiva. Não garante resultados reais nem recomenda apostas.</span>
      </div>
    </section>
  );
}
