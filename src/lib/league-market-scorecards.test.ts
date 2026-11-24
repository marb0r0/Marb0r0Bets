import test from "node:test";
import assert from "node:assert/strict";
import { buildLeagueMarketScorecards } from "./league-market-scorecards.ts";
import type { BetRecord } from "./bet-ledger.ts";

function bet(id: string, status: "won" | "lost" | "void" | "pending", overrides: Partial<BetRecord> = {}): BetRecord {
  return {
    id, matchId: id, match: "Casa vs Fora", league: "Liga A", market: "1X2",
    selection: "1", capturedAt: "2026-01-01T10:00:00.000Z",
    kickoff: "2026-01-02T10:00:00.000Z", probability: 0.7, odds: 2,
    stake: 10, status, ...(status !== "pending" ? { settledAt: "2026-01-03T10:00:00.000Z" } : {}),
    ...overrides,
  };
}

test("scorecards aggregate binary calibration, ROI and CLV by league and market", () => {
  const rows = buildLeagueMarketScorecards([
    bet("w", "won", { clv: 0.05 }),
    bet("l", "lost", { probability: 0.4, clv: -0.01 }),
    bet("void", "void"),
    bet("pending", "pending"),
    bet("other", "won", { league: "Liga B", market: "Over 2.5" }),
  ], 2);
  const first = rows.find((row) => row.league === "Liga A")!;
  assert.equal(first.observations, 2);
  assert.equal(first.wins, 1);
  assert.equal(first.losses, 1);
  assert.equal(first.hitRate, 0.5);
  assert.equal(first.brier, ((0.7 - 1) ** 2 + (0.4 - 0) ** 2) / 2);
  assert.ok(first.logLoss > 0);
  assert.equal(first.profit, 0);
  assert.equal(first.roi, 0);
  assert.equal(first.averageClv, 0.02);
  assert.equal(first.clvObservations, 2);
  assert.equal(first.eligible, true);
});

test("minimum sample gate prevents small segments from being treated as validated", () => {
  const rows = buildLeagueMarketScorecards([bet("one", "won")], 30);
  assert.equal(rows[0].eligible, false);
  assert.equal(rows[0].observations, 1);
});

test("rejects invalid minimum sample sizes", () => {
  assert.throws(() => buildLeagueMarketScorecards([], 0), RangeError);
});
