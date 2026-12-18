import test from "node:test";
import assert from "node:assert/strict";
import { scoreMatrix, calculateMarketProbabilities } from "./football.ts";
import {
  auditMarketCoherence,
  computeAdaptiveEnsemble,
  computeBetclicEdgeSummary,
  computeBrierSkillScore,
  computeDutchingPlan,
  evaluateQuarterAsianHandicap,
  normalizedTripleEntropy,
  totalVariationDistance,
} from "./forecast-ensemble.ts";

test("normalizedTripleEntropy bounds uniform vs deterministic distributions", () => {
  const uniform = normalizedTripleEntropy({ home: 1 / 3, draw: 1 / 3, away: 1 / 3 });
  const sharp = normalizedTripleEntropy({ home: 0.96, draw: 0.03, away: 0.01 });
  assert.ok(uniform > 0.99 && uniform <= 1);
  assert.ok(sharp < 0.25);
});

test("totalVariationDistance satisfies identity and symmetry", () => {
  const a = { home: 0.5, draw: 0.25, away: 0.25 };
  const b = { home: 0.35, draw: 0.3, away: 0.35 };
  assert.equal(totalVariationDistance(a, a), 0);
  assert.ok(Math.abs(totalVariationDistance(a, b) - totalVariationDistance(b, a)) < 1e-12);
  assert.ok(Math.abs(totalVariationDistance(a, b) - 0.15) < 1e-12);
});

test("computeAdaptiveEnsemble applies BSS & sample weighting and flags extreme divergence", () => {
  const converged = computeAdaptiveEnsemble([
    { id: "model", probabilities: { home: 0.52, draw: 0.26, away: 0.22 }, baseWeight: 1, brierSkillScore: 0.08, sampleSize: 40 },
    { id: "shin", probabilities: { home: 0.5, draw: 0.27, away: 0.23 }, baseWeight: 1, sampleSize: 100 },
  ]);
  assert.equal(converged.vetoReason, null);
  assert.ok(converged.probabilities.home > 0.5 && converged.probabilities.home < 0.52);

  const diverged = computeAdaptiveEnsemble([
    { id: "model", probabilities: { home: 0.72, draw: 0.15, away: 0.13 }, baseWeight: 1 },
    { id: "shin", probabilities: { home: 0.45, draw: 0.28, away: 0.27 }, baseWeight: 1 },
  ]);
  assert.ok(diverged.vetoReason !== null);
  assert.ok(diverged.disagreementTvd > 0.2);
});

test("evaluateQuarterAsianHandicap computes exact probabilities summing to 1 and fair EV", () => {
  const matrix = scoreMatrix(1.65, 1.05, -0.1);
  const res = evaluateQuarterAsianHandicap(matrix, "home", -0.75, 2.05);
  const sum = res.winPct + res.halfWinPct + res.pushPct + res.halfLossPct + res.lossPct;
  assert.ok(Math.abs(sum - 1) < 0.002);
  assert.ok(res.halfWinPct > 0.1);
  assert.ok(res.fairOdds !== null && res.fairOdds > 1);
  const atFair = evaluateQuarterAsianHandicap(matrix, "home", -0.75, res.fairOdds!);
  assert.ok(Math.abs(atFair.expectedValue) < 0.01);

  const dnb = evaluateQuarterAsianHandicap(matrix, "home", 0, 1.7);
  assert.ok(dnb.pushPct > 0.15);
  assert.equal(dnb.halfWinPct, 0);
  assert.equal(dnb.halfLossPct, 0);
});

test("computeBrierSkillScore returns positive BSS when model outperforms baseline", () => {
  const out = computeBrierSkillScore([
    { probabilities: { home: 0.85, draw: 0.1, away: 0.05 }, outcome: "home" },
    { probabilities: { home: 0.1, draw: 0.15, away: 0.75 }, outcome: "away" },
    { probabilities: { home: 0.25, draw: 0.55, away: 0.2 }, outcome: "draw" },
  ]);
  assert.ok(out.bss !== null && out.bss > 0.5);
  assert.equal(out.count, 3);
});

test("computeDutchingPlan splits stakes proportionally for equal payout", () => {
  const plan = computeDutchingPlan(
    [
      { id: "1-0", label: "1-0", odds: 6.5, probability: 0.18 },
      { id: "2-0", label: "2-0", odds: 8.0, probability: 0.14 },
    ],
    100
  );
  assert.ok(Math.abs(plan.stakes[0].stake + plan.stakes[1].stake - 100) <= 0.02);
  assert.ok(Math.abs(plan.stakes[0].potentialReturn - plan.stakes[1].potentialReturn) < 1);
  assert.ok(plan.expectedValue !== null && plan.expectedValue > 0);
});

test("auditMarketCoherence validates all 56+ markets derived from Dixon-Coles matrix", () => {
  const markets = calculateMarketProbabilities(scoreMatrix(1.75, 1.15, -0.1));
  assert.ok(markets.length >= 56, `expected >= 56 markets, got ${markets.length}`);
  const report = auditMarketCoherence(markets);
  assert.equal(report.coherent, true, report.violations.join("; "));
  assert.ok(report.checkedCount >= 12);
});

test("computeBetclicEdgeSummary recommends DNB protection when draw probability is high", () => {
  const highDraw = computeBetclicEdgeSummary(
    { home: 0.42, draw: 0.34, away: 0.24 },
    "home",
    2.65
  );
  assert.equal(highDraw.recommendedLine, "DNB");

  const lowEdge = computeBetclicEdgeSummary(
    { home: 0.5, draw: 0.26, away: 0.24 },
    "home",
    1.95
  );
  assert.equal(lowEdge.recommendedLine, "EVITAR");
});
