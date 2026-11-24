import test from "node:test";
import assert from "node:assert/strict";
import { pushStateToServer } from "./server-sync.ts";

class MemoryStorage implements Storage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return Array.from(this.values.keys())[index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, String(value)); }
}

test("workspace sync retries a transient server error and succeeds", async () => {
  const originalFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = (async () => {
    attempts++;
    return new Response(null, { status: attempts === 1 ? 503 : 200 });
  }) as typeof fetch;

  try {
    const synced = await pushStateToServer(new MemoryStorage());
    assert.equal(synced, true);
    assert.equal(attempts, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("workspace sync does not retry authentication or validation errors", async () => {
  const originalFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = (async () => {
    attempts++;
    return new Response(null, { status: 401 });
  }) as typeof fetch;

  try {
    const synced = await pushStateToServer(new MemoryStorage());
    assert.equal(synced, false);
    assert.equal(attempts, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("workspace sync retries a temporary network failure", async () => {
  const originalFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = (async () => {
    attempts++;
    if (attempts === 1) throw new TypeError("temporary network failure");
    return new Response(null, { status: 200 });
  }) as typeof fetch;

  try {
    const synced = await pushStateToServer(new MemoryStorage());
    assert.equal(synced, true);
    assert.equal(attempts, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
