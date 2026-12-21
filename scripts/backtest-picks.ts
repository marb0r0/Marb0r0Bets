/**
 * Backtest das picks: passa jogos passados pelo motor real (modelo → ensemble → buildDecisionScan)
 * e compara o acerto previsto com o real, o ROI e o intervalo de confiança.
 *
 * Uso:
 *   npm run backtest:picks -- Matches.csv [outro.csv ...] [--leagues=P1,E0] [--from=2023-07-01] [--history-days=730] [--out=picks.csv]
 *
 * Aceita CSV do football-data.co.uk (Date, HomeTeam, FTHG, B365H, MaxH...) e o Matches.csv agregado de
 * github.com/xgabora/Club-Football-Match-Data-2000-2025 (MatchDate, FTHome, OddHome, MaxHome...).
 *
 * Cada jogo só vê resultados de dias anteriores. Os agentes, lesões e regras diárias não são simulados,
 * porque não existe histórico pré-jogo desses dados.
 */
import fs from "node:fs";
import { buildDecisionScan } from "../src/lib/decision-engine.ts";
import { pairedBootstrapMeanDiff } from "../src/lib/forecast-metrics.ts";
import { option, walkForward } from "./lib/history.ts";

type Pick = { day: string; league: string; won: boolean; odds: number; bestOdds: number; predicted: number; market: number };

function report(picks: Pick[]): void {
  const mean = (get: (p: Pick) => number) => picks.reduce((s, p) => s + get(p), 0) / picks.length;
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  console.log(`Picks: ${picks.length}`);
  if (picks.length < 2) return;
  console.log(`Acerto previsto: ${pct(mean((p) => p.predicted))} | real: ${pct(mean((p) => (p.won ? 1 : 0)))} | esperado pelo mercado: ${pct(mean((p) => p.market))}`);
  const roi = pairedBootstrapMeanDiff(picks.map((p) => (p.won ? p.odds - 1 : -1)));
  const best = pairedBootstrapMeanDiff(picks.map((p) => (p.won ? p.bestOdds - 1 : -1)));
  if (!roi || !best) return;
  console.log(`ROI, stake fixa: ${pct(roi.mean)} IC95% [${pct(roi.low)}, ${pct(roi.high)}]`);
  console.log(`ROI à melhor odd disponível: ${pct(best.mean)} IC95% [${pct(best.low)}, ${pct(best.high)}]`);
  console.log(roi.low > 0 ? "→ Vantagem comprovada nesta amostra." : "→ Sem vantagem comprovada: manter MODEL_EVIDENCE.validated = false.");
}

const picks: Pick[] = [];
const SIDE = { "1": 0, X: 1, "2": 2 } as const;
walkForward(
  (f, match) => {
    const scan = buildDecisionScan([match], { now: Date.parse(`${f.day}T06:00:00Z`), modelEdgeValidated: true });
    for (const c of scan.candidates) {
      if (c.action !== "apostar" && c.action !== "stake_reduzido") continue;
      const side = SIDE[c.market];
      const result = f.homeGoals > f.awayGoals ? 0 : f.homeGoals === f.awayGoals ? 1 : 2;
      picks.push({
        day: f.day, league: f.leagueId, won: result === side, odds: c.odds, bestOdds: Math.max(c.odds, f.best?.[side] ?? 0),
        predicted: c.probability, market: c.fairMarketProbability,
      });
    }
  },
  (league, fixtures) => console.log(`${league}: ${fixtures} jogos carregados, ${picks.length} picks acumuladas`)
);
report(picks);

const out = option("out");
if (out) {
  const columns = ["day", "league", "won", "odds", "bestOdds", "predicted", "market"] as const;
  fs.writeFileSync(out, [columns.join(","), ...picks.map((p) => columns.map((c) => p[c]).join(","))].join("\n") + "\n");
}
