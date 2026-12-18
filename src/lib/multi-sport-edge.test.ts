import test from "node:test";
import assert from "node:assert/strict";
import {
  adjustMultiSportForRest,
  cs2SeriesProbFromMapProb,
  evaluateMultiSportValueGate,
  normalCdf,
  spreadToWinProbability,
  tennisMatchProbFromSetProb,
} from "./multi-sport-edge.ts";

test("normalCdf is centered at 0.5 and monotonic", () => {
  assert.ok(Math.abs(normalCdf(0) - 0.5) < 1e-6);
  assert.ok(normalCdf(1.96) > 0.97 && normalCdf(1.96) < 0.98);
  assert.ok(normalCdf(-1.96) < 0.03 && normalCdf(-1.96) > 0.02);
});

test("spreadToWinProbability maps negative home spread to >50% favorite", () => {
  assert.ok(Math.abs(spreadToWinProbability(0, "basketball") - 0.5) < 1e-6);
  assert.ok(spreadToWinProbability(-6.5, "basketball") > 0.68);
  assert.ok(spreadToWinProbability(+6.5, "basketball") < 0.32);
  assert.ok(spreadToWinProbability(-1.5, "hockey") > 0.8);
});

test("tennisMatchProbFromSetProb applies exact Markov amplification for BO3/BO5", () => {
  assert.equal(tennisMatchProbFromSetProb(0.5, 3), 0.5);
  assert.equal(tennisMatchProbFromSetProb(0.5, 5), 0.5);
  const bo3 = tennisMatchProbFromSetProb(0.65, 3);
  const bo5 = tennisMatchProbFromSetProb(0.65, 5);
  assert.ok(bo3 > 0.7 && bo3 < 0.75);
  assert.ok(bo5 > bo3);
});

test("cs2SeriesProbFromMapProb dampens BO1 volatility vs BO3", () => {
  const bo1 = cs2SeriesProbFromMapProb(0.7, "BO1");
  const bo3 = cs2SeriesProbFromMapProb(0.7, "BO3");
  assert.ok(bo1 < 0.7);
  assert.ok(bo3 > 0.75);
});

test("adjustMultiSportForRest penalizes back-to-back and heavy tennis matches", () => {
  const nbaB2b = adjustMultiSportForRest({
    homeWinProb: 0.55,
    sport: "basketball",
    homeRestDays: 2,
    awayRestDays: 0,
    awayBackToBackRoad: true,
  });
  assert.ok(nbaB2b.adjustedHomeProb > 0.58);
  assert.ok(nbaB2b.deltaHomePp > 3);

  const tennis = adjustMultiSportForRest({
    homeWinProb: 0.6,
    sport: "tennis",
    homeRestDays: null,
    awayRestDays: null,
    homeHeavyPreviousMatch: true,
  });
  assert.ok(tennis.adjustedHomeProb < 0.6);
});

test("evaluateMultiSportValueGate enforces variance thresholds and quorum", () => {
  const pass = evaluateMultiSportValueGate("basketball", 0.6, 1.85, {
    marketFairProb: 0.54,
    familyQuorum: 4,
  });
  assert.equal(pass.verdict, "apostar");

  const lowQuorum = evaluateMultiSportValueGate("basketball", 0.6, 1.85, {
    marketFairProb: 0.54,
    familyQuorum: 2,
  });
  assert.equal(lowQuorum.verdict, "stake_reduzido");

  const mmaTight = evaluateMultiSportValueGate("mma", 0.55, 1.9, {
    marketFairProb: 0.52,
    familyQuorum: 5,
  });
  assert.equal(mmaTight.verdict, "evitar");

  const diverged = evaluateMultiSportValueGate("basketball", 0.78, 1.9, {
    marketFairProb: 0.52,
    familyQuorum: 5,
  });
  assert.equal(diverged.verdict, "evitar");
});
