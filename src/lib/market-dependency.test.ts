import test from "node:test";
import assert from "node:assert/strict";
import {
  buildScoreMatrix,
  computeMarketPairDependency,
  deduplicateCorrelatedSignals,
  evaluateSameMatchCombination,
} from "./market-dependency.ts";

test("score matrix captures positive correlation between Over 2.5 and BTTS Yes", () => {
  const m = buildScoreMatrix(1.6, 1.3, { rho: -0.06 });
  const dep = computeMarketPairDependency(m, "O2.5", "BTTS_YES");
  assert.ok(dep.correlation > 0.45);
  assert.ok(dep.lift > 1.2);
  assert.ok(dep.jointProb > dep.independentProb);
  assert.equal(dep.relationship, "strong_positive");
});

test("detects mutually exclusive combination (1 and 2)", () => {
  const m = buildScoreMatrix(1.5, 1.2);
  const combo = evaluateSameMatchCombination(m, ["1", "2"]);
  assert.equal(combo.mutuallyExclusive, true);
  assert.equal(combo.exactJointProb, 0);
  assert.equal(combo.fairComboOdds, null);
  assert.ok(combo.warning?.includes("exclusivos"));
});

test("evaluateSameMatchCombination computes true joint prob higher than naive independent product for O2.5+BTTS", () => {
  const m = buildScoreMatrix(1.5, 1.4);
  const combo = evaluateSameMatchCombination(m, ["O2.5", "BTTS_YES"]);
  assert.equal(combo.mutuallyExclusive, false);
  assert.ok(combo.exactJointProb > combo.naiveIndependentProb);
  assert.ok(combo.correlationRatio > 1.2);
});

test("deduplicateCorrelatedSignals keeps strongest edge and suppresses correlated duplicate", () => {
  const m = buildScoreMatrix(1.6, 1.4);
  const report = deduplicateCorrelatedSignals(m, [
    { matchId: "m1", market: "O2.5", modelProb: 0.62, odds: 1.9, edge: 0.178 },
    { matchId: "m1", market: "BTTS_YES", modelProb: 0.6, odds: 1.82, edge: 0.092 },
    { matchId: "m2", market: "1", modelProb: 0.58, odds: 1.95, edge: 0.131 },
  ]);
  assert.equal(report.kept.length, 2);
  assert.equal(report.suppressed.length, 1);
  assert.equal(report.suppressed[0].signal.market, "BTTS_YES");
  assert.equal(report.suppressed[0].correlatedWith, "O2.5");
});
