import test from "node:test";
import assert from "node:assert/strict";
import {
  AGENT_COUNT,
  AGENT_PHASES,
  AGENT_REGISTRY,
  auditAgentCatalog,
  agentsForPhase,
} from "./agents.ts";

test("agent catalogue contains 120 uniquely identified capabilities across eight phases", () => {
  const audit = auditAgentCatalog();
  assert.equal(AGENT_COUNT, 120);
  assert.equal(audit.total, 120);
  assert.equal(audit.phaseCount, 8);
  assert.equal(audit.phasesWithExpectedCount, true);
  assert.deepEqual(audit.duplicateIds, []);
  for (const phase of AGENT_PHASES) {
    assert.equal(agentsForPhase(phase.id).length, 15, phase.id);
  }
});

test("catalogue names describe individual roles rather than repeating the family label", () => {
  const audit = auditAgentCatalog();
  assert.deepEqual(audit.familyLabelsUsedAsAgentNames, []);
  assert.equal(new Set(AGENT_REGISTRY.map((agent) => agent.name)).size, AGENT_COUNT);
});

test("catalogued capabilities are not misrepresented as independently implemented runtime agents", () => {
  const audit = auditAgentCatalog();
  assert.deepEqual(audit.statusCounts, { catalogued: 120 });
  assert.ok(AGENT_REGISTRY.every((agent) => agent.status === "catalogued"));
});
