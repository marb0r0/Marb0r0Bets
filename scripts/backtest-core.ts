/**
 * Backtest das picks de Alta Precisão: compara o acerto prometido com o real, por mercado.
 *
 * Uso:
 *   npm run backtest:core -- Matches.csv [--leagues=P1,E0] [--from=2024-07-01] [--history-days=550] [--out=core.csv]
 *
 * Usa o motor real com os agentes. Não simula lesões, meteorologia, movimento de linha nem a aprendizagem
 * guardada no browser. O ROI só existe onde há odds: 1X2, dupla hipótese (dividindo a stake pelas duas
 * odds 1X2) e mais/menos 2,5 golos.
 */
import fs from "node:fs";
import { runMatchAgents } from "../src/lib/agent-engine.ts";
import { pairedBootstrapMeanDiff } from "../src/lib/forecast-metrics.ts";
import { buildHighAccuracyCorePicks } from "../src/lib/high-accuracy.ts";
import { option, walkForward, type Fixture } from "./lib/history.ts";

type CorePick = { day: string; league: string; market: string; predicted: number; won: boolean; odds: number | null };

/** true/false se a pick ganhou ou perdeu; null se foi devolvida; undefined se não há dados para a liquidar. */
function settle(market: string, f: Fixture): boolean | null | undefined {
  const diff = f.homeGoals - f.awayGoals;
  const both = f.homeGoals > 0 && f.awayGoals > 0;
  const push = (value: number) => (value === 0 ? null : value > 0);
  switch (market) {
    case "1": return diff > 0;
    case "2": return diff < 0;
    case "1X": return diff >= 0;
    case "X2": return diff <= 0;
    case "12": return diff !== 0;
    case "Casa +1 (incl. empate)": return diff >= -1;
    case "Fora +1 (incl. empate)": return diff <= 1;
    case "BTTS — Sim": return both;
    case "BTTS — Não": return !both;
    case "Casa sem sofrer": return f.awayGoals === 0;
    case "Fora sem sofrer": return f.homeGoals === 0;
    case "Casa 0.0 (DNB)": return push(diff);
    case "Fora 0.0 (DNB)": return push(-diff);
  }
  const handicap = /^(Casa|Fora) ([+-]1)\.0 \(AH\)$/.exec(market);
  if (handicap) return push((handicap[1] === "Casa" ? diff : -diff) + Number(handicap[2]));
  const total = /^(?:(Casa|Fora) )?(?:(Cantos|Cartões|Remates Enq\.) )?(Over|Under) (\d+),5$/i.exec(market);
  if (!total) return undefined;
  const [home, away] =
    total[2] === "Cantos" ? [f.homeCorners, f.awayCorners]
    : total[2] === "Cartões" ? [f.homeYellowCards, f.awayYellowCards]
    : total[2] === "Remates Enq." ? [f.homeShotsOnTarget, f.awayShotsOnTarget]
    : [f.homeGoals, f.awayGoals];
  if (home === undefined || away === undefined) return undefined;
  const value = total[1] === "Casa" ? home : total[1] === "Fora" ? away : home + away;
  return value > Number(total[4]) === (total[3].toLowerCase() === "over");
}

function oddsFor(market: string, f: Fixture): number | null {
  if (market === "Over 2,5") return f.over25;
  if (market === "Under 2,5") return f.under25;
  if (!f.odds) return null;
  const [home, draw, away] = f.odds;
  const split = (a: number, b: number) => 1 / (1 / a + 1 / b);
  const table: Record<string, number> = {
    "1": home, "2": away, "1X": split(home, draw), X2: split(draw, away), "12": split(home, away),
  };
  return table[market] ?? null;
}

const picks: CorePick[] = [];
const realNow = Date.now;
walkForward(
  (f, match, history) => {
    const now = Date.parse(`${f.day}T06:00:00Z`);
    // Os agentes só analisam jogos futuros, por isso o relógio recua até à manhã do jogo.
    Date.now = () => now;
    try {
      const report = runMatchAgents(match, null, null, { historicalResults: history });
      const scan = buildHighAccuracyCorePicks([match], { now, maxPerMatch: 2, reportsByMatchId: { [match.id]: report } });
      for (const p of scan.picks) {
        const won = settle(p.market, f);
        if (won === null || won === undefined) continue;
        picks.push({ day: f.day, league: f.leagueId, market: p.market, predicted: p.probability, won, odds: oddsFor(p.market, f) });
      }
    } finally {
      Date.now = realNow;
    }
  },
  (league, fixtures) => console.log(`${league}: ${fixtures} jogos carregados, ${picks.length} picks acumuladas`)
);

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
function line(name: string, rows: CorePick[]): void {
  const predicted = rows.reduce((s, p) => s + p.predicted, 0) / rows.length;
  const actual = rows.filter((p) => p.won).length / rows.length;
  const priced = rows.filter((p) => p.odds !== null);
  const roi = priced.length >= 100 ? pairedBootstrapMeanDiff(priced.map((p) => (p.won ? p.odds! - 1 : -1))) : null;
  console.log(
    `${name.padEnd(28)} n=${String(rows.length).padStart(6)} previsto ${pct(predicted)} real ${pct(actual)}` +
      (roi ? ` | ROI ${pct(roi.mean)} [${pct(roi.low)}, ${pct(roi.high)}] em ${priced.length} com odds` : "")
  );
}

if (picks.length) {
  line("TOTAL", picks);
  for (const market of [...new Set(picks.map((p) => p.market))].sort()) {
    const rows = picks.filter((p) => p.market === market);
    if (rows.length >= 30) line(market, rows);
  }
}

const out = option("out");
if (out) {
  const columns = ["day", "league", "market", "predicted", "won", "odds"] as const;
  const cell = (value: unknown) => (value === null ? "" : `"${String(value)}"`);
  fs.writeFileSync(out, [columns.join(","), ...picks.map((p) => columns.map((c) => cell(p[c])).join(","))].join("\n") + "\n");
}
