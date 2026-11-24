import test from "node:test";
import assert from "node:assert/strict";
import { mergeById } from "../../server/workspace.ts";

test("workspace merge never reopens a settled bet from a stale browser snapshot", () => {
  const current = [{ id: "bet-1", status: "won", result: "won", stake: 10 }];
  const stale = [{ id: "bet-1", status: "pending", stake: 10 }, { id: "bet-2", status: "pending" }];
  const merged = mergeById(current, stale, "id", 20);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].status, "won");
  assert.equal(merged[0].result, "won");
  assert.equal(merged[1].id, "bet-2");
});

test("workspace merge keeps newer settled details and enforces collection limits", () => {
  const current = [{ id: "bet-1", status: "pending", note: "old" }];
  const incoming = [{ id: "bet-1", status: "lost", note: "settled" }, ...Array.from({ length: 4 }, (_, i) => ({ id: `bet-${i + 2}` }))];
  const merged = mergeById(current, incoming, "id", 10);
  assert.equal(merged.length, 5);
  assert.equal(merged[0].status, "lost");
  assert.equal(merged[0].note, "settled");
});

test("workspace merge applies the configured maximum history length", () => {
  const records = Array.from({ length: 5 }, (_, i) => ({ id: String(i) }));
  assert.equal(mergeById([], records, "id", 3).length, 3);
});
