import assert from "node:assert/strict";
import test from "node:test";
import { FAVOURITE_FAMILY, voiceOf, votingFamily } from "./agent-evidence.ts";
import type { AgentConsensusVote } from "./agent-types.ts";
import { decorrelateAgentVotes } from "./evolution-agents.ts";

const vote = (id: string, code: "1" | "X" | "2", family = id): AgentConsensusVote => ({ id, agent: id, family, vote: code, status: "executed", confidence: 0.6, reason: "" }) as unknown as AgentConsensusVote;

test("quem lê os mesmos dados conta como uma só voz", () => {
  assert.equal(voiceOf("standings"), voiceOf("auto-table-tier-gap"));
  assert.equal(voiceOf("auto-midtable-draw-trap"), null);
  assert.equal(votingFamily({ id: "xg-diff", family: "Modelo de golos" }), FAVOURITE_FAMILY);
  assert.equal(votingFamily({ id: "outro", family: "Tática" }), "tática");
});

test("cinco agentes dos últimos resultados não formam uma maioria sozinhos", () => {
  const same = ["weighted-form", "auto-form-momentum-slope", "auto-win-rate-asymmetry", "auto-loss-resistance-index", "auto-defensive-tightness"].map((id) => vote(id, "1"));
  const alone = decorrelateAgentVotes(same);
  assert.equal(alone.decisiveFamiliesCount, 1);
  assert.equal(alone.weightedMeetsThreshold75, false);
  const mixed = decorrelateAgentVotes([...same, vote("standings", "2"), vote("line-steam", "2"), vote("auto-formation-tempo-bias", "2")]);
  assert.equal(mixed.topOutcome, "2", "três vozes diferentes valem mais do que cinco ecos");
});
