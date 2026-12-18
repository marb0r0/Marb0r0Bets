import test from "node:test";
import assert from "node:assert/strict";
import {
  defaultDiscipline,
  isPaused,
  loadDiscipline,
  pauseForDrawdown,
  registerTipResult,
  saveDiscipline,
} from "./tipster-rules.ts";

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
  };
}

test("tipster-rules preserves remote updatedAt and enforces drawdown/loss pauses", () => {
  const storage = makeMemoryStorage();
  const base = defaultDiscipline();
  const remoteStamp = "2026-12-01T10:00:00.000Z";
  saveDiscipline(storage, { ...base, updatedAt: remoteStamp }, { preserveUpdatedAt: true });
  assert.equal(loadDiscipline(storage).updatedAt, remoteStamp);

  const paused = pauseForDrawdown(storage, 0.09);
  assert.equal(isPaused(paused), true);

  // Fresh storage: consecutive losses increment and trigger cooldown at threshold.
  const storage2 = makeMemoryStorage();
  registerTipResult(storage2, false);
  registerTipResult(storage2, false);
  const afterThree = registerTipResult(storage2, false);
  assert.equal(afterThree.consecutiveLosses, 3);
  assert.equal(registerTipResult(storage2, true).consecutiveLosses, 0);
});
