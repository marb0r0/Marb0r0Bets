import test from "node:test";
import assert from "node:assert/strict";
import { getForecastCalibrationBins } from "./calibration.ts";

test("overconfidence is flagged only when confidence exceeds the 95% accuracy interval", () => {
  const records = Array.from({ length: 20 }, () => ({
    home: 0.9, draw: 0.05, away: 0.05, result: "away"
  }));
  const [bin] = getForecastCalibrationBins(records, 5, 20);
  assert.equal(bin.count, 20);
  assert.equal(bin.meanConfidence, 0.9);
  assert.equal(bin.accuracy, 0);
  assert.ok(bin.accuracyLower <= bin.accuracy);
  assert.ok(bin.accuracyUpper < bin.meanConfidence);
  assert.equal(bin.eligible, true);
  assert.equal(bin.overconfident, true);
});

test("a visible confidence gap is not called overconfidence when uncertainty remains high", () => {
  const records = Array.from({ length: 20 }, (_, index) => ({
    home: 0.6, draw: 0.2, away: 0.2, result: index < 10 ? "home" : "draw"
  }));
  const [bin] = getForecastCalibrationBins(records, 5, 20);
  assert.equal(bin.accuracy, 0.5);
  assert.ok(bin.confidenceGap > 0);
  assert.ok(bin.accuracyUpper > bin.meanConfidence);
  assert.equal(bin.overconfident, false);
});

test("small calibration bins remain ineligible and never trigger an alert", () => {
  const records = Array.from({ length: 5 }, () => ({
    home: 0.95, draw: 0.03, away: 0.02, result: "away"
  }));
  const [bin] = getForecastCalibrationBins(records, 5, 20);
  assert.equal(bin.eligible, false);
  assert.equal(bin.overconfident, false);
});

test("calibration bins validate minimum sample and ignore unresolved or invalid outcomes", () => {
  assert.throws(() => getForecastCalibrationBins([], 5, 0), RangeError);
  const bins = getForecastCalibrationBins([
    { home: 0.9, draw: 0.05, away: 0.05 },
    { home: 0.9, draw: 0.05, away: 0.05, result: "invalid" }
  ], 5, 1);
  assert.deepEqual(bins, []);
});
