import test from "node:test";
import assert from "node:assert/strict";
import {
  VALUE_DETECTOR_AGENT_IDS,
  calibrateVoteConfidence,
  decorrelateAgentVotes,
  isOutcomeVoter,
} from "./evolution-agents.ts";
import {
  AGENT_QUARANTINE_WEIGHT,
  recomputeAgentLearningState,
  type DailyAgentPredictionRecord,
} from "./agent-learning.ts";
import type { AgentConsensusVote } from "./agent-engine.ts";

const vote = (id: string, family: string, v: "1" | "X" | "2", confidence = 0.7): AgentConsensusVote => ({
  id, agent: id, family, status: "executed", vote: v, confidence, reason: "t",
});

test("value/stake detectors do not vote on the 1X2 outcome consensus", () => {
  const outcome = [
    vote("a1", "Modelo de golos", "1"),
    vote("b1", "Forma e contexto", "1"),
    vote("c1", "Mercados e preços", "1"),
    vote("d1", "Risco e decisão", "1"),
  ];
  const noise = [...VALUE_DETECTOR_AGENT_IDS].map((id) => vote(id, "Mercados e preços", "2", 0.9));
  const clean = decorrelateAgentVotes(outcome);
  const withValueAgents = decorrelateAgentVotes([...outcome, ...noise]);
  assert.equal(isOutcomeVoter({ id: "ev-kelly" }), false);
  assert.equal(isOutcomeVoter({ id: "hist-strength" }), true);
  assert.equal(withValueAgents.topOutcome, "1");
  assert.equal(withValueAgents.weightedConsensusPct, clean.weightedConsensusPct);
  assert.equal(withValueAgents.decisiveFamiliesCount, clean.decisiveFamiliesCount);
});

test("self-reported confidence is shrunk and draw confidence is capped", () => {
  assert.ok(calibrateVoteConfidence("1", 0.9) < 0.9);
  assert.ok(calibrateVoteConfidence("1", 0.9) <= calibrateVoteConfidence("1", 0.85) + 1e-9);
  assert.equal(calibrateVoteConfidence("X", 0.95), calibrateVoteConfidence("X", 0.4));
  assert.ok(Number.isFinite(calibrateVoteConfidence("2", Number.NaN)));
  // monotonic: more conviction never lowers the calibrated value
  assert.ok(calibrateVoteConfidence("1", 0.8) > calibrateVoteConfidence("1", 0.5));
});

function history(n: number, agentId: string, hits: number): DailyAgentPredictionRecord[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `pre:q-${agentId}-${i}`,
    date: "2026-11-20",
    phase: "pre" as const,
    matchId: `q-${agentId}-${i}`,
    match: `A vs B ${i}`,
    league: "Liga Teste",
    leagueId: "test.1",
    kickoff: "2026-11-20T18:00:00Z",
    capturedAt: "2026-11-20T12:00:00Z",
    market: "1",
    selection: "Vitória Casa",
    category: "Resultado 1X2",
    probability: 0.7,
    rawProbability: 0.7,
    odds: 1.5,
    action: "apostar" as const,
    reliabilityScore: 75,
    votes: [{ id: agentId, agent: agentId, family: "Teste", vote: "1" as const, confidence: 0.85, status: "executed" as const }],
    status: i < hits ? ("won" as const) : ("lost" as const),
    actualOutcome: i < hits ? ("1" as const) : ("2" as const),
    finalScore: i < hits ? { home: 2, away: 0 } : { home: 0, away: 2 },
    settledAt: "2026-11-20T20:00:00Z",
  })) as DailyAgentPredictionRecord[];
}

test("a short bad streak is not enough to label or quarantine an agent", () => {
  const state = recomputeAgentLearningState(history(8, "short-streak", 0), []);
  const st = state.agentStats["pre:short-streak"];
  assert.equal(st.status, "neutro");
  assert.ok(st.learnedWeight >= 0.8, `weight should move only modestly at n=8, got ${st.learnedWeight}`);
});

test("an agent that stays far worse than baseline after 40 results is quarantined", () => {
  const state = recomputeAgentLearningState(history(40, "bad-agent", 6), []);
  const st = state.agentStats["pre:bad-agent"];
  assert.equal(st.status, "penalizado");
  assert.equal(st.learnedWeight, AGENT_QUARANTINE_WEIGHT);
  // and the quarantine really removes its influence on the consensus
  const votes = [
    vote("bad-agent", "Teste", "2"),
    vote("g1", "Modelo de golos", "1"),
    vote("g2", "Forma e contexto", "1"),
    vote("g3", "Mercados e preços", "1"),
  ];
  const withQuarantine = decorrelateAgentVotes(votes, undefined, state.agentWeightsPre);
  const without = decorrelateAgentVotes(votes);
  assert.ok(withQuarantine.weightedConsensusPct > without.weightedConsensusPct);
});

test("a consistently good agent is reinforced once the sample is large enough", () => {
  const state = recomputeAgentLearningState(history(40, "good-agent", 33), []);
  const st = state.agentStats["pre:good-agent"];
  assert.equal(st.status, "reforçado");
  assert.ok(st.learnedWeight > 1.02);
});
