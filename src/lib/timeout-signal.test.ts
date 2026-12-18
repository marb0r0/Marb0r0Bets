import test from "node:test";
import assert from "node:assert/strict";
import { safeStorageSetItem, timeoutSignal } from "./timeout-signal.ts";

test("timeoutSignal returns an AbortSignal or undefined safely", () => {
  const sig = timeoutSignal(250);
  if (sig !== undefined) {
    assert.equal(typeof sig.aborted, "boolean");
  }
});

test("safeStorageSetItem writes values and handles QuotaExceededError without throwing", () => {
  const okMap = new Map<string, string>();
  const okStorage = {
    getItem: (k: string) => okMap.get(k) ?? null,
    setItem: (k: string, v: string) => { okMap.set(k, v); },
    removeItem: (k: string) => { okMap.delete(k); },
  } as unknown as Storage;
  assert.equal(safeStorageSetItem(okStorage, "k", "v"), true);
  assert.equal(okMap.get("k"), "v");

  const fullStorage = {
    getItem: () => null,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
    removeItem: () => undefined,
  } as unknown as Storage;
  assert.equal(safeStorageSetItem(fullStorage, "k", "v"), false);
});
