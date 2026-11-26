import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateBinaryForecastMetrics,
  computeMultiSportCalibrationAdjustment,
  deVigTwoWayOdds,
  evaluateMultiSportValidation,
  isMultiSportRecommendationEligible,
  isValidMultiSportForecast,
  type MultiSportForecastRecord,
} from "./multi-sport-calibration.ts";
import { evaluateMultiSportEvent, type MultiSportEvent } from "./multi-sport.ts";

function sample(index: number, result: "home" | "away" = "home"): MultiSportForecastRecord {
  return {
    id: `event-${index}`,
    sport: "basketball",
    competition: "NBA",
    eventId: String(index),
    kickoff: "2026-12-01T20:00:00.000Z",
    forecastAt: "2026-12-01T18:00:00.000Z",
    modelVersion: "basketball-baseline-v1",
    sampleRole: "out_of_sample",
    probabilityHome: 0.7,
    probabilityAway: 0.3,
    marketProbabilityHome: 0.5,
    result,
  };
}

test("accepts only pre-event, normalized, out-of-sample forecast snapshots", () => {
  assert.equal(isValidMultiSportForecast(sample(1)), true);
  assert.equal(isValidMultiSportForecast({ ...sample(2), forecastAt: "2026-12-02T00:00:00Z" }), false);
  assert.equal(isValidMultiSportForecast({ ...sample(3), sampleRole: "training" }), false);
  assert.equal(isValidMultiSportForecast({ ...sample(4), probabilityAway: 0.4 }), false);
});

test("removes two-way bookmaker margin and rejects invalid prices", () => {
  const fair = deVigTwoWayOdds(1.8, 2.1);
  assert.ok(fair);
  assert.ok(Math.abs(fair.home + fair.away - 1) < 1e-12);
  assert.ok(fair.overround > 1);
  assert.equal(deVigTwoWayOdds(1, 2), null);
  assert.equal(deVigTwoWayOdds(1.01, 1.01), null);
});

test("calculates binary Brier and log-loss on settled forecasts", () => {
  const records = [sample(1, "home"), sample(2, "away")];
  const metrics = calculateBinaryForecastMetrics(records);
  assert.equal(metrics.observations, 2);
  assert.ok(metrics.brier !== null && metrics.brier > 0);
  assert.ok(metrics.logLoss !== null && metrics.logLoss > 0);
});

test("does not mark a model eligible with a small sample", () => {
  const report = evaluateMultiSportValidation(
    Array.from({ length: 20 }, (_, index) => sample(index, index < 14 ? "home" : "away"))
  );
  assert.equal(report[0].eligible, false);
  assert.match(report[0].reason, /Amostra insuficiente/);
});

test("requires the model to beat the margin-free market on both proper scores", () => {
  const records = Array.from({ length: 100 }, (_, index) =>
    sample(index, index < 70 ? "home" : "away")
  );
  const report = evaluateMultiSportValidation(records);
  assert.equal(report.length, 1);
  assert.equal(report[0].eligible, true);
  assert.equal(isMultiSportRecommendationEligible(report[0], 0.7, 0.5, 1.7), true);
  assert.equal(isMultiSportRecommendationEligible(report[0], 0.55, 0.5, 1.7), false);
  assert.equal(isMultiSportRecommendationEligible({ ...report[0], eligible: false }, 0.7, 0.5, 1.7), false);
});

test("does not compare model and market on different event samples", () => {
  const records = Array.from({ length: 100 }, (_, index) => ({
    ...sample(index, index < 70 ? "home" : "away"),
    marketProbabilityHome: index < 50 ? 0.5 : null,
  }));
  const report = evaluateMultiSportValidation(records);
  assert.equal(report[0].eligible, false);
  assert.equal(report[0].market.observations, 50);
});

test("computes empirical calibration shrinkage when multi-sport favorites are overconfident", () => {
  const overconfident = Array.from({ length: 16 }, (_, idx) => ({
    ...sample(idx, idx < 6 ? "home" : "away"), // 37.5% win rate vs 70% predicted
    probabilityHome: 0.72,
    probabilityAway: 0.28,
  }));
  const adj = computeMultiSportCalibrationAdjustment(overconfident, "basketball");
  assert.equal(adj.calibrationApplied, true);
  assert.ok(adj.shrinkageTowardCenter >= 0.08 && adj.shrinkageTowardCenter <= 0.28);

  const event: MultiSportEvent = {
    id: "nba-cal-1",
    sport: "basketball",
    competition: "NBA",
    home: "Celtics",
    away: "Heat",
    start: "2026-12-20T23:00:00.000Z",
    phase: "pre",
    detail: "Scheduled",
    homeScore: null,
    awayScore: null,
    homeGamesPlayed: 25,
    awayGamesPlayed: 25,
    homeWinPct: 0.76,
    awayWinPct: 0.44,
    odds: {
      provider: "Op",
      details: null,
      overUnder: null,
      homeOdds: 1.45,
      awayOdds: 2.8,
      fairHome: 0.659,
      fairAway: 0.341,
      overround: 1.046,
    },
  };
  const baseEval = evaluateMultiSportEvent(event);
  const shrunkEval = evaluateMultiSportEvent(event, { calibrationAdjustment: adj });
  assert.ok(baseEval?.modelProbHome && shrunkEval?.modelProbHome);
  assert.ok(shrunkEval.modelProbHome! < baseEval.modelProbHome!);
  assert.match(shrunkEval.basis, /Calibração basketball/);
});

