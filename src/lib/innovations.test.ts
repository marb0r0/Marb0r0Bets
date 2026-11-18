import test from "node:test";
import assert from "node:assert/strict";
import { INNOVATION_PILLARS, PROGNOSTIC_INNOVATIONS } from "./innovations.ts";

test("prognostic innovation catalog has exactly 100 unique ideas across 10 pillars", () => {
  assert.equal(INNOVATION_PILLARS.length, 10);
  assert.equal(PROGNOSTIC_INNOVATIONS.length, 100);

  const ids = new Set(PROGNOSTIC_INNOVATIONS.map((x) => x.id));
  assert.equal(ids.size, 100);
  for (let i = 1; i <= 100; i++) {
    assert.ok(ids.has(i), `Missing innovation id ${i}`);
  }

  for (const pillar of INNOVATION_PILLARS) {
    const count = PROGNOSTIC_INNOVATIONS.filter((x) => x.pillar === pillar).length;
    assert.equal(count, 10, `Expected 10 ideas in pillar "${pillar}", found ${count}`);
  }

  for (const item of PROGNOSTIC_INNOVATIONS) {
    assert.ok(item.title.trim().length >= 8);
    assert.ok(item.detail.trim().length >= 15);
    assert.ok(item.status === "Implementada" || item.status === "Em evolução");
  }
});
