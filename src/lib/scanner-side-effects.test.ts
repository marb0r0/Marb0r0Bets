import test from "node:test";
import assert from "node:assert/strict";
import {
  notifyScannerActionable,
  notifyScannerStrongConsensus,
  runScannerClosingTick,
} from "./scanner-side-effects.ts";

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear() { map.clear(); },
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => { map.delete(k); },
    setItem: (k: string, v: string) => { map.set(k, v); },
  };
}

test("scanner-side-effects handles empty storage and runs closing tick safely", () => {
  assert.equal(runScannerClosingTick(null, []), 0);
  assert.equal(notifyScannerActionable(null, []), 0);
  assert.equal(notifyScannerStrongConsensus(null, []), 0);

  const storage = makeMemoryStorage();
  const soonIso = new Date(Date.now() + 10 * 60_000).toISOString();
  const count = runScannerClosingTick(storage, [
    { id: "m1", phase: "pre", kickoff: soonIso, odds: { home: 2.1, draw: 3.3, away: 3.5 } },
  ]);
  assert.ok(count >= 0);
  assert.equal(
    notifyScannerStrongConsensus(storage, [
      { match: "A vs B", selection: "Casa", consensusPct: 0.5, matchId: "m1" },
    ]),
    0
  );
});
