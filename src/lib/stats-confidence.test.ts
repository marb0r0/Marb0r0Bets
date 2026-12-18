import test from "node:test";
import assert from "node:assert/strict";
import {
  computeBootstrapCI,
  computeExpectedCalibrationError,
  computeMeanZTest,
  computeRiskAdjustedRatios,
} from "./stats-confidence.ts";

test("computeBootstrapCI is deterministic and brackets the sample mean", () => {
  const data = [0.02, 0.05, -0.01, 0.04, 0.03, 0.01, 0.06, -0.02, 0.03, 0.04];
  const a = computeBootstrapCI(data, { iterations: 500, confidence: 0.95, seed: 123 });
  const b = computeBootstrapCI(data, { iterations: 500, confidence: 0.95, seed: 123 });
  assert.ok(a && b);
  assert.deepEqual(a, b);
  assert.ok(a.lower <= a.mean && a.mean <= a.upper);
  assert.equal(computeBootstrapCI([1]), null);
});

test("computeMeanZTest detects strongly positive edge and handles zero variance", () => {
  const positive = computeMeanZTest([0.04, 0.05, 0.03, 0.06, 0.04, 0.05, 0.04, 0.05]);
  assert.ok(positive);
  assert.ok(positive.zScore > 5);
  assert.ok(positive.pValue < 0.001);

  const flat = computeMeanZTest([0.02, 0.02, 0.02]);
  assert.ok(flat);
  assert.equal(flat.zScore, 0);
  assert.equal(flat.pValue, 1);
  assert.equal(computeMeanZTest([0.02]), null);
});

test("computeRiskAdjustedRatios computes finite Sharpe and Sortino ratios", () => {
  const res = computeRiskAdjustedRatios([0.1, -0.05, 0.08, 0.12, -0.02, 0.06]);
  assert.ok(res);
  assert.ok(res.sharpe > 0);
  assert.ok(res.sortino > res.sharpe);
  assert.equal(computeRiskAdjustedRatios([]), null);
});

test("computeExpectedCalibrationError returns 0 for perfect calibration and >0 otherwise", () => {
  const perfect = computeExpectedCalibrationError([
    { probability: 0.0, outcome: 0 },
    { probability: 0.0, outcome: 0 },
    { probability: 1.0, outcome: 1 },
    { probability: 1.0, outcome: 1 },
  ]);
  assert.equal(perfect, 0);

  const biased = computeExpectedCalibrationError([
    { probability: 0.9, outcome: 0 },
    { probability: 0.9, outcome: 0 },
  ]);
  assert.ok(biased !== null && biased > 0.8);
  assert.equal(computeExpectedCalibrationError([]), null);
});
