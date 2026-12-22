import test from "node:test";
import assert from "node:assert/strict";
import { buildAbstentionReport } from "./abstention-report.ts";
import type { DailyAgentPredictionRecord } from "./agent-learning.ts";

test("buildAbstentionReport summarizes why no pick was emitted", () => {
  const base: Omit<DailyAgentPredictionRecord, "id" | "action" | "contextFlags"> = {
    date: "2026-12-21",
    phase: "pre",
    matchId: "m1",
    match: "A vs B",
    league: "Primeira Liga",
    leagueId: "por.1",
    kickoff: "2026-12-21T20:00:00Z",
    capturedAt: "2026-12-21T18:00:00Z",
    market: "1X2",
    selection: "1",
    category: "1x2",
    probability: 0.55,
    odds: 1.85,
    reliabilityScore: 60,
    votes: [],
    status: "pending",
  };
  const report = buildAbstentionReport([
    { ...base, id: "1", action: "nao_apostar", contextFlags: { shortSample: true } },
    { ...base, id: "2", action: "observar", contextFlags: { marketGapWarning: true } },
    { ...base, id: "3", action: "apostar" },
  ]);
  assert.equal(report.actionableCount, 1);
  assert.equal(report.abstainedCount, 2);
  assert.equal(report.reasons.length, 2);
});

