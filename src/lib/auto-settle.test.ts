import test from "node:test";
import assert from "node:assert/strict";
import { autoSettleTipsFromMatches, resolveFinishedMatchesWithHistory } from "./auto-settle.ts";
import { TIP_JOURNAL_KEY, type TipJournalEntry } from "./tip-journal.ts";

function mem() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      m.set(k, v);
    },
  };
}

test("autoSettle liquida tip won home", () => {
  const storage = mem();
  const tip: TipJournalEntry = {
    id: "t1",
    matchId: "m1",
    match: "A vs B",
    league: "Test",
    market: "1",
    selection: "A",
    grade: "A",
    probability: 0.55,
    odds: 1.9,
    edge: 0.05,
    expectedValue: 0.04,
    stakePct: 0.01,
    reasons: [],
    cautions: [],
    capturedAt: new Date().toISOString(),
    kickoff: new Date().toISOString(),
    outcome: "pending",
  };
  storage.setItem(TIP_JOURNAL_KEY, JSON.stringify([tip]));
  const report = autoSettleTipsFromMatches(storage, [
    {
      id: "m1",
      phase: "post",
      homeScore: 2,
      awayScore: 0,
      home: "A",
      away: "B",
      league: "Test",
      kickoff: tip.kickoff,
      odds: { home: 1.85, draw: 3.4, away: 4.2 },
    } as any,
  ]);
  assert.equal(report.settled, 1);
  assert.equal(report.won, 1);
  const saved = JSON.parse(storage.getItem(TIP_JOURNAL_KEY)!);
  assert.equal(saved[0].outcome, "won");
});

test("autoSettle liquida tips de dias anteriores via histórico e mercados binários (Over 2,5 / BTTS / 1X)", () => {
  const storage = mem();
  const tips: TipJournalEntry[] = [
    {
      id: "t-over",
      matchId: "espn-yesterday-1",
      match: "Benfica vs Braga",
      league: "Liga Portugal",
      market: "Over 2,5",
      selection: "Mais de 2.5 golos",
      grade: "A",
      probability: 0.62,
      odds: 1.85,
      edge: 0.08,
      expectedValue: 0.14,
      stakePct: 0.02,
      reasons: [],
      cautions: [],
      capturedAt: "2026-11-24T12:00:00Z",
      kickoff: "2026-11-24T20:30:00Z",
      outcome: "pending",
    },
    {
      id: "t-dc",
      matchId: "espn-yesterday-1",
      match: "Benfica vs Braga",
      league: "Liga Portugal",
      market: "1X",
      selection: "Benfica ou Empate",
      grade: "A+",
      probability: 0.78,
      odds: 1.38,
      edge: 0.06,
      expectedValue: 0.08,
      stakePct: 0.02,
      reasons: [],
      cautions: [],
      capturedAt: "2026-11-24T12:00:00Z",
      kickoff: "2026-11-24T20:30:00Z",
      outcome: "pending",
    },
  ];
  storage.setItem(TIP_JOURNAL_KEY, JSON.stringify(tips));

  const historicalResults = [
    {
      id: "por.1::2026-11-24t20:30:00.000z::benfica::braga",
      leagueId: "por.1",
      kickoff: "2026-11-24T20:30:00Z",
      home: "Benfica",
      away: "Braga",
      homeGoals: 2,
      awayGoals: 1,
    },
  ];

  const resolved = resolveFinishedMatchesWithHistory([], historicalResults, [
    {
      matchId: "espn-yesterday-1",
      league: "Liga Portugal",
      match: "Benfica vs Braga",
      kickoff: "2026-11-24T20:30:00Z",
    },
  ]);
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].phase, "post");
  assert.equal(resolved[0].homeScore, 2);
  assert.equal(resolved[0].awayScore, 1);

  // Empty live board on the next day settles yesterday's tips using historicalResults
  const report = autoSettleTipsFromMatches(storage, [], historicalResults);
  assert.equal(report.settled, 2);
  assert.equal(report.won, 2);
  const saved = JSON.parse(storage.getItem(TIP_JOURNAL_KEY)!);
  assert.equal(saved[0].outcome, "won");
  assert.equal(saved[1].outcome, "won");
});

