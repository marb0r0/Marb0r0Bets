import test from "node:test";
import assert from "node:assert/strict";
import { buildValueRows, computeMarketConsensus, extractLiveTelemetrySnapshot, statisticCategory, type MatchView } from "./football.ts";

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


test("extracts corner and disciplinary telemetry independently for specialist learning", () => {
  const detail = {
    status: "available" as const,
    updatedAt: "2099-01-01T18:00:00.000Z",
    timeline: [],
    lineups: { home: null, away: null },
    statistics: [
      { name: "Corner Kicks", home: "7", away: "3", category: statisticCategory("Corner Kicks") },
      { name: "Yellow Cards", home: "2", away: "4", category: statisticCategory("Yellow Cards") },
      { name: "Red Cards", home: "0", away: "1", category: statisticCategory("Red Cards") },
      { name: "Fouls", home: "11", away: "16", category: statisticCategory("Fouls") },
    ],
  };
  const snapshot = extractLiveTelemetrySnapshot(detail, 68, "2099-01-01T19:08:00.000Z");
  assert.ok(snapshot);
  assert.deepEqual(snapshot.corners, { home: 7, away: 3 });
  assert.deepEqual(snapshot.yellowCards, { home: 2, away: 4 });
  assert.deepEqual(snapshot.redCards, { home: 0, away: 1 });
  assert.deepEqual(snapshot.fouls, { home: 11, away: 16 });
});

test("does not invent disciplinary or corner telemetry when the feed omits those statistics", () => {
  const detail = {
    status: "partial" as const,
    updatedAt: "2099-01-01T18:00:00.000Z",
    timeline: [],
    lineups: { home: null, away: null },
    statistics: [
      { name: "Possession", home: "55%", away: "45%", category: statisticCategory("Possession") },
    ],
  };
  assert.equal(extractLiveTelemetrySnapshot(detail, 30), null);
});
