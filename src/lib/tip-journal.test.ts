import assert from "node:assert/strict";
import test from "node:test";
import {
  addTipEntry,
  buildWeeklyReview,
  loadTipJournal,
  updateTipOutcome,
  setTipPostMortem,
} from "./tip-journal.ts";

function mem(initial: Record<string, string> = {}) {
  const store = { ...initial };
  return {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
  };
}

const sample = {
  id: "tip:1:1",
  matchId: "1",
  match: "A vs B",
  league: "Liga",
  market: "1",
  selection: "A",
  grade: "A" as const,
  probability: 0.62,
  odds: 1.9,
  edge: 0.07,
  expectedValue: 0.05,
  stakePct: 0.01,
  reasons: ["edge"],
  cautions: [],
  capturedAt: new Date().toISOString(),
  kickoff: new Date(Date.now() + 86400_000).toISOString(),
};

test("loadTipJournal returns empty on corrupt data", () => {
  const s = mem({ "marb0ro-bets:tip-journal:v1": "not-json" });
  assert.deepEqual(loadTipJournal(s), []);
});

test("addTipEntry ignores duplicates by id", () => {
  const s = mem();
  addTipEntry(s, sample);
  addTipEntry(s, sample);
  assert.equal(loadTipJournal(s).length, 1);
});

test("updateTipOutcome computes CLV from closing odds", () => {
  const s = mem();
  addTipEntry(s, sample);
  const next = updateTipOutcome(s, sample.id, "won", { closingOdds: 1.7 });
  const e = next.find((x) => x.id === sample.id)!;
  assert.equal(e.outcome, "won");
  assert.ok(e.clv !== undefined && e.clv > 0);
  assert.equal(e.closingOdds, 1.7);
});

test("updateTipOutcome lost stores errorTag and postMortem", () => {
  const s = mem();
  addTipEntry(s, sample);
  const next = updateTipOutcome(s, sample.id, "lost", {
    errorTag: "modelo",
    postMortem: "Overfit na forma",
  });
  const e = next.find((x) => x.id === sample.id)!;
  assert.equal(e.errorTag, "modelo");
  assert.equal(e.postMortem, "Overfit na forma");
});

test("setTipPostMortem updates existing entry", () => {
  const s = mem();
  addTipEntry(s, sample);
  updateTipOutcome(s, sample.id, "lost");
  const next = setTipPostMortem(s, sample.id, "Variance pura", "variance");
  const e = next.find((x) => x.id === sample.id)!;
  assert.equal(e.postMortem, "Variance pura");
  assert.equal(e.errorTag, "variance");
});

test("buildWeeklyReview notes missing post-mortems on losses", () => {
  const s = mem();
  addTipEntry(s, sample);
  updateTipOutcome(s, sample.id, "lost");
  const review = buildWeeklyReview(loadTipJournal(s));
  assert.equal(review.lost, 1);
  assert.ok(review.notes.some((n) => /post-mortem/i.test(n)));
});

test("rejects invalid grade entries silently", () => {
  const s = mem({
    "marb0ro-bets:tip-journal:v1": JSON.stringify([
      { ...sample, grade: "Z" },
      sample,
    ]),
  });
  const list = loadTipJournal(s);
  assert.equal(list.length, 1);
  assert.equal(list[0].grade, "A");
});
