import { useMemo, useState } from "react";
import { FlaskConical, ShieldCheck, Zap } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { buildSimulatorAiContext } from "../lib/ai-copilot";
import { simulateMatch, type MatchView, type SimulationStats } from "../lib/football";
import AICopilotCard from "./AICopilotCard";
import { pct } from "../types";

export default function SimulatorPanel({ matches }: { matches: MatchView[] }) {
  const [selectedMatchId, setSelectedMatchId] = useState("");
  const [runs, setRuns] = useState(10000);
  const [homeXg, setHomeXg] = useState(1.65);
  const [awayXg, setAwayXg] = useState(1.05);
  const [simResult, setSimResult] = useState<SimulationStats | null>(null);

  const preMatches = useMemo(
    () => matches.filter((m) => m.phase === "pre").slice(0, 40),
    [matches]
  );

  const matchedFixture = useMemo(
    () => matches.find((m) => m.id === selectedMatchId) ?? null,
    [matches, selectedMatchId]
  );

  const applyMatchPreset = (matchId: string) => {
    setSelectedMatchId(matchId);
    const found = matches.find((m) => m.id === matchId);
    if (found) {
      setHomeXg(Number(found.homeXg.toFixed(2)));
      setAwayXg(Number(found.awayXg.toFixed(2)));
      setSimResult(simulateMatch(found.homeXg, found.awayXg, runs));
    }
  };

  const chartData = simResult
    ? simResult.mostFrequentScores.slice(0, 8).map((item) => ({
        score: item.score,
        pct: Number((item.pct * 100).toFixed(1)),
      }))
    : [];

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Monte Carlo · Poisson / Dixon–Coles</span>
          <h2>Simulador de cenários</h2>
          <p>
            Testa a sensibilidade das probabilidades 1X2, Mais de 2.5 e Ambas Marcam ajustando os golos esperados ou carregando um jogo real do feed.
          </p>
        </div>
        <span className="status-text">Amostragem local</span>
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
              <strong>{homeXg.toFixed(2)}</strong>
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
              <strong>{awayXg.toFixed(2)}</strong>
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
            <label htmlFor="sim-runs">Número de iterações</label>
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
            <Zap size={16} /> Executar simulação
          </button>
        </div>

        <div className="sim-output-box">
          {simResult ? (
            <div className="stack-md">
              <div className="sim-headline">
                <div>
                  <span className="muted-label">Média simulada ({simResult.simulations.toLocaleString("pt-PT")} jogos)</span>
                  <div className="sim-score-avg">
                    {simResult.avgHomeGoals.toFixed(2)} <span>—</span> {simResult.avgAwayGoals.toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="sim-probs-grid">
                <div className="sim-prob-item">
                  <span>Vitória casa</span>
                  <b>{pct(simResult.homeWinPct)}</b>
                </div>
                <div className="sim-prob-item">
                  <span>Empate</span>
                  <b>{pct(simResult.drawPct)}</b>
                </div>
                <div className="sim-prob-item">
                  <span>Vitória fora</span>
                  <b>{pct(simResult.awayWinPct)}</b>
                </div>
                <div className="sim-prob-item">
                  <span>Mais de 2.5 golos</span>
                  <b>{pct(simResult.over25Pct)}</b>
                </div>
                <div className="sim-prob-item">
                  <span>Ambas marcam</span>
                  <b>{pct(simResult.bttsPct)}</b>
                </div>
              </div>

              {chartData.length > 0 && (
                <div className="chart-box">
                  <span className="muted-label">Marcadores exatos mais frequentes (%)</span>
                  <div className="chart-area-wrap-sm">
                    <ResponsiveContainer>
                      <BarChart data={chartData} margin={{ top: 10, right: 8, left: -18, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(128,158,130,0.14)" />
                        <XAxis dataKey="score" stroke="#96a899" fontSize={12} />
                        <YAxis stroke="#96a899" fontSize={12} unit="%" />
                        <Tooltip
                          contentStyle={{
                            background: "#121b15",
                            border: "1px solid #354739",
                            borderRadius: 8,
                            color: "#edf4ec",
                            fontSize: 12,
                          }}
                          formatter={(val) => [`${val}%`, "Frequência"]}
                        />
                        <Bar dataKey="pct" fill="#9cd673" radius={[5, 5, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="empty-box">
              <FlaskConical size={28} />
              <h3>Pronto para simular</h3>
              <p>
                Seleciona um jogo do feed ou ajusta os parâmetros de golos esperados e executa a simulação Monte Carlo.
              </p>
            </div>
          )}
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
