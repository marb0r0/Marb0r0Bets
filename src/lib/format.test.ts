import test from "node:test";
import assert from "node:assert/strict";
import { formatDateTimePt, formatEuro, formatOdds, formatPercent, formatSignedEuro } from "./format.ts";
import { estimateStorageUsageBytes, readJsonStorage, removeStorageKey, writeJsonStorage } from "./storage-adapter.ts";

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear() { map.clear(); },
    getItem(k: string) { return map.get(k) ?? null; },
    key(i: number) { return Array.from(map.keys())[i] ?? null; },
    removeItem(k: string) { map.delete(k); },
    setItem(k: string, v: string) { map.set(k, v); },
  };
}

test("pt-PT format helpers handle valid and non-finite inputs safely", () => {
  assert.match(formatEuro(12.5), /12,50/);
  assert.equal(formatEuro(Number.NaN), "0,00 €");
  assert.match(formatSignedEuro(5), /^\+/);
  assert.match(formatPercent(0.256), /25,6/);
  assert.equal(formatOdds(1.85), "1,85");
  assert.equal(formatOdds(0), "—");
  assert.equal(formatDateTimePt("invalid"), "—");
  assert.notEqual(formatDateTimePt("2026-12-18T18:00:00Z"), "—");
});

test("storage-adapter handles read, write, corrupt JSON, removal, and usage estimation", () => {
  const storage = makeMemoryStorage();
  assert.equal(writeJsonStorage("k1", { ok: true }, storage), true);
  assert.deepEqual(readJsonStorage("k1", { ok: false }, storage), { ok: true });
  storage.setItem("bad", "{broken");
  assert.deepEqual(readJsonStorage("bad", { fallback: 1 }, storage), { fallback: 1 });
  assert.ok(estimateStorageUsageBytes(storage) > 0);
  assert.equal(removeStorageKey("k1", storage), true);
  assert.equal(readJsonStorage("k1", null, storage), null);
});
