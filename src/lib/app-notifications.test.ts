import test from "node:test";
import assert from "node:assert/strict";
import {
  claimNotifyKey,
  isNotifyEnabled,
  setNotifyEnabled,
  NOTIFY_PREF_KEY,
  NOTIFY_DEDUP_KEY,
} from "./app-notifications.ts";

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string) {
    return this.data.has(key) ? this.data.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, String(value));
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
}

test("setNotifyEnabled and isNotifyEnabled round-trip", () => {
  const storage = new MemoryStorage() as unknown as Storage;
  setNotifyEnabled(true, storage);
  assert.equal(storage.getItem(NOTIFY_PREF_KEY), "1");
  // without Notification API in node, isNotifyEnabled stays false
  assert.equal(isNotifyEnabled(storage), false);
  setNotifyEnabled(false, storage);
  assert.equal(storage.getItem(NOTIFY_PREF_KEY), "0");
});

test("claimNotifyKey deduplicates within TTL", () => {
  const storage = new MemoryStorage() as unknown as Storage;
  assert.equal(claimNotifyKey("tip:m1:1", storage), true);
  assert.equal(claimNotifyKey("tip:m1:1", storage), false);
  assert.equal(claimNotifyKey("tip:m2:X", storage), true);
  const raw = storage.getItem(NOTIFY_DEDUP_KEY);
  assert.ok(raw && raw.includes("tip:m1:1"));
});
