import test from "node:test";
import assert from "node:assert/strict";
import {
  captureClosingFromMatches,
  captureClosingOdds,
  captureEntryOdds,
  computeClv,
  computeMarketClv,
  loadClosingOdds,
  loadOddsSnapshot,
} from "./closing-line.ts";

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string) {
    return this.data.has(key) ? this.data.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, String(value));
  }
}

test("computeClv positive when entry longer than close", () => {
  const clv = computeClv(2.2, 2.0);
  assert.ok(clv !== null && clv > 0);
  assert.ok(Math.abs(clv - 0.1) < 1e-9);
});

test("captureEntryOdds keeps first snapshot only", () => {
  const s = new MemoryStorage();
  captureEntryOdds(s, "m1", { home: 2.1, draw: 3.2, away: 3.5 }, "scan");
  captureEntryOdds(s, "m1", { home: 1.9, draw: 3.4, away: 4.0 }, "scan");
  const snap = loadOddsSnapshot(s, "m1");
  assert.equal(snap?.home, 2.1);
});

test("captureClosingOdds overwrites and computeMarketClv works", () => {
  const s = new MemoryStorage();
  captureEntryOdds(s, "m1", { home: 2.2, draw: 3.2, away: 3.4 });
  captureClosingOdds(s, "m1", { home: 2.0, draw: 3.3, away: 3.6 });
  const clv = computeMarketClv(s, "m1", "1");
  assert.ok(clv !== null && clv > 0);
  const closing = loadClosingOdds(s, "m1");
  assert.equal(closing?.home, 2.0);
});

test("captureClosingFromMatches only captures verified pre-match prices near kickoff", () => {
  const s = new MemoryStorage();
  const soon = new Date(Date.now() + 5 * 60_000).toISOString();
  const later = new Date(Date.now() + 3 * 60 * 60_000).toISOString();
  const n = captureClosingFromMatches(s, [
    { id: "a", phase: "pre", kickoff: soon, odds: { home: 1.8, draw: 3.4, away: 4.5 } },
    { id: "b", phase: "pre", kickoff: later, odds: { home: 1.9, draw: 3.3, away: 4.2 } },
    { id: "c", phase: "in", kickoff: new Date(Date.now() - 5 * 60_000).toISOString(), odds: { home: 2.0, draw: 3.2, away: 3.8 } },
    { id: "d", phase: "post", kickoff: new Date(Date.now() - 2 * 60 * 60_000).toISOString(), odds: { home: 2.1, draw: 3.1, away: 3.7 } },
  ]);
  assert.equal(n, 1);
  assert.ok(loadClosingOdds(s, "a"));
  assert.equal(loadClosingOdds(s, "b"), null);
  assert.equal(loadClosingOdds(s, "c"), null);
  assert.equal(loadClosingOdds(s, "d"), null);
});
