import test from "node:test";
import assert from "node:assert/strict";
import {
  applyQualityGate,
  reliabilityFromScore,
  buildFamilyReliabilityMap,
  computeWeightedConsensus,
  engineVotesToAgentVotes,
  applyDynamicReliabilityToVotes,
  shrinkProbability,
  QUALITY_GATE_THRESHOLDS,
} from "./agent-quality.ts";

test("reliabilityFromScore is conservative with small samples", () => {
  assert.ok(reliabilityFromScore({ observations: 0 }) < 0.45);
  assert.ok(reliabilityFromScore({ observations: 4 }) < 0.45);
  assert.ok(reliabilityFromScore({ observations: 8 }) < 0.55);
});

test("reliabilityFromScore rewards good accuracy and low Brier", () => {
  const weak = reliabilityFromScore({ observations: 40, accuracy: 0.35, brier: 0.32 });
  const strong = reliabilityFromScore({ observations: 40, accuracy: 0.55, brier: 0.2 });
  assert.ok(strong > weak);
  assert.ok(strong > 0.55);
  assert.ok(weak < 0.55);
});

test("buildFamilyReliabilityMap falls back to defaults for thin samples", () => {
  const map = buildFamilyReliabilityMap({
    mercado: { observations: 3, accuracy: 0.9, brier: 0.1 },
    forma: { observations: 25, accuracy: 0.52, brier: 0.22 },
  });
  assert.ok(map["mercado"] !== undefined);
  assert.ok(map["forma"] > map["mercado"] || map["forma"] >= 0.45);
});

test("applyQualityGate rejects supervisor abster and low edge", () => {
  const abster = applyQualityGate({
    probability: 0.7,
    marketFairProb: 0.5,
    edge: 0.2,
    expectedValue: 0.1,
    consensusPct: 0.8,
    historicalMatches: 40,
    supervisorDecision: "abster",
  });
  assert.equal(abster.pass, false);

  const lowEdge = applyQualityGate({
    probability: 0.52,
    marketFairProb: 0.5,
    edge: 0.02,
    expectedValue: 0.01,
    consensusPct: 0.7,
    historicalMatches: 40,
  });
  assert.equal(lowEdge.pass, false);
});

test("applyQualityGate rejects thin historical sample (<30)", () => {
  const thin = applyQualityGate({
    probability: 0.68,
    marketFairProb: 0.55,
    edge: 0.13,
    expectedValue: 0.12,
    consensusPct: 0.78,
    historicalMatches: 18,
  });
  assert.equal(thin.pass, false);
  assert.ok(thin.cautions.some((c) => c.includes("amostra insuficiente") || c.includes("< 30")));
});

test("applyQualityGate rejects low expected value", () => {
  const lowEv = applyQualityGate({
    probability: 0.62,
    marketFairProb: 0.55,
    edge: 0.07,
    expectedValue: 0.01,
    consensusPct: 0.7,
    historicalMatches: 40,
  });
  assert.equal(lowEv.pass, false);
  assert.ok(lowEv.cautions.some((c) => c.includes("EV") || c.includes("valor esperado")));
});

test("applyQualityGate passes solid historical edge and adds sample reason", () => {
  const ok = applyQualityGate({
    probability: 0.68,
    marketFairProb: 0.55,
    edge: 0.13,
    expectedValue: 0.12,
    consensusPct: 0.78,
    historicalMatches: 42,
  });
  assert.equal(ok.pass, true);
  assert.ok(ok.reasons.some((r) => r.includes("Amostra histórica sólida")));
  assert.ok(ok.reasons.some((r) => r.includes("EV")));
  assert.ok(ok.adjustedProbability <= 0.68);
});

test("QUALITY_GATE_THRESHOLDS match forecast docs", () => {
  assert.equal(QUALITY_GATE_THRESHOLDS.minHistoricalMatches, 30);
  assert.equal(QUALITY_GATE_THRESHOLDS.minEdge, 0.04);
  assert.equal(QUALITY_GATE_THRESHOLDS.minExpectedValue, 0.02);
});

test("shrinkProbability pulls model toward market with thin history", () => {
  const thin = shrinkProbability(0.8, 0.5, 5);
  const thick = shrinkProbability(0.8, 0.5, 40);
  assert.ok(thin < thick);
  assert.ok(thin > 0.5);
});

test("dynamic reliability changes consensus weights", () => {
  const votes = [
    { id: "a1", family: "forma", vote: "1" as const, confidence: 0.8 },
    { id: "a2", family: "forma", vote: "1" as const, confidence: 0.7 },
    { id: "a3", family: "mercado", vote: "2" as const, confidence: 0.75 },
    { id: "a4", family: "modelo", vote: "1" as const, confidence: 0.65 },
  ];
  const scores = {
    forma: { observations: 50, accuracy: 0.58, brier: 0.19 },
    mercado: { observations: 50, accuracy: 0.4, brier: 0.28 },
    modelo: { observations: 50, accuracy: 0.5, brier: 0.23 },
  };
  const agentVotes = applyDynamicReliabilityToVotes(votes, scores);
  const consensus = computeWeightedConsensus(agentVotes);
  assert.equal(consensus.side, "home");
  assert.ok(consensus.consensusPct > 0.5);
});

test("engineVotesToAgentVotes skips neutro", () => {
  const votes = engineVotesToAgentVotes([
    { vote: "1", family: "forma", confidence: 0.7 },
    { vote: "neutro", family: "risco" },
  ]);
  assert.equal(votes.length, 1);
  assert.equal(votes[0].side, "home");
});

test("applyQualityGate rejects raw EV when residual EV after shrinkage is below threshold", () => {
  // Raw model=0.62 vs market=0.54 at odd=1.655 gives raw EV = +2.61% (>= 2%),
  // but with n=30 (< fullSample=35) shrinkage pulls probability to 0.6149 => residual EV = +1.76% (< 2%)
  const shrunk = applyQualityGate({
    probability: 0.62,
    marketFairProb: 0.54,
    edge: 0.08,
    expectedValue: 0.62 * 1.655 - 1,
    odds: 1.655,
    consensusPct: 0.72,
    historicalMatches: 30,
  });
  assert.equal(shrunk.pass, false);
  assert.ok(shrunk.residualExpectedValue !== undefined);
  assert.ok(shrunk.residualExpectedValue < QUALITY_GATE_THRESHOLDS.minExpectedValue);
  assert.ok(shrunk.cautions.some((c) => c.includes("após shrinkage")));
});

test("applyQualityGate honors explicit thresholds override for non-tipster profiles", () => {
  const relaxed = applyQualityGate({
    probability: 0.6,
    marketFairProb: 0.53,
    edge: 0.07,
    expectedValue: 0.11,
    odds: 1.85,
    consensusPct: 0.7,
    historicalMatches: 18,
    thresholds: {
      minHistoricalMatches: 12,
      minEdge: 0.03,
      minExpectedValue: 0.015,
    },
  });
  assert.equal(relaxed.pass, true);
  assert.ok(relaxed.residualExpectedValue !== undefined && relaxed.residualExpectedValue >= 0.015);
});

