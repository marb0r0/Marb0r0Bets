import test from "node:test";
import assert from "node:assert/strict";
import { autoSettleTipsFromMatches } from "./auto-settle.ts";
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
