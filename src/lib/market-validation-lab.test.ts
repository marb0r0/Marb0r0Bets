import test from "node:test";
import assert from "node:assert/strict";
import {
  computeBootstrapCI,
  pairedBootstrapLossTest,
  runMarketValidationLab,
  type MarketValidationSample,
} from "./market-validation-lab.ts";

function makeSyntheticSamples(count: number, ensembleEdge = 0.08): MarketValidationSample[] {
  const samples: MarketValidationSample[] = [];
  const start = Date.parse("2026-01-01T15:00:00Z");
  const leagues = ["Primeira Liga", "Premier League", "Serie A"];
  const markets = ["1X2", "O/U 2.5"];
  const oddsCycle = [1.5, 1.85, 2.3, 3.25];

  for (let i = 0; i < count; i += 1) {
    // Deterministic alternating true probability pattern so outcomes are reproducible
    const trueProb = i % 2 === 0 ? 0.68 : 0.34;
    const outcome: 0 | 1 = i % 10 < (i % 2 === 0 ? 7 : 3) ? 1 : 0;
    const prevProb = i % 2 === 0 ? 0.52 : 0.48;
    const marketProb = i % 2 === 0 ? 0.6 : 0.42;
    const ensProb = i % 2 === 0
      ? Math.min(0.92, marketProb + ensembleEdge)
      : Math.max(0.08, marketProb - ensembleEdge);
    const poissonProb = i % 2 === 0 ? 0.63 : 0.39;
    const odds = oddsCycle[i % oddsCycle.length];

    samples.push({
      id: `s-${i}`,
      kickoffAt: new Date(start + i * 86_400_000).toISOString(),
      league: leagues[i % leagues.length],
      market: markets[i % markets.length],
      odds,
      outcome: outcome === 1 && trueProb > 0 ? 1 : 0,
      probs: {
        market_fair: marketProb,
        poisson_dc: poissonProb,
        ensemble: ensProb,
        previous_version: prevProb,
      },
    });
  }
  return samples;
}

test("computeBootstrapCI returns reproducible interval containing the mean", () => {
  const values = [0.1, 0.2, 0.22, 0.18, 0.31, 0.15, 0.25, 0.19];
  const ci1 = computeBootstrapCI(values, { iterations: 300, seed: 99 });
  const ci2 = computeBootstrapCI(values, { iterations: 300, seed: 99 });
  assert.deepEqual(ci1, ci2);
  assert.ok(ci1.low <= ci1.mean && ci1.mean <= ci1.high);
});

test("pairedBootstrapLossTest detects significant improvement when loss drops sharply", () => {
  const candidate = Array.from({ length: 80 }, (_, i) => 0.12 + (i % 5) * 0.01);
  const baseline = Array.from({ length: 80 }, (_, i) => 0.24 + (i % 5) * 0.01);
  const result = pairedBootstrapLossTest("ensemble", "previous_version", "brier", candidate, baseline, {
    iterations: 400,
    seed: 7,
  });
  assert.equal(result.significantImprovement, true);
  assert.equal(result.significantDegradation, false);
  assert.ok(result.meanDelta < 0);
  assert.ok(result.pValueTwoSided < 0.05);
});

test("runMarketValidationLab compares all 4 references and refuses promotion on small sample", () => {
  const small = makeSyntheticSamples(40, 0.08);
  const report = runMarketValidationLab(small, {
    bootstrapIterations: 200,
    minPromotionSample: 150,
    windowCount: 4,
  });
  assert.equal(report.sampleSize, 40);
  assert.ok(report.references.market_fair);
  assert.ok(report.references.poisson_dc);
  assert.ok(report.references.ensemble);
  assert.ok(report.references.previous_version);
  assert.equal(report.windows.length, 4);
  assert.equal(report.byLeague.length, 3);
  assert.equal(report.byMarket.length, 2);
  assert.equal(report.byOddsBand.length, 4);
  assert.equal(report.promotion.checks.sufficientSample, false);
  assert.equal(report.promotion.decision, "hold");
});

test("runMarketValidationLab promotes strong verified candidate and rejects degraded candidate", () => {
  const strong = makeSyntheticSamples(180, 0.08);
  const promoteReport = runMarketValidationLab(strong, {
    bootstrapIterations: 250,
    minPromotionSample: 150,
    windowCount: 4,
  });
  assert.equal(promoteReport.promotion.checks.sufficientSample, true);
  assert.equal(promoteReport.promotion.checks.beatsPreviousSignificantly, true);
  assert.equal(promoteReport.promotion.checks.doesNotTrailMarketSignificantly, true);
  assert.equal(promoteReport.promotion.checks.beatsPreviousInMajorityOfWindows, true);

  // Build clearly worse ensemble vs previous_version
  const degraded = strong.map((s) => ({
    ...s,
    probs: {
      ...s.probs,
      ensemble: s.outcome === 1 ? 0.15 : 0.85,
      previous_version: s.outcome === 1 ? 0.72 : 0.28,
    },
  }));
  const rejectReport = runMarketValidationLab(degraded, {
    bootstrapIterations: 250,
    minPromotionSample: 150,
  });
  assert.equal(rejectReport.promotion.decision, "reject");
  assert.equal(rejectReport.tests.ensembleVsPreviousBrier.significantDegradation, true);
});
