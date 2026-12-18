import test from "node:test";
import assert from "node:assert/strict";
import {
  addTipEntry,
  buildWeeklyReview,
  loadTipJournal,
  setTipPostMortem,
  updateTipOutcome,
} from "./tip-journal.ts";

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
  };
}

test("tip-journal supports add, settle, post-mortem, and weekly review", () => {
  const storage = makeMemoryStorage();
  const nowIso = new Date().toISOString();

  addTipEntry(storage, {
    id: "tip:1",
    matchId: "m1",
    match: "Benfica vs Porto",
    league: "por.1",
    market: "1X2",
    selection: "Casa",
    grade: "A",
    probability: 0.58,
    odds: 2.0,
    edge: 0.08,
    expectedValue: 0.16,
    stakePct: 0.01,
    reasons: ["xG superior"],
    cautions: [],
    capturedAt: nowIso,
    kickoff: nowIso,
  });

  addTipEntry(storage, {
    id: "tip:1",
    matchId: "m1",
    match: "Benfica vs Porto",
    league: "por.1",
    market: "1X2",
    selection: "Casa",
    grade: "A",
    probability: 0.58,
    odds: 2.0,
    edge: 0.08,
    expectedValue: 0.16,
    stakePct: 0.01,
    reasons: ["xG superior"],
    cautions: [],
    capturedAt: nowIso,
    kickoff: nowIso,
  });

  assert.equal(loadTipJournal(storage).length, 1);
  updateTipOutcome(storage, "tip:1", "won", { closingOdds: 1.9, skipBankrollSettlement: true });
  setTipPostMortem(storage, "tip:1", "Leitura correta");
  const entries = loadTipJournal(storage);
  assert.equal(entries[0].outcome, "won");
  assert.equal(entries[0].postMortem, "Leitura correta");

  const review = buildWeeklyReview(entries);
  assert.equal(review.settled, 1);
  assert.equal(review.won, 1);
});
