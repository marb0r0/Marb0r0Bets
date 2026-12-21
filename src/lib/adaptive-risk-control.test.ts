import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAdaptiveRisk, simulateDrawdown } from "./adaptive-risk-control.ts";

test("caps stake conservatively using fractional Kelly and exposure limits", () => {
  const res = evaluateAdaptiveRisk({
    bankroll: 1000,
    modelProb: 0.6,
    odds: 1.9,
    league: "Primeira Liga",
    market: "1X2",
    matchId: "m1",
    uncertaintyMultiplier: 0.8,
    openExposures: [
      { id: "e1", matchId: "m2", league: "Primeira Liga", market: "1X2", stake: 32 },
    ],
  });
  assert.equal(res.allowed, true);
  assert.equal(res.suspended, false);
  // League cap is 40€ (4%), 32€ already open -> remaining 8€
  assert.ok(res.recommendedStakeEuro <= 8);
  assert.ok(res.recommendedStakeEuro > 0);
});

test("suspends strategy automatically on statistically relevant degradation or deep drawdown", () => {
  const res = evaluateAdaptiveRisk({
    bankroll: 1000,
    modelProb: 0.62,
    odds: 1.9,
    league: "Serie A",
    market: "O/U 2.5",
    matchId: "m9",
    openExposures: [],
    strategyStats: {
      sampleSize: 60,
      roi: -0.11,
      currentDrawdownPct: 0.14,
      degradationPValue: 0.02,
    },
  });
  assert.equal(res.allowed, false);
  assert.equal(res.suspended, true);
  assert.equal(res.recommendedStakeEuro, 0);
});

test("simulateDrawdown is deterministic and produces coherent quantiles", () => {
  const sim1 = simulateDrawdown({
    initialBankroll: 1000,
    winProb: 0.56,
    odds: 1.9,
    stakePct: 0.02,
    horizonBets: 120,
    runs: 300,
    seed: 777,
  });
  const sim2 = simulateDrawdown({
    initialBankroll: 1000,
    winProb: 0.56,
    odds: 1.9,
    stakePct: 0.02,
    horizonBets: 120,
    runs: 300,
    seed: 777,
  });
  assert.deepEqual(sim1, sim2);
  assert.ok(sim1.p05FinalBankroll <= sim1.medianFinalBankroll);
  assert.ok(sim1.medianMaxDrawdownPct <= sim1.p95MaxDrawdownPct);
  assert.ok(sim1.ruinProbability >= 0 && sim1.ruinProbability <= 1);
});
