import test from "node:test";
import assert from "node:assert/strict";
import { evaluateScenarioForecast } from "./scenario-forecast.ts";

test("detects fragile pick when unconfirmed striker absence drops edge below breakeven", () => {
  const report = evaluateScenarioForecast(
    [
      { id: "A", label: "Onze habitual", weight: 0.5, probability: 0.52 },
      { id: "B", label: "Ausência do avançado", weight: 0.3, probability: 0.43 },
      { id: "C", label: "Rotação de titulares", weight: 0.2, probability: 0.36 },
    ],
    { offeredOdds: 2.05 },
  );
  assert.ok(report.expectedProb > 0.45 && report.expectedProb < 0.48);
  assert.ok(report.spread >= 0.159);
  assert.equal(report.fragilePick, true);
  assert.equal(report.edgeSurvivalRate, 0.5);
  assert.ok((report.worstCaseEv ?? 0) < 0);
});

test("approves robust scenario set when confirmed lineup dominates", () => {
  const report = evaluateScenarioForecast(
    [
      { id: "A", label: "Onze confirmado", weight: 0.92, probability: 0.62, confirmed: true },
      { id: "B", label: "Alteração última hora", weight: 0.08, probability: 0.56 },
    ],
    { offeredOdds: 1.85 },
  );
  assert.equal(report.fragilePick, false);
  assert.equal(report.blockRecommendation, false);
  assert.equal(report.edgeSurvivalRate, 1);
  assert.ok(report.sensitivityIndex <= 0.25);
});
