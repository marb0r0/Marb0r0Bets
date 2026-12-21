import test from "node:test";
import assert from "node:assert/strict";
import { runRedTeamChallenge } from "./red-team-predictor.ts";
import { evaluateDataFreshness } from "./data-freshness.ts";
import { decomposeUncertainty } from "./epistemic-uncertainty.ts";
import { evaluateScenarioForecast } from "./scenario-forecast.ts";
import { buildCounterfactualAudit } from "./counterfactual-explainability.ts";

test("Red Team approves clean well-supported recommendation", () => {
  const verdict = runRedTeamChallenge({
    modelProb: 0.59,
    marketFairProb: 0.55,
    offeredOdds: 1.92,
    freshness: evaluateDataFreshness({
      nowIso: "2026-12-20T18:00:00Z",
      oddsUpdatedAt: "2026-12-20T17:58:00Z",
      injuriesConfirmedAt: "2026-12-20T16:00:00Z",
      lineupConfirmedAt: "2026-12-20T17:20:00Z",
      lineupConfirmed: true,
      statsUpdatedAt: "2026-12-20T10:00:00Z",
      formMatchesCount: 6,
      formSpanDays: 35,
      standingsUpdatedAt: "2026-12-20T09:00:00Z",
    }),
    uncertainty: decomposeUncertainty({
      probability: 0.59,
      modelPredictions: [0.58, 0.59, 0.6],
      sampleSize: 75,
      dataQualityScore: 0.95,
      marketDivergenceAbs: 0.04,
    }),
    scenarios: evaluateScenarioForecast(
      [
        { id: "A", label: "Onze base", weight: 0.88, probability: 0.59, confirmed: true },
        { id: "B", label: "Variação", weight: 0.12, probability: 0.56 },
      ],
      { offeredOdds: 1.92 },
    ),
    counterfactual: buildCounterfactualAudit({
      baseProb: 0.59,
      marketFairProb: 0.55,
      offeredOdds: 1.92,
      features: [
        { key: "xg", label: "xG", deltaPp: 3.5, weight: 0.8, perturbDeltaPp: 1.5 },
        { key: "form", label: "Forma", deltaPp: 2.5, weight: 0.7, perturbDeltaPp: 1.5 },
      ],
    }),
  });
  assert.equal(verdict.verdict, "approved");
  assert.equal(verdict.stakeMultiplier, 1);
  assert.equal(verdict.objections.length, 0);
});

test("Red Team rejects pick with unexplained market gap, stale data, or correlated duplication", () => {
  const verdict = runRedTeamChallenge({
    modelProb: 0.78,
    marketFairProb: 0.5,
    offeredOdds: 2.0,
    isCorrelatedDuplicate: true,
    contradictorySignals: ["xG baixo vs sequência de vitórias"],
  });
  assert.equal(verdict.verdict, "rejected");
  assert.equal(verdict.stakeMultiplier, 0);
  assert.ok(verdict.objections.some((o) => o.code === "UNEXPLAINED_MARKET_GAP"));
  assert.ok(verdict.objections.some((o) => o.code === "CORRELATED_DUPLICATION"));
  assert.ok(verdict.objections.some((o) => o.code === "CONTRADICTORY_DATA"));
});

test("Red Team reduces stake on moderate objections without critical blockers", () => {
  const verdict = runRedTeamChallenge({
    modelProb: 0.62,
    marketFairProb: 0.57,
    offeredOdds: 1.9,
    contradictorySignals: ["Eficácia de finalização acima do xG"],
    scenarios: evaluateScenarioForecast(
      [
        { id: "A", label: "Onze base", weight: 0.6, probability: 0.64 },
        { id: "B", label: "Dúvida", weight: 0.4, probability: 0.51 },
      ],
      { offeredOdds: 1.9 },
    ),
  });
  assert.equal(verdict.verdict, "reduced_stake");
  assert.ok(verdict.stakeMultiplier > 0 && verdict.stakeMultiplier < 1);
});
