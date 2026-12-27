import test from "node:test";
import assert from "node:assert/strict";
import { votingFamily } from "./agent-evidence.ts";
import {
  anchorMatchToMarket, applyHistoricalStrengthToMatch, forecastProbabilities, impliedTotalGoals, totalFromDraw, readTotal, type MatchView,
} from "./football.ts";
import { estimateShotStrength, performanceGoals } from "./shot-strength.ts";
import type { HistoricalMatchResult } from "./team-strength.ts";

const teams = ["A", "B", "C", "D"];
const history: HistoricalMatchResult[] = [];
for (let round = 0; round < 24; round++) {
  const home = teams[round % 4];
  const away = teams[(round + 1 + (round % 3)) % 4];
  const strong = home === "A" ? 6 : 3;
  history.push({
    leagueId: "por.1", kickoff: new Date(Date.UTC(2099, 0, 1 + round * 4)).toISOString(), home, away,
    homeGoals: 1, awayGoals: 1, homeShotsOnTarget: strong, awayShotsOnTarget: away === "A" ? 6 : 3,
    homeTotalShots: strong * 2 + 2, awayTotalShots: 10,
  });
}
const fixture = { leagueId: "por.1", kickoff: "2099-06-01T18:00:00Z", home: "A", away: "B" };
const match: MatchView = {
  id: "m", league: "Liga Portugal", leagueId: "por.1", home: "A", away: "B", kickoff: fixture.kickoff, phase: "pre",
  detail: "", homeScore: null, awayScore: null, formHome: "WWDWW", formAway: "LLDLD",
  model: { home: 0.4, draw: 0.3, away: 0.3, over25: 0.5, btts: 0.5 }, modelRaw: { home: 0.4, draw: 0.3, away: 0.3 },
  markets: [], homeXg: 1.4, awayXg: 1.2, odds: { home: 1.75, draw: 3.9, away: 4.8 }, book: "Test",
  modelSource: "recent-form", historicalMatches: 0,
};

test("shots separate teams that share the same results", () => {
  const withShots = estimateShotStrength(history, fixture);
  assert.equal(withShots.eligible, true);
  assert.ok(withShots.homeXg! > estimateShotStrength(history, { ...fixture, home: "C" }).homeXg!);
  assert.equal(performanceGoals(2), 2);
  assert.equal(performanceGoals(2, 5, 3), 2, "remates incoerentes são ignorados");
});

test("strength never reads the fixture itself or later matches", () => {
  const before = estimateShotStrength(history, fixture);
  const leaked = [...history, { ...history[0], ...fixture, homeGoals: 9, awayGoals: 0 }];
  assert.deepEqual(estimateShotStrength(leaked, fixture), before);
  assert.equal(estimateShotStrength(history.slice(0, 4), fixture).eligible, false);
});

test("goals markets come from one distribution that matches the 1X2 price", () => {
  const anchored = anchorMatchToMarket(match);
  const market = (name: string) => anchored.markets.find((m) => m.name === name)!.probability;
  const { home, draw, away } = forecastProbabilities(anchored);
  assert.ok(Math.abs(home + draw + away - 1) < 1e-9);
  assert.ok(Math.abs(market("1") - home) < 1e-6);
  assert.ok(Math.abs(market("1X") - home - draw) < 1e-6);
  const total = anchored.homeXg + anchored.awayXg, byDraw = totalFromDraw(anchored.consensus!);
  assert.ok(Math.abs(total - (2.6 + 0.8 * (byDraw - 2.6))) < 0.01, "sem odds de golos, o empate diz quantos golos se esperam");
  assert.deepEqual(anchored.modelRaw, match.modelRaw);
  const again = anchorMatchToMarket(anchored);
  assert.ok(Math.abs(again.homeXg - anchored.homeXg) < 0.005, "aplicar duas vezes não muda a previsão");
});

test("the over/under price sets the total goals", () => {
  const even = impliedTotalGoals({ line: 2.5, over: 1.9, under: 1.9 })!;
  assert.ok(Math.abs(even - 2.67) < 0.02);
  assert.ok(impliedTotalGoals({ line: 2.5, over: 1.5, under: 2.6 })! > even);
  assert.ok(impliedTotalGoals({ line: 2.75, over: 1.9, under: 1.9 })! > even);
  assert.equal(impliedTotalGoals({ line: 2.5, over: 1.2, under: 1.2 }), null);
  const open = anchorMatchToMarket({ ...match, marketTotal: { line: 2.5, over: 1.5, under: 2.6 } });
  assert.ok(open.model.over25 > anchorMatchToMarket(match).model.over25);
  assert.deepEqual(
    readTotal({ over: { close: { line: "o2.5", odds: "-110" } }, under: { close: { line: "u2.5", odds: "-110" } } }),
    { line: 2.5, over: 1 + 100 / 110, under: 1 + 100 / 110 }
  );
  assert.equal(readTotal(undefined, 2.5), null);
});

test("without odds the forecast is the team model", () => {
  const upgraded = applyHistoricalStrengthToMatch({ ...match, odds: null }, history);
  assert.equal(upgraded.modelSource, "historical-strength");
  assert.equal(upgraded.consensus, null);
  assert.deepEqual(forecastProbabilities(upgraded), upgraded.modelRaw);
});

test("agents that repeat the favourite count as one family", () => {
  assert.equal(votingFamily({ id: "fair-market", family: "Mercado" }), votingFamily({ id: "hist-strength", family: "Força" }));
  assert.equal(votingFamily({ id: "auto-formation-tempo-bias", family: "Tática" }), "tática");
});

test("o total recua para a média de golos da liga quando os remates prometem mais do que os golos", () => {
  const { homeXg, awayXg } = estimateShotStrength(history.map((g) => ({ ...g, homeShotsOnTarget: 9, awayShotsOnTarget: 9, homeTotalShots: 20, awayTotalShots: 20 })), fixture);
  const league = (24 + 1.52 * 40) / 64 + (24 + 1.22 * 40) / 64;
  assert.ok(homeXg! + awayXg! > league && homeXg! + awayXg! < league * 1.3, `${homeXg! + awayXg!} ${league}`);
});
