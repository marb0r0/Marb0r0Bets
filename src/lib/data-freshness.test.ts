import test from "node:test";
import assert from "node:assert/strict";
import { evaluateDataFreshness } from "./data-freshness.ts";

test("approves fresh complete 6-source snapshot", () => {
  const report = evaluateDataFreshness({
    nowIso: "2026-12-20T18:00:00Z",
    oddsUpdatedAt: "2026-12-20T17:55:00Z",
    injuriesConfirmedAt: "2026-12-20T16:30:00Z",
    lineupConfirmedAt: "2026-12-20T17:15:00Z",
    lineupConfirmed: true,
    lineupSource: "oficial",
    statsUpdatedAt: "2026-12-20T09:00:00Z",
    formMatchesCount: 6,
    formSpanDays: 35,
    standingsUpdatedAt: "2026-12-20T08:00:00Z",
    standingsRound: 15,
    minutesToKickoff: 45,
  });
  assert.equal(report.blockRecommendation, false);
  assert.equal(report.level, "fresh");
  assert.equal(report.overallScore, 100);
  assert.equal(report.criticalStaleSources.length, 0);
});

test("blocks when critical odds or injuries data is stale near kickoff", () => {
  const report = evaluateDataFreshness({
    nowIso: "2026-12-20T18:00:00Z",
    oddsUpdatedAt: "2026-12-20T16:00:00Z", // 120 min old near kickoff
    injuriesConfirmedAt: "2026-12-18T10:00:00Z", // > 720 min
    lineupConfirmed: false,
    lineupConfirmedAt: null,
    statsUpdatedAt: "2026-12-20T10:00:00Z",
    formMatchesCount: 5,
    formSpanDays: 40,
    standingsUpdatedAt: "2026-12-20T08:00:00Z",
    standingsRound: 15,
    minutesToKickoff: 30,
  });
  assert.equal(report.blockRecommendation, true);
  assert.equal(report.level, "blocked");
  assert.ok(report.criticalStaleSources.includes("odds"));
  assert.ok(report.criticalStaleSources.includes("injuries"));
  assert.ok(report.criticalStaleSources.includes("lineup"));
});
