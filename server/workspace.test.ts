import test from "node:test";
import assert from "node:assert/strict";
import { mergeById } from "./workspace.ts";

test("adds new records and merges fields for duplicate ids", () => {
  const merged = mergeById(
    [{ id: "a", match: "Casa vs Fora", status: "pending" }],
    [{ id: "a", league: "Liga A" }, { id: "b", status: "pending" }],
    "id",
    10
  );

  assert.equal(merged.length, 2);
  assert.deepEqual(merged[0], {
    id: "a",
    match: "Casa vs Fora",
    status: "pending",
    league: "Liga A",
  });
  assert.equal(merged[1].id, "b");
});

test("does not allow a pending client snapshot to revert a settled server result", () => {
  const merged = mergeById(
    [{ id: "bet-1", status: "won", settledAt: "2026-11-24T12:00:00.000Z" }],
    [{ id: "bet-1", status: "pending", stake: 10 }],
    "id",
    10
  );

  assert.equal(merged[0].status, "won");
  assert.equal(merged[0].settledAt, "2026-11-24T12:00:00.000Z");
  assert.equal(merged[0].stake, 10);
});

test("accepts a settled client result over a pending server record", () => {
  const merged = mergeById(
    [{ id: "bet-2", status: "pending", stake: 10 }],
    [{ id: "bet-2", status: "lost", settledAt: "2026-11-24T12:00:00.000Z" }],
    "id",
    10
  );

  assert.equal(merged[0].status, "lost");
  assert.equal(merged[0].settledAt, "2026-11-24T12:00:00.000Z");
  assert.equal(merged[0].stake, 10);
});

test("uses the incoming server write when both copies are already settled", () => {
  const merged = mergeById(
    [{ id: "bet-3", status: "won", note: "older" }],
    [{ id: "bet-3", status: "lost", note: "latest write" }],
    "id",
    10
  );

  assert.equal(merged[0].status, "lost");
  assert.equal(merged[0].note, "latest write");
});

test("ignores malformed records and blank identifiers", () => {
  const merged = mergeById(
    [null, 42, {}, { id: "" }, { id: "valid", value: 1 }],
    [false, [], { id: " " }, { id: "valid", value: 2 }, { id: "new", value: 3 }],
    "id",
    10
  );

  assert.deepEqual(merged, [
    { id: "valid", value: 2 },
    { id: "new", value: 3 },
  ]);
});

test("keeps only the newest insertion window and supports a zero limit", () => {
  const records = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(mergeById(records, [], "id", 2), [{ id: "b" }, { id: "c" }]);
  assert.deepEqual(mergeById(records, [], "id", 0), []);
});

test("rejects an empty key and invalid limits", () => {
  assert.throws(() => mergeById([], [], " ", 10), /chave de identificação/);
  assert.throws(() => mergeById([], [], "id", -1), /inteiro não negativo/);
  assert.throws(() => mergeById([], [], "id", 1.5), /inteiro não negativo/);
});
