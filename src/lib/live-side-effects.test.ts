import test from "node:test";
import assert from "node:assert/strict";
import { runClosingCaptureTick } from "./live-side-effects.ts";
import { loadClosingOdds } from "./closing-line.ts";

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string) {
    return this.data.has(key) ? this.data.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, String(value));
  }
}

test("runClosingCaptureTick captures live matches", () => {
  const s = new MemoryStorage() as unknown as Storage;
  const n = runClosingCaptureTick(s, [
    {
      id: "m1",
      phase: "in",
      odds: { home: 1.9, draw: 3.4, away: 4.0 },
    },
    {
      id: "m2",
      phase: "pre",
      kickoff: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
      odds: { home: 2.1, draw: 3.2, away: 3.5 },
    },
  ]);
  assert.equal(n, 1);
  assert.ok(loadClosingOdds(s, "m1"));
  assert.equal(loadClosingOdds(s, "m2"), null);
});

test("runClosingCaptureTick no-op without storage", () => {
  assert.equal(runClosingCaptureTick(null, [{ id: "x", phase: "in" }]), 0);
});
