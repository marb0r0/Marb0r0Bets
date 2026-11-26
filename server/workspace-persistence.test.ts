import test from "node:test";
import assert from "node:assert/strict";
import { persistWorkspace } from "./workspace-persistence.ts";

function merge(current, incoming) {
  return { entries: [...(current.entries || []), incoming.entry] };
}

test("optimistic persistence preserves both concurrent writes", async () => {
  let state = { payload: { entries: [] }, revision: 0 };
  let reads = 0;
  let releaseFirstReads;
  const firstReads = new Promise((resolve) => { releaseFirstReads = resolve; });

  const repository = {
    async read() {
      const snapshot = state ? structuredClone(state) : null;
      reads += 1;
      if (reads === 2) releaseFirstReads();
      if (reads <= 2) await firstReads;
      return snapshot;
    },
    async insertIfAbsent(payload) {
      if (state) return false;
      state = { payload: structuredClone(payload), revision: 1 };
      return true;
    },
    async compareAndSwap(revision, payload) {
      if (!state || state.revision !== Number(revision)) return false;
      state = { payload: structuredClone(payload), revision: state.revision + 1 };
      return true;
    },
  };

  const [a, b] = await Promise.all([
    persistWorkspace(repository, { entry: "writer-a" }, merge),
    persistWorkspace(repository, { entry: "writer-b" }, merge),
  ]);

  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.deepEqual(new Set(state.payload.entries), new Set(["writer-a", "writer-b"]));
  assert.equal(state.revision, 2);
});

test("retries when another writer creates the initial row", async () => {
  let state = null;
  let reads = 0;
  const repository = {
    async read() {
      reads += 1;
      if (reads === 1) return null;
      return structuredClone(state);
    },
    async insertIfAbsent(payload) {
      if (state) return false;
      state = { payload: { entries: ["other-writer"] }, revision: 1 };
      return false;
    },
    async compareAndSwap(revision, payload) {
      if (state.revision !== Number(revision)) return false;
      state = { payload: structuredClone(payload), revision: state.revision + 1 };
      return true;
    },
  };

  const result = await persistWorkspace(repository, { entry: "this-writer" }, merge);
  assert.equal(result.ok, true);
  assert.deepEqual(state.payload.entries, ["other-writer", "this-writer"]);
  assert.equal(state.revision, 2);
});

test("returns a conflict after the bounded retry budget", async () => {
  let reads = 0;
  let unsafeFallbackCalled = false;
  const repository = {
    async read() { reads += 1; return { payload: {}, revision: 7 }; },
    async insertIfAbsent() { return false; },
    async compareAndSwap() { return false; },
    async forceWrite() { unsafeFallbackCalled = true; return true; },
  };

  const result = await persistWorkspace(repository, { entry: "lost" }, merge, 3);
  assert.deepEqual(result, { ok: false, conflict: true });
  assert.equal(reads, 3);
  assert.equal(unsafeFallbackCalled, false);
});
