import test from "node:test";
import assert from "node:assert/strict";
import {
  computeClv,
  computeStakePct,
  decideStake,
  gradeColorClass,
  gradeLabel,
  gradeOpportunity,
  summarizeClv,
} from "./tipster-engine.ts";

test("computeClv and summarizeClv calculate closing value accurately", () => {
  const pos = computeClv(2.2, 2.0);
  assert.ok(pos !== null && Math.abs(pos - 0.1) < 1e-6);
  assert.equal(computeClv(2.0, null), null);

  const summary = summarizeClv([
    { betId: "b1", matchId: "m1", market: "1", selection: "Casa", capturedOdds: 2.2, closingOdds: 2.0, clv: 0.1, capturedAt: "2026-01-01" },
    { betId: "b2", matchId: "m2", market: "1", selection: "Casa", capturedOdds: 1.9, closingOdds: 2.0, clv: -0.05, capturedAt: "2026-01-02" },
  ]);
  assert.equal(summary.observations, 2);
  assert.ok(summary.averageClv !== null && Math.abs(summary.averageClv - 0.025) < 1e-6);
  assert.equal(summary.positiveClvRate, 0.5);
});

test("gradeOpportunity, computeStakePct, and decideStake enforce risk gates", () => {
  const good = gradeOpportunity({
    probability: 0.62,
    odds: 2.0,
    edge: 0.12,
    expectedValue: 0.24,
    consensusPct: 0.85,
    historicalMatches: 60,
    confidence: "Alta",
  });
  assert.ok(["A+", "A", "B", "C"].includes(good.grade));
  assert.ok(gradeLabel(good.grade).length > 0);
  assert.ok(gradeColorClass(good.grade).length > 0);

  const stake = computeStakePct(0.62, 2.0);
  assert.ok(stake >= 0 && stake <= 0.02);

  const zeroBank = decideStake(good, { bankroll: 0, dailyStaked: 0, openExposure: 0 });
  assert.equal(zeroBank.allowed, false);
  assert.equal(zeroBank.stakeAmount, 0);
});
