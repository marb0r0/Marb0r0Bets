import test from "node:test";
import assert from "node:assert/strict";
import {
  buildFamilyReliabilityMap,
  loadFamilyStats,
  mergeFamilyStats,
  recordFamilyOutcome,
} from "./agent-family-stats.ts";

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
  };
}

test("agent-family-stats records outcomes and merges choosing higher observations", () => {
  const storage = makeMemoryStorage();
  recordFamilyOutcome(storage, "xg", 0.7, true);
  recordFamilyOutcome(storage, "xg", 0.6, true);
  const local = loadFamilyStats(storage);
  assert.equal(local.xg.observations, 2);
  assert.equal(local.xg.hits, 2);

  const merged = mergeFamilyStats(local, {
    xg: { family: "xg", observations: 5, hits: 4, brierSum: 0.75, updatedAt: "2026-12-18T10:00:00Z" },
    form: { family: "form", observations: 1, hits: 0, brierSum: 0.36, updatedAt: "2026-12-18T10:00:00Z" },
  });
  assert.equal(merged.xg.observations, 5);
  assert.equal(merged.form.observations, 1);

  const reliability = buildFamilyReliabilityMap(storage);
  assert.equal(typeof reliability, "object");
});
