import assert from "node:assert/strict";
import test from "node:test";
import {
  applyQualityGate,
  computeWeightedConsensus,
  familyDiversityScore,
  normalizeTriple,
  refineEngineConsensusPct,
  reliabilityFromScore,
  shrinkProbability,
  totalVariation,
  type AgentVote,
} from "./agent-quality.ts";

test("normalizeTriple falls back to uniform on zeros", () => {
  const t = normalizeTriple({ home: 0, draw: 0, away: 0 });
  assert.ok(Math.abs(t.home - 1 / 3) < 1e-9);
});

test("totalVariation is symmetric and zero for identical", () => {
  const a = { home: 0.5, draw: 0.3, away: 0.2 };
  assert.equal(totalVariation(a, a), 0);
  const b = { home: 0.2, draw: 0.3, away: 0.5 };
  assert.ok(Math.abs(totalVariation(a, b) - totalVariation(b, a)) < 1e-12);
});

test("computeWeightedConsensus rejects fewer than minVotes", () => {
  const votes: AgentVote[] = [
    { agentId: "a", side: "home", confidence: 0.9, reliability: 0.8 },
    { agentId: "b", side: "home", confidence: 0.8, reliability: 0.7 },
  ];
  const c = computeWeightedConsensus(votes, { minVotes: 3 });
  assert.equal(c.side, null);
  assert.equal(c.strong, false);
  assert.equal(c.fractured, true);
});

test("anti-herding reduces weight when one family dominates", () => {
  const herded: AgentVote[] = [
    { agentId: "1", family: "forma", side: "home", confidence: 0.9, reliability: 0.8 },
    { agentId: "2", family: "forma", side: "home", confidence: 0.9, reliability: 0.8 },
    { agentId: "3", family: "forma", side: "home", confidence: 0.9, reliability: 0.8 },
    { agentId: "4", family: "forma", side: "home", confidence: 0.9, reliability: 0.8 },
    { agentId: "5", family: "mercado", side: "away", confidence: 0.9, reliability: 0.8 },
  ];
  const diverse: AgentVote[] = [
    { agentId: "1", family: "forma", side: "home", confidence: 0.9, reliability: 0.8 },
    { agentId: "2", family: "mercado", side: "home", confidence: 0.9, reliability: 0.8 },
    { agentId: "3", family: "golos", side: "home", confidence: 0.9, reliability: 0.8 },
    { agentId: "4", family: "historico", side: "home", confidence: 0.9, reliability: 0.8 },
    { agentId: "5", family: "tatica", side: "away", confidence: 0.5, reliability: 0.5 },
  ];
  const h = computeWeightedConsensus(herded);
  const d = computeWeightedConsensus(diverse);
  assert.ok(d.diversityScore > h.diversityScore);
  // diverse home should more easily be strong when margin clear
  assert.ok(d.consensusPct >= h.consensusPct - 0.05);
});

test("strong consensus requires margin and diversity", () => {
  const votes: AgentVote[] = [
    { agentId: "1", family: "forma", side: "home", confidence: 0.95, reliability: 0.9 },
    { agentId: "2", family: "mercado", side: "home", confidence: 0.9, reliability: 0.85 },
    { agentId: "3", family: "golos", side: "home", confidence: 0.88, reliability: 0.8 },
    { agentId: "4", family: "historico", side: "home", confidence: 0.85, reliability: 0.8 },
    { agentId: "5", family: "tatica", side: "draw", confidence: 0.4, reliability: 0.4 },
  ];
  const c = computeWeightedConsensus(votes, { strongThreshold: 0.65 });
  assert.equal(c.side, "home");
  assert.ok(c.consensusPct >= 0.65);
  assert.ok(c.diversityScore > 0.28);
});

test("refineEngineConsensusPct maps 1/X/2 and ignores neutro", () => {
  const c = refineEngineConsensusPct([
    { id: "a", family: "forma", vote: "1", confidence: 0.9 },
    { id: "b", family: "mercado", vote: "1", confidence: 0.8 },
    { id: "c", family: "golos", vote: "1", confidence: 0.7 },
    { id: "d", family: "tatica", vote: "neutro", confidence: 0.5 },
  ]);
  assert.equal(c.side, "home");
  assert.ok(c.rawVotes === 3 || c.weightedVotes > 0);
});

test("shrinkProbability pulls toward market on small samples", () => {
  const shrunk = shrinkProbability(0.8, 0.5, 2);
  const full = shrinkProbability(0.8, 0.5, 40);
  assert.ok(shrunk < 0.8);
  assert.ok(full > shrunk);
});

test("quality gate blocks low residual edge", () => {
  const r = applyQualityGate({
    probability: 0.52,
    marketFairProb: 0.5,
    edge: 0.02,
    expectedValue: 0.01,
    consensusPct: 0.8,
    historicalMatches: 30,
  });
  assert.equal(r.pass, false);
});

test("quality gate blocks supervisor abstain", () => {
  const r = applyQualityGate({
    probability: 0.7,
    marketFairProb: 0.5,
    edge: 0.2,
    expectedValue: 0.1,
    consensusPct: 0.9,
    historicalMatches: 40,
    supervisorDecision: "abster",
  });
  assert.equal(r.pass, false);
});

test("quality gate passes strong edge with consensus", () => {
  const r = applyQualityGate({
    probability: 0.68,
    marketFairProb: 0.5,
    edge: 0.18,
    expectedValue: 0.12,
    consensusPct: 0.8,
    historicalMatches: 30,
    consensusStrong: true,
  });
  assert.equal(r.pass, true);
  assert.ok(r.adjustedProbability > 0);
});

test("reliabilityFromScore stays in 0–1 and rises with sample", () => {
  const low = reliabilityFromScore({ observations: 3, accuracy: 0.6 });
  const high = reliabilityFromScore({ observations: 50, accuracy: 0.55, brier: 0.18 });
  assert.ok(low >= 0 && low <= 1);
  assert.ok(high >= 0 && high <= 1);
  assert.ok(high > low);
});

test("familyDiversityScore is 0 for empty and higher when spread", () => {
  assert.equal(familyDiversityScore([]), 0);
  const mono = familyDiversityScore([
    { agentId: "1", family: "a", side: "home" },
    { agentId: "2", family: "a", side: "home" },
  ]);
  const multi = familyDiversityScore([
    { agentId: "1", family: "a", side: "home" },
    { agentId: "2", family: "b", side: "home" },
    { agentId: "3", family: "c", side: "away" },
  ]);
  assert.ok(multi > mono);
});
