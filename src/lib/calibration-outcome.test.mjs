import test from "node:test";
import assert from "node:assert/strict";
import { getOutcomeCalibrationMetrics, resolveMarketOutcomes } from "./calibration.ts";

test("1X2 calibration evaluates each outcome separately with Wilson uncertainty", () => {
  const records = [
    { home: 0.6, draw: 0.2, away: 0.2, result: "home" },
    { home: 0.2, draw: 0.6, away: 0.2, result: "draw" },
    { home: 0.2, draw: 0.2, away: 0.6, result: "away" },
    { home: 0.7, draw: 0.2, away: 0.1, result: "home" },
    { home: 0.1, draw: 0.2, away: 0.7, result: "away" },
    { home: 0.3, draw: 0.5, away: 0.2 },
    { home: 0.4, draw: 0.4, away: 0.2, result: "home" },
    { home: 0.2, draw: 0.3, away: 0.5, result: "invalid" },
  ];
  const metrics = getOutcomeCalibrationMetrics(records, 5);
  assert.deepEqual(metrics.map(row => row.outcome), ["home", "draw", "away"]);
  assert.ok(metrics.every(row => row.observations === 6));
  assert.equal(metrics.find(row => row.outcome === "home")?.observedRate, 3 / 6);
  assert.equal(metrics.find(row => row.outcome === "draw")?.observedRate, 1 / 6);
  assert.equal(metrics.find(row => row.outcome === "away")?.observedRate, 2 / 6);
  assert.ok(metrics.every(row => row.wilsonLower >= 0 && row.wilsonUpper <= 1));
  assert.ok(metrics.every(row => row.wilsonLower <= row.observedRate && row.observedRate <= row.wilsonUpper));
  assert.ok(metrics.every(row => Number.isFinite(row.brier) && Number.isFinite(row.logLoss)));
  assert.ok(metrics.every(row => row.eligible));
});

test("1X2 calibration marks small samples as ineligible and validates the threshold", () => {
  const metrics = getOutcomeCalibrationMetrics([
    { home: 0.5, draw: 0.3, away: 0.2, result: "home" },
    { home: 0.2, draw: 0.5, away: 0.3, result: "draw" },
  ], 3);
  assert.ok(metrics.every(row => row.observations === 2 && !row.eligible));
  assert.throws(() => getOutcomeCalibrationMetrics([], 0), RangeError);
});

test("1X2 calibration returns safe empty metrics when no forecasts are resolved", () => {
  const metrics = getOutcomeCalibrationMetrics([
    { home: 0.5, draw: 0.3, away: 0.2 },
    { home: 0.2, draw: 0.5, away: 0.3, result: "unknown" },
  ]);
  assert.ok(metrics.every(row => row.observations === 0 && row.brier === null && row.logLoss === null));
  assert.ok(metrics.every(row => row.wilsonLower === null && row.wilsonUpper === null && !row.eligible));
});

test("settling a market preserves the odds captured before kickoff", () => {
  const settled = resolveMarketOutcomes({
    "1": { probability: 0.78, odds: 1.65 },
    "X": { probability: 0.14, odds: 4.1 },
  }, 2, 0);
  assert.deepEqual(settled["1"], { probability: 0.78, outcome: true, odds: 1.65 });
  assert.deepEqual(settled["X"], { probability: 0.14, outcome: false, odds: 4.1 });
});
