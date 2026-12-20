import assert from "node:assert/strict";
import test from "node:test";
import { runQuantMatrix1024Audit } from "./quant-matrix-1000.ts";
import { createEmptyLearningState, recordLearningOutcome } from "./telegram-alerts.ts";

test("runQuantMatrix1024Audit executes exactly 1,024 checks and classifies PASS/AJUSTAR/ADICIONAR/RETIRAR", () => {
  const learning = createEmptyLearningState("2026-12-20T12:00:00Z");
  for (let i = 0; i < 8; i++) {
    recordLearningOutcome(
      learning,
      { market: "Over 2.5", league: "Serie A", placedPhase: "in", odds: 2.3, stakeUnits: 1, probability: 0.6 },
      "RED"
    );
  }
  const report = runQuantMatrix1024Audit({
    totalMatches: 850,
    leaguesReadyCount: 9,
    driftScore: 0.55,
    rollingBrier: 0.245,
    learning,
  });

  assert.equal(report.totalChecks, 1024);
  assert.equal(report.passCount + report.tuneCount + report.addCount + report.removeCount, 1024);
  assert.ok(report.healthScore > 0 && report.healthScore <= 100);
  assert.ok(report.removeCount > 0);
  assert.ok(report.tuneCount > 0);
  assert.ok(report.addCount > 0);
  assert.ok(report.topRemovals.length > 0);
  assert.ok(report.topTunes.length > 0);
  assert.ok(report.topAdditions.length > 0);
});
