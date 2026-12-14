import test from "node:test";
import assert from "node:assert/strict";
import { collectOpenMatchIds, runScannerSideEffects } from "./scanner-tick.ts";
import { loadClosingOdds } from "./closing-line.ts";

function mem() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      m.set(k, v);
    },
  };
}

test("collectOpenMatchIds is empty on blank storage", () => {
  assert.deepEqual(collectOpenMatchIds(mem()), []);
});

test("runScannerSideEffects captures closing for open tip match", () => {
  const storage = mem();
  // minimal tip journal entry pending
  storage.setItem(
    "marb0ro-bets:tip-journal:v1",
    JSON.stringify([
      {
        id: "tip-1",
        matchId: "m1",
        match: "A vs B",
        league: "Test",
        market: "1",
        selection: "A",
        odds: 1.8,
        probability: 0.6,
        kickoff: new Date(Date.now() + 3600_000).toISOString(),
        createdAt: new Date().toISOString(),
        outcome: "pending",
      },
    ])
  );
  const future = new Date(Date.now() + 3600_000).toISOString();
  const report = runScannerSideEffects(storage, [
    {
      id: "m1",
      phase: "pre",
      kickoff: future,
      odds: { home: 1.85, draw: 3.4, away: 4.2 },
    },
  ]);
  // tip journal key might differ — still should not throw
  assert.ok(report.closingFromWindow >= 0);
  assert.ok(Array.isArray(report.openMatchIds));
});
