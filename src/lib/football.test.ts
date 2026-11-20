import test from "node:test";
import assert from "node:assert/strict";
import { buildValueRows, computeMarketConsensus, type MatchView } from "./football.ts";

const fixture = (historicalMatches: number): MatchView => {
  const base: MatchView = {
    id: "match-1",
    league: "Liga de teste",
    leagueId: "por.1",
    home: "Casa",
    away: "Fora",
    kickoff: "2099-01-01T18:00:00.000Z",
    phase: "pre",
    detail: "Agendado",
    homeScore: null,
    awayScore: null,
    formHome: "WWWDW",
    formAway: "WDDWL",
    model: { home: 0.72, draw: 0.18, away: 0.10, over25: 0.62, btts: 0.55 },
    modelRaw: { home: 0.72, draw: 0.18, away: 0.10 },
    markets: [],
    homeXg: 2.0,
    awayXg: 0.7,
    odds: { home: 1.75, draw: 3.9, away: 4.8 },
    book: "Test",
    modelSource: "historical-strength",
    historicalMatches,
    historicalHomeMatches: 15,
    historicalAwayMatches: 15,
  };
  return { ...base, consensus: computeMarketConsensus(base) };
};

test("value scanner requires at least 30 historical matches and a market-aware ensemble", () => {
  assert.deepEqual(buildValueRows([fixture(29)]), []);
  const rows = buildValueRows([fixture(30)]);
  assert.ok(rows.length > 0);
  assert.ok(rows.some(row => row.market === "Vitória Casa"));
});
