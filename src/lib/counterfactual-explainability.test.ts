import test from "node:test";
import assert from "node:assert/strict";
import { buildCounterfactualAudit } from "./counterfactual-explainability.ts";

test("identifies positive/negative drivers and detects action flip under small perturbation", () => {
  const report = buildCounterfactualAudit({
    baseProb: 0.55,
    marketFairProb: 0.51,
    offeredOdds: 1.92, // EV = +0.056
    minActionEv: 0.02,
    features: [
      { key: "xg", label: "xG recente", deltaPp: 4.2, weight: 0.9, perturbDeltaPp: 3.0, category: "xg" },
      { key: "form", label: "Forma casa", deltaPp: 2.0, weight: 0.7, perturbDeltaPp: 1.5, category: "form" },
      { key: "fatigue", label: "Fadiga calendário", deltaPp: -1.8, weight: 0.6, category: "fatigue" },
    ],
  });
  assert.equal(report.positiveFactors.length, 2);
  assert.equal(report.negativeFactors.length, 1);
  assert.equal(report.dominantDriver?.key, "xg");
  assert.equal(report.anySmallPerturbationFlipsAction, true);
  assert.ok(report.fragilityScore >= 60);
});

test("remains stable when strong edge survives counterfactual perturbation", () => {
  const report = buildCounterfactualAudit({
    baseProb: 0.66,
    marketFairProb: 0.55,
    offeredOdds: 1.85,
    minActionEv: 0.02,
    features: [
      { key: "xg", label: "xG época", deltaPp: 4.0, weight: 0.8, perturbDeltaPp: 2.5, category: "xg" },
      { key: "tactics", label: "Matchup tático", deltaPp: 3.0, weight: 0.6, perturbDeltaPp: 2.0, category: "tactics" },
      { key: "absences", label: "Ausências rival", deltaPp: 3.5, weight: 0.7, perturbDeltaPp: 2.0, category: "absences" },
    ],
  });
  assert.equal(report.anySmallPerturbationFlipsAction, false);
  assert.ok(report.fragilityScore < 25);
});
