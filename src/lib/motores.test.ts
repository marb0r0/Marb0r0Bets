/** Regras que o motor de antes do jogo e o do jogo a decorrer têm de cumprir em qualquer jogo. */
import assert from "node:assert/strict";
import test from "node:test";
import { runLiveMatchAgents, runMatchAgents } from "./agent-engine.ts";
import { anchorMatchToMarket, calculateLiveForecast, calculateMarketProbabilities, computeMarketConsensus, scoreMatrix, summarize, type MatchView } from "./football.ts";

const soon = new Date(Date.now() + 6 * 3_600_000).toISOString(), forms = ["WWDLW", "LLDWL", "DDDWL", "WWWWW", "LLLLL"];
const games = Array.from({ length: 24 }, (_, i): MatchView => {
  const homeXg = 0.8 + (i % 6) * 0.35, awayXg = 0.6 + (i % 5) * 0.3, matrix = scoreMatrix(homeXg, awayXg), p = summarize(matrix);
  const base = {
    id: String(i), league: "Liga", leagueId: ["por.1", "eng.1", "ita.2"][i % 3], home: `Casa ${i}`, away: `Fora ${i}`, kickoff: soon, phase: "pre", detail: "", homeScore: null, awayScore: null, formHome: forms[i % 5], formAway: forms[(i + 2) % 5],
    homeXg, awayXg, model: p, modelRaw: p, historicalMatches: 40, historicalHomeMatches: 20, historicalAwayMatches: 20, modelSource: "historical-strength", priorSource: "odds", marketTotal: i % 4 ? { line: 2.5, over: 1.9, under: 1.9 } : null,
    odds: i % 5 ? { home: 0.95 / p.home, draw: 0.95 / p.draw, away: 0.95 / p.away } : null, markets: calculateMarketProbabilities(matrix), homeTeam: null, awayTeam: null,
  } as unknown as MatchView;
  return anchorMatchToMarket({ ...base, consensus: computeMarketConsensus(base) });
});
const share = (p: number) => Number.isFinite(p) && p >= 0 && p <= 1;

test("antes do jogo: percentagens válidas, nenhuma aposta sem prova e estudo com contas certas", () => {
  for (const match of games) {
    const report = runMatchAgents(match);
    assert.ok(report.probabilities && Math.abs(report.probabilities.home + report.probabilities.draw + report.probabilities.away - 1) < 1e-6, match.id);
    assert.equal(report.kellyFraction, 0, "sem vantagem provada não se sugere valor a apostar");
    assert.ok(share(report.agentConsensus.consensusPct / 100));
    for (const pick of report.preMatchStudy?.topOpportunities ?? []) {
      assert.ok(share(pick.probability) && pick.probability > 0.4, `${match.id} ${pick.market}`);
      assert.ok(pick.reasoning === undefined || typeof pick.reasoning === "string");
    }
  }
});

test("antes do jogo: um jogo já a decorrer ou sem dados não recebe prognóstico", () => {
  assert.equal(runMatchAgents({ ...games[1], phase: "post" }).forecastAvailable, false);
  assert.notEqual(runMatchAgents({ ...games[1], phase: "in", homeScore: 0, awayScore: 0 }).recommendation.status, "aposta");
});

test("com o jogo a decorrer: os golos já marcados nunca desaparecem da previsão", () => {
  for (const [i, match] of games.entries()) {
    const live: MatchView = { ...match, phase: "in", detail: `${15 + i * 3}'`, homeScore: i % 3, awayScore: i % 2 }, forecast = calculateLiveForecast(live)!, of = new Map(forecast.markets.map((m) => [m.name, m.probability]));
    const { home, draw, away } = forecast.probabilities;
    assert.ok(Math.abs(home + draw + away - 1) < 1e-6);
    if (i % 3 >= 1) assert.ok(of.get("Casa over 0,5")! > 0.999);
    assert.ok(of.get("Over 1,5")! >= of.get("Over 2,5")! && of.get("Over 2,5")! >= of.get("Over 3,5")!);
    assert.ok([...of.values()].every(share));
    assert.doesNotThrow(() => runLiveMatchAgents(live));
  }
});
test("com o jogo a decorrer: quanto menos tempo falta, menos golos se esperam", () => {
  const at = (minute: number) => { const f = calculateLiveForecast({ ...games[7], phase: "in", detail: `${minute}'`, homeScore: 1, awayScore: 1 })!; return f.remainingXg.home + f.remainingXg.away; };
  assert.ok(at(20) > at(45) && at(45) > at(70) && at(70) > at(85));
});
