import assert from "node:assert/strict";
import test from "node:test";
import {
  captureEntryOdds,
  computeClv,
  loadOddsSnapshot,
  saveOddsSnapshot,
} from "./closing-line.ts";

function mem() {
  const store: Record<string, string> = {};
  return {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
  };
}

test("computeClv returns null for invalid odds", () => {
  assert.equal(computeClv(1, 2), null);
  assert.equal(computeClv(2, 1), null);
  assert.equal(computeClv(Number.NaN, 2), null);
});

test("computeClv positive when entry better than close", () => {
  const clv = computeClv(2.1, 1.9);
  assert.ok(clv !== null && clv > 0);
});

test("computeClv negative when closing moves against", () => {
  const clv = computeClv(1.8, 2.0);
  assert.ok(clv !== null && clv < 0);
});

test("captureEntryOdds skips invalid books", () => {
  const s = mem();
  captureEntryOdds(s, "m1", { home: 1, draw: 3, away: 4 });
  assert.equal(loadOddsSnapshot(s, "m1"), null);
});

test("captureEntryOdds stores and replaces by matchId", () => {
  const s = mem();
  captureEntryOdds(s, "m1", { home: 2.0, draw: 3.2, away: 3.8 }, "scan");
  captureEntryOdds(s, "m1", { home: 1.95, draw: 3.3, away: 4.0 }, "scan");
  const snap = loadOddsSnapshot(s, "m1");
  assert.ok(snap);
  assert.equal(snap!.home, 1.95);
});

test("saveOddsSnapshot tolerates corrupt store", () => {
  const s = mem();
  s.setItem("marb0ro-bets:odds-snapshots:v1", "{bad");
  // should not throw
  saveOddsSnapshot(s, {
    matchId: "x",
    capturedAt: new Date().toISOString(),
    home: 2,
    draw: 3,
    away: 4,
  });
  const snap = loadOddsSnapshot(s, "x");
  assert.ok(snap === null || snap.matchId === "x");
});
