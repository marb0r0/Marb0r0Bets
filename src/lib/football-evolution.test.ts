import assert from "node:assert/strict";
import test from "node:test";
import { evaluateFootballEvolutionModel } from "./football-evolution.ts";

test("evaluateFootballEvolutionModel produz probabilidades coerentes e soma 1", () => {
  const res = evaluateFootballEvolutionModel({
    baseLambdaHome: 1.55,
    baseLambdaAway: 1.15,
    leagueAvgGoals: 2.7,
    homeShotsOnTargetPg: 5.8,
    awayShotsOnTargetPg: 3.4,
    homeFormPoints: 13,
    awayFormPoints: 5,
    eloDiff: 110,
  });

  const sum = res.probabilities.home + res.probabilities.draw + res.probabilities.away;
  assert.ok(Math.abs(sum - 1) < 0.005);
  assert.ok(res.probabilities.home > res.probabilities.away);
  assert.ok(res.probabilities.over15 >= res.probabilities.over25);
  assert.ok(res.probabilities.over25 >= res.probabilities.over35);
  assert.ok(res.lambdaHome > 1.55);
  assert.ok(res.modalScore.probability > 0);
});

test("ausências, fadiga e contexto de dérbi ajustam lambdas e aumentam incerteza", () => {
  const base = evaluateFootballEvolutionModel({
    baseLambdaHome: 1.5,
    baseLambdaAway: 1.2,
  });
  const stressed = evaluateFootballEvolutionModel({
    baseLambdaHome: 1.5,
    baseLambdaAway: 1.2,
    homeKeyAbsences: 3,
    homeRestHours: 58,
    isDerby: true,
    isCupKnockout: true,
  });

  assert.ok(stressed.lambdaHome < base.lambdaHome);
  assert.ok(stressed.uncertaintyBoost > base.uncertaintyBoost);
  assert.ok(stressed.factors.length >= 3);
  assert.ok(stressed.rho < base.rho);
});

test("temperatura > 1 reduz sobreconfiança sem inverter favorito", () => {
  const normal = evaluateFootballEvolutionModel({
    baseLambdaHome: 2.2,
    baseLambdaAway: 0.7,
    temperature: 1,
  });
  const scaled = evaluateFootballEvolutionModel({
    baseLambdaHome: 2.2,
    baseLambdaAway: 0.7,
    temperature: 1.5,
  });
  assert.ok(scaled.probabilities.home < normal.probabilities.home);
  assert.ok(scaled.probabilities.home > scaled.probabilities.away);
});
