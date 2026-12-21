import test from "node:test";
import assert from "node:assert/strict";
import { decomposeUncertainty } from "./epistemic-uncertainty.ts";

test("distinguishes high aleatoric uncertainty on well-known balanced match", () => {
  const res = decomposeUncertainty({
    probability: 0.5,
    modelPredictions: [0.49, 0.5, 0.51, 0.5],
    sampleSize: 90,
    dataQualityScore: 0.96,
    currentSeasonMatches: 22,
    marketDivergenceAbs: 0.02,
  });
  assert.ok(res.aleatoricUncertainty > 0.98);
  assert.ok(res.epistemicUncertainty < 0.15);
  assert.equal(res.dominantSource, "aleatoric");
  assert.equal(res.blockRecommendation, false);
  assert.ok(res.stakeMultiplier > 0.9);
});

test("blocks recommendation when epistemic uncertainty is critical (newly promoted, scarce data, model disagreement)", () => {
  const res = decomposeUncertainty({
    probability: 0.72,
    modelPredictions: [0.42, 0.85, 0.55, 0.89],
    sampleSize: 6,
    dataQualityScore: 0.35,
    isNewlyPromotedOrNovel: true,
    currentSeasonMatches: 2,
    marketDivergenceAbs: 0.24,
  });
  assert.equal(res.dominantSource, "epistemic");
  assert.equal(res.blockRecommendation, true);
  assert.equal(res.confidenceMultiplier, 0);
  assert.equal(res.stakeMultiplier, 0);
  assert.equal(res.level, "critical");
});
