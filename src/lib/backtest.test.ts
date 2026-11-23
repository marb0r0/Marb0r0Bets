import test from "node:test";
import assert from "node:assert/strict";
import { buildBacktestReport } from "./backtest.ts";
import type { BetRecord } from "./bet-ledger.ts";

const base = (over: Partial<BetRecord>): BetRecord => ({
  id: over.id ?? "1",
  matchId: "m",
  match: "A vs B",
  league: over.league ?? "Liga",
  market: over.market ?? "1",
  selection: "A",
  capturedAt: over.capturedAt ?? "2026-01-01T10:00:00Z",
  kickoff: "2026-01-01T18:00:00Z",
  probability: 0.55,
  odds: 2.0,
  stake: 10,
  status: over.status ?? "won",
  settledAt: over.settledAt ?? "2026-01-01T20:00:00Z",
  grade: over.grade ?? "A",
  clv: over.clv,
});

test("buildBacktestReport overall and by grade", () => {
  const report = buildBacktestReport([
    base({ id: "1", status: "won", grade: "A+" }),
    base({ id: "2", status: "lost", grade: "A" }),
    base({ id: "3", status: "won", grade: "A+" }),
  ]);
  assert.equal(report.overall.n, 3);
  assert.equal(report.overall.won, 2);
  assert.ok(report.byGrade.some((g) => g.key === "A+"));
  assert.ok(report.holdout.n >= 0);
});
