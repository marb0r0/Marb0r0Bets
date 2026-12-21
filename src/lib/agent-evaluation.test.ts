import test from "node:test";
import assert from "node:assert/strict";
import { evaluateIndividualAgents, type AgentEvalSample } from "./agent-evaluation.ts";

function buildSamples(count: number): AgentEvalSample[] {
  const samples: AgentEvalSample[] = [];
  for (let i = 0; i < count; i += 1) {
    const outcome: 0 | 1 = i % 2 === 0 ? 1 : 0;
    const marketFairProb = outcome === 1 ? 0.56 : 0.44;
    samples.push({
      id: `eval-${i}`,
      league: i % 3 === 0 ? "Primeira Liga" : "Serie A",
      market: i % 2 === 0 ? "1X2" : "O/U 2.5",
      outcome,
      marketFairProb,
      agentProbs: {
        ag_alpha: outcome === 1 ? 0.78 : 0.22, // strong unique signal
        ag_neutral: marketFairProb, // tracks market
        ag_bad: outcome === 1 ? 0.28 : 0.72, // systematically wrong
      },
    });
  }
  return samples;
}

test("evaluateIndividualAgents rewards unique value and quarantines harmful agents", () => {
  const summary = evaluateIndividualAgents(buildSamples(60), {
    minSample: 30,
    minUniqueContribution: 0.0005,
  });
  assert.equal(summary.sampleSize, 60);
  const alpha = summary.agents.find((a) => a.agentId === "ag_alpha");
  const bad = summary.agents.find((a) => a.agentId === "ag_bad");
  assert.ok(alpha && bad);
  assert.equal(alpha!.verdict, "boost");
  assert.ok(alpha!.brierSkillScoreVsMarket > 0);
  assert.ok(alpha!.leaveOneOutDeltaBrier > 0);
  assert.ok(alpha!.recommendedWeightMultiplier > 1);
  assert.equal(alpha!.calibrationBins.length, 5);
  assert.ok(alpha!.byLeague.length === 2);
  assert.ok(alpha!.byMarket.length === 2);

  assert.equal(bad!.verdict, "prune_quarantine");
  assert.ok(bad!.brierSkillScoreVsMarket < 0);
  assert.ok(bad!.leaveOneOutDeltaBrier < 0);
  assert.ok(bad!.recommendedWeightMultiplier < 1);
});

test("evaluateIndividualAgents refuses weight changes when sample is insufficient", () => {
  const summary = evaluateIndividualAgents(buildSamples(12), { minSample: 30 });
  for (const agent of summary.agents) {
    assert.equal(agent.verdict, "insufficient_sample");
    assert.equal(agent.recommendedWeightMultiplier, 1);
  }
});
