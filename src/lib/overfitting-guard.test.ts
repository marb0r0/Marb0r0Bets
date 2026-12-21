import test from "node:test";
import assert from "node:assert/strict";
import { detectOverfittingAndRollback } from "./overfitting-guard.ts";

test("blocks automatic weight updates on insufficient sample", () => {
  const res = detectOverfittingAndRollback({
    sampleSize: 18,
    trainBrier: 0.19,
    testBrier: 0.2,
  });
  assert.equal(res.flags.insufficientSample, true);
  assert.equal(res.allowWeightUpdate, false);
  assert.equal(res.shouldRollback, false);
});

test("detects period flip, train/test gap, and single-league over-specialization", () => {
  const res = detectOverfittingAndRollback({
    sampleSize: 120,
    trainBrier: 0.16,
    testBrier: 0.21,
    trainLogLoss: 0.5,
    testLogLoss: 0.62,
    windowDeltas: [
      { label: "W1", deltaVsBaseline: -0.015, sampleSize: 40 },
      { label: "W2", deltaVsBaseline: 0.018, sampleSize: 40 },
    ],
    leagueDeltas: [
      { league: "Primeira Liga", deltaVsBaseline: -0.025, sampleSize: 40 },
      { league: "Serie A", deltaVsBaseline: 0.01, sampleSize: 40 },
      { league: "La Liga", deltaVsBaseline: 0.008, sampleSize: 40 },
    ],
    complexBrier: 0.209,
    simpleBrier: 0.21,
  });
  assert.equal(res.flags.trainTestGapExceeded, true);
  assert.equal(res.flags.periodFlipDetected, true);
  assert.equal(res.flags.singleLeagueConcentration, true);
  assert.equal(res.dominantLeague, "Primeira Liga");
  assert.equal(res.flags.complexityNotJustified, true);
  assert.equal(res.preferSimpleModel, true);
  assert.equal(res.allowWeightUpdate, false);
  assert.equal(res.riskLevel, "critical");
});

test("recommends automatic rollback on statistically sustained degradation", () => {
  const res = detectOverfittingAndRollback({
    sampleSize: 100,
    trainBrier: 0.2,
    testBrier: 0.21,
    windowDeltas: [
      { label: "W1", deltaVsBaseline: -0.005, sampleSize: 30 },
      { label: "W2", deltaVsBaseline: 0.012, sampleSize: 35 },
      { label: "W3", deltaVsBaseline: 0.014, sampleSize: 35 },
    ],
    pairedDegradationPValue: 0.012,
    meanDeltaVsPrevious: 0.011,
  });
  assert.equal(res.flags.sustainedDegradation, true);
  assert.equal(res.shouldRollback, true);
  assert.equal(res.allowWeightUpdate, false);
});

test("allows update when generalization is clean and complex model justifies cost", () => {
  const res = detectOverfittingAndRollback({
    sampleSize: 140,
    trainBrier: 0.19,
    testBrier: 0.195,
    windowDeltas: [
      { label: "W1", deltaVsBaseline: -0.008, sampleSize: 70 },
      { label: "W2", deltaVsBaseline: -0.006, sampleSize: 70 },
    ],
    leagueDeltas: [
      { league: "Primeira Liga", deltaVsBaseline: -0.007, sampleSize: 50 },
      { league: "Premier League", deltaVsBaseline: -0.005, sampleSize: 50 },
    ],
    complexBrier: 0.19,
    simpleBrier: 0.205,
  });
  assert.equal(res.riskLevel, "low");
  assert.equal(res.allowWeightUpdate, true);
  assert.equal(res.shouldRollback, false);
  assert.equal(res.preferSimpleModel, false);
});
