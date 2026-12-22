import assert from "node:assert/strict";
import test from "node:test";
import { applyHistoricalStrengthToMatch, forecastProbabilities, type MatchView } from "./football.ts";
import { safestLine } from "./safest-line.ts";

test("“X ou empate” é sempre a soma das percentagens do cartão", () => {
  const now = Date.parse("2026-12-22T12:00Z");
  const names = ["Braga", "Viseu", "Porto", "Arouca", "Estoril", "Nacional"];
  const history = Array.from({ length: 120 }, (_, i) => ({
    leagueId: "por.1", kickoff: new Date(now - (i + 1) * 86_400_000).toISOString(), home: names[i % 6], away: names[(i + 1 + (i % 5)) % 6],
    homeGoals: i % 3, awayGoals: i % 2, homeShotsOnTarget: 5, awayShotsOnTarget: 3, homeTotalShots: 12, awayTotalShots: 9,
  })).filter((row) => row.home !== row.away);
  let checked = 0;
  for (const odds of [{ home: 1.45, draw: 4.7, away: 6.5 }, { home: 1.7, draw: 3.8, away: 4.8 }, { home: 5.5, draw: 4.2, away: 1.55 }]) {
    const match = applyHistoricalStrengthToMatch({
      id: "1", league: "Liga Portugal", leagueId: "por.1", phase: "pre", kickoff: "2026-12-22T20:00:00Z", home: "Braga", away: "Viseu",
      homeXg: 1.5, awayXg: 1, modelRaw: { home: 0.5, draw: 0.25, away: 0.25 }, model: {}, markets: [], formHome: "", formAway: "", odds, marketTotal: null,
    } as unknown as MatchView, history);
    assert.equal(match.modelSource, "historical-strength");
    const line = safestLine(match, now);
    if (!line?.label.endsWith("ou empate")) continue;
    const p = forecastProbabilities(match);
    assert.ok(Math.abs(line.probability - (Math.max(p.home, p.away) + p.draw)) < 1e-9);
    checked++;
  }
  assert.ok(checked > 0);
});
