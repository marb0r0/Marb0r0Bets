/**
 * Compara a previsão 1X2 do modelo das equipas com o preço do mercado sem margem.
 *
 * Uso:
 *   npm run backtest:model -- Matches.csv [outro.csv ...] [--leagues=P1,E0] [--from=2024-07-01] [--history-days=730] [--weight-split=0.5]
 *
 * Cada jogo só vê resultados de dias anteriores. O peso do modelo na mistura é ajustado na primeira parte
 * das previsões e avaliado na segunda. Um peso 0 confirma `MARKET_FORECAST_MODEL_WEIGHT`.
 */
import {
  fitBlendWeight, logLossTriple, logPool, pairedBootstrapMeanDiff, scoreForecasts, type OutcomeIndex, type ScoredForecast,
} from "../src/lib/forecast-metrics.ts";
import { option, walkForward } from "./lib/history.ts";

const scored: Array<ScoredForecast & { day: string }> = [];
walkForward(
  (f, match) => {
    if (!match.consensus) return;
    const outcome: OutcomeIndex = f.homeGoals > f.awayGoals ? 0 : f.homeGoals === f.awayGoals ? 1 : 2;
    scored.push({ day: f.day, model: match.modelRaw, market: match.consensus.fairMarket, outcome });
  },
  (league, fixtures) => console.log(`${league}: ${fixtures} jogos carregados, ${scored.length} previsões acumuladas`)
);

if (scored.length < 100) {
  console.error(`Apenas ${scored.length} previsões comparáveis; são necessárias pelo menos 100.`);
  process.exit(2);
}

scored.sort((a, b) => a.day.localeCompare(b.day));
const split = Math.min(0.9, Math.max(0.2, Number(option("weight-split") ?? 0.5) || 0.5));
const cut = Math.floor(scored.length * split);
const test = scored.slice(cut);
const weight = fitBlendWeight(scored.slice(0, cut))?.weight ?? 0;
console.log(`\nPeso do modelo ajustado nos primeiros ${cut} jogos: ${weight}`);

const forecasts = {
  mercado: test.map((r) => r.market),
  modelo: test.map((r) => r.model),
  mistura: test.map((r) => logPool(r.model, r.market, weight)),
};
console.log(`Avaliação nos ${test.length} seguintes (menos é melhor)`);
for (const [name, rows] of Object.entries(forecasts)) {
  const s = scoreForecasts(rows.map((p, i) => ({ p, outcome: test[i].outcome })))!;
  const diff = pairedBootstrapMeanDiff(rows.map((p, i) => logLossTriple(p, test[i].outcome) - logLossTriple(test[i].market, test[i].outcome)));
  const versus = name === "mercado" || !diff ? "" : ` | vs mercado ${diff.mean.toFixed(5)} IC95% [${diff.low.toFixed(5)}, ${diff.high.toFixed(5)}]`;
  console.log(`${name.padEnd(8)} Brier ${s.brier.toFixed(4)} LogLoss ${s.logLoss.toFixed(4)} RPS ${s.rps.toFixed(4)}${versus}`);
}
