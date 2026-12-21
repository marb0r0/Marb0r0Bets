import test from "node:test";
import assert from "node:assert/strict";
import { persistWorkspace, revisionEtag, sameWorkspace, type WorkspaceRepository } from "./workspace-persistence.ts";

type TestPayload = { entries?: string[] };
type TestInput = { entry: string };
type TestState = { payload: TestPayload; revision: number };

function merge(current: TestPayload, incoming: TestInput): TestPayload {
  return { entries: [...(current.entries || []), incoming.entry] };
}

test("optimistic persistence preserves both concurrent writes", async () => {
  let state: TestState | null = { payload: { entries: [] }, revision: 0 };
  let reads = 0;
  let releaseFirstReads: (() => void) | null = null;
  const firstReads = new Promise<void>((resolve) => {
    releaseFirstReads = resolve;
  });

  const repository: WorkspaceRepository<TestPayload> = {
    async read() {
      const snapshot = state ? structuredClone(state) : null;
      reads += 1;
      if (reads === 2 && releaseFirstReads) releaseFirstReads();
      if (reads <= 2) await firstReads;
      return snapshot;
    },
    async insertIfAbsent(payload: TestPayload) {
      if (state) return false;
      state = { payload: structuredClone(payload), revision: 1 };
      return true;
    },
    async compareAndSwap(revision: number | string, payload: TestPayload) {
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
  assert.ok(state);
  assert.deepEqual(new Set(state.payload.entries), new Set(["writer-a", "writer-b"]));
  assert.equal(state.revision, 2);
});

test("retries when another writer creates the initial row", async () => {
  let state: TestState | null = null;
  let reads = 0;
  const repository: WorkspaceRepository<TestPayload> = {
    async read() {
      reads += 1;
      if (reads === 1) return null;
      return structuredClone(state);
    },
    async insertIfAbsent(_payload: TestPayload) {
      if (state) return false;
      state = { payload: { entries: ["other-writer"] }, revision: 1 };
      return false;
    },
    async compareAndSwap(revision: number | string, payload: TestPayload) {
      if (!state || state.revision !== Number(revision)) return false;
      state = { payload: structuredClone(payload), revision: state.revision + 1 };
      return true;
    },
  };

  const result = await persistWorkspace(repository, { entry: "this-writer" }, merge);
  assert.equal(result.ok, true);
  assert.ok(state);
  const resolvedState: TestState = state;
  assert.deepEqual(resolvedState.payload.entries, ["other-writer", "this-writer"]);
  assert.equal(resolvedState.revision, 2);
});

test("returns a conflict after the bounded retry budget", async () => {
  let reads = 0;
  let unsafeFallbackCalled = false;
  const repository: WorkspaceRepository<TestPayload> & { forceWrite: () => Promise<boolean> } = {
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

test("does not write when the merged state is the same, whatever the key order or timestamp", async () => {
  let writes = 0;
  const repository: WorkspaceRepository = {
    async read() { return { payload: { b: { y: 1, x: 2 }, a: [1], updatedAt: "2026-01-01" }, revision: 7 }; },
    async insertIfAbsent() { writes += 1; return true; },
    async compareAndSwap() { writes += 1; return true; },
  };
  const same = await persistWorkspace(repository, {}, () => ({ a: [1], b: { x: 2, y: 1 }, updatedAt: "2026-02-02" }), 5, sameWorkspace);
  assert.ok(same.ok && !same.written && same.revision === 7);
  assert.equal(writes, 0);
  const changed = await persistWorkspace(repository, {}, () => ({ a: [2] }), 5, sameWorkspace);
  assert.ok(changed.ok && changed.written && changed.revision === 8 && changed.previousRevision === 7);
  assert.equal(writes, 1);
  assert.equal(revisionEtag("8"), '"r8"');
});
