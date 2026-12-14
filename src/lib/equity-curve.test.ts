import test from "node:test";
import assert from "node:assert/strict";
import { buildEquityCurve, summarizeEquityCurve } from "./equity-curve.ts";

test("buildEquityCurve accumulates wins and losses", () => {
  const curve = buildEquityCurve([
    { status: "won", stake: 10, odds: 2, settledAt: "2026-01-01T00:00:00Z" },
    { status: "lost", stake: 10, odds: 2, settledAt: "2026-01-02T00:00:00Z" },
    { status: "pending", stake: 10, odds: 2 },
  ]);
  assert.equal(curve.length, 2);
  assert.equal(curve[0].cumulative, 10);
  assert.equal(curve[1].cumulative, 0);
  assert.equal(curve[1].drawdown, 10);
});

test("summarizeEquityCurve reports max drawdown", () => {
  const curve = buildEquityCurve([
    { status: "won", stake: 10, odds: 2, settledAt: "2026-01-01T00:00:00Z" },
    { status: "lost", stake: 20, odds: 2, settledAt: "2026-01-02T00:00:00Z" },
    { status: "won", stake: 10, odds: 2, settledAt: "2026-01-03T00:00:00Z" },
  ]);
  const s = summarizeEquityCurve(curve);
  assert.equal(s.n, 3);
  assert.equal(s.maxDrawdown, 20);
  assert.equal(s.finalPnl, 0);
});
