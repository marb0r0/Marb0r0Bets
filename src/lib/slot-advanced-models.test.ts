import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeSlotMarkovChain,
  computeHybridBonusModel,
  evaluateBayesianHmmAnomaly,
  runFastSlotMonteCarlo,
} from "./slot-advanced-models.ts";

test("Nível 2: computeHybridBonusModel segments Bonus Buy and reacts to hit_frequency", () => {
  const highHitNoBuy = computeHybridBonusModel({
    volatility: "High",
    hitFrequencyPct: 36,
    hasBonusBuy: false,
    rtpPct: 96.5,
    maxWinMultiplier: 3000,
  });
  const lowHitWithBuy = computeHybridBonusModel({
    volatility: "High",
    hitFrequencyPct: 16,
    hasBonusBuy: true,
    rtpPct: 94.5,
    maxWinMultiplier: 20000,
  });

  assert.equal(highHitNoBuy.segment, "Padrão (sem Bonus Buy)");
  assert.equal(lowHitWithBuy.segment, "Bonus Buy");
  assert.equal(highHitNoBuy.usedHitFrequency, true);
  assert.ok(highHitNoBuy.probabilityPerSpin > lowHitWithBuy.probabilityPerSpin);
  assert.ok(highHitNoBuy.expectedSpins < lowHitWithBuy.expectedSpins);
});

test("Cadeia de Markov: fundamental matrix yields exact monotonic quantiles and stationary sum = 100%", () => {
  const m = analyzeSlotMarkovChain({
    bonusProbPerSpin: 1 / 200,
    hitFrequencyPct: 28,
    respinContinueProb: 0.25,
    retriggerProb: 0.12,
  });

  assert.ok(m.expectedSpinsToBonus > 150 && m.expectedSpinsToBonus < 260);
  assert.ok(m.stdDevSpinsToBonus > 100);
  assert.ok(m.quantiles.p25 < m.quantiles.median);
  assert.ok(m.quantiles.median < m.quantiles.p75);
  assert.ok(m.quantiles.p75 < m.quantiles.p90);

  const sumPct =
    m.stationaryDistribution.basePct +
    m.stationaryDistribution.respinPct +
    m.stationaryDistribution.bonusEntryPct +
    m.stationaryDistribution.retriggerPct;
  assert.ok(Math.abs(sumPct - 100) < 0.05, `stationary sum ${sumPct} != 100`);
});

test("Monte Carlo determinístico valida cadeia de Markov e gera IC 95% de Wilson reproduzível", () => {
  const markov = analyzeSlotMarkovChain({
    bonusProbPerSpin: 1 / 150,
    hitFrequencyPct: 30,
  });
  const runA = runFastSlotMonteCarlo({ markov, spins: 40_000, seed: "test-seed" });
  const runB = runFastSlotMonteCarlo({ markov, spins: 40_000, seed: "test-seed" });

  assert.deepEqual(runA.bonusesHit, runB.bonusesHit);
  assert.equal(runA.seed, runB.seed);
  assert.ok(runA.wilson95RateLow < runA.observedRate && runA.observedRate < runA.wilson95RateHigh);
  assert.ok(runA.markovDeltaPct !== null && Math.abs(runA.markovDeltaPct) < 25);
});

test("Nível 3: evaluateBayesianHmmAnomaly distinguishes insufficient, consistent RNG, and strong anomaly", () => {
  const small = evaluateBayesianHmmAnomaly({ baseProbPerSpin: 1 / 200, spins: 10, bonuses: 2 });
  assert.equal(small.verdict, "amostra_insuficiente");

  const normal = evaluateBayesianHmmAnomaly({ baseProbPerSpin: 1 / 200, spins: 600, bonuses: 3 });
  assert.equal(normal.verdict, "consistente_rng");
  assert.ok(normal.posteriorProbs.baselineIid > 0.65);

  const anomalous = evaluateBayesianHmmAnomaly({ baseProbPerSpin: 1 / 200, spins: 1000, bonuses: 14 });
  assert.equal(anomalous.verdict, "anomalia_estatistica");
  assert.ok(anomalous.bayesFactorAltVsNull >= 10);
  assert.ok(anomalous.posteriorProbs.higherRate > 0.8);

  const seq = new Array<0 | 1>(400).fill(0);
  seq[50] = 1;
  seq[220] = 1;
  const fromSeq = evaluateBayesianHmmAnomaly({
    baseProbPerSpin: 1 / 200,
    spins: 400,
    bonuses: 2,
    spinSequence: seq,
  });
  assert.equal(fromSeq.verdict, "consistente_rng");
});
