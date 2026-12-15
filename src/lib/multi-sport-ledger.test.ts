import test from "node:test";
import assert from "node:assert/strict";
import {
  appendMultiSportForecast,
  createMultiSportForecastSnapshot,
  findPendingMultiSportDates,
  saveMultiSportForecastLedger,
  settleMultiSportForecast,
  settleMultiSportRecordsFromEvents,
  summarizeMultiSportLedger,
  type MultiSportForecastLedgerRecord,
} from "./multi-sport-ledger.ts";
import type { MultiSportEvent } from "./multi-sport.ts";

const event: MultiSportEvent = {
  id: "nba-2026-01",
  sport: "basketball",
  competition: "NBA",
  home: "Home",
  away: "Away",
  start: "2026-12-10T20:00:00.000Z",
  phase: "pre",
  detail: "Scheduled",
  homeScore: null,
  awayScore: null,
  homeGamesPlayed: 20,
  awayGamesPlayed: 18,
  odds: {
    provider: "Example",
    details: null,
    overUnder: null,
    homeOdds: 1.8,
    awayOdds: 2.1,
    fairHome: 0.538,
    fairAway: 0.462,
    overround: 1.005,
  },
  analysis: {
    reliabilityScore: 80,
    favorite: "Home",
    modelProbHome: 0.61,
    modelProbAway: 0.39,
    edgeHome: 0.072,
    edgeAway: -0.072,
    bestPlay: null,
    bestEdge: null,
    expectedValue: null,
    kellyFraction: 0,
    paceNote: "test",
    basis: "Baseline exploratório Log5",
    validationStatus: "unvalidated",
    recommendationStatus: "blocked_unvalidated",
  },
};

function record(): MultiSportForecastLedgerRecord {
  const snapshot = createMultiSportForecastSnapshot({
    id: "snapshot-1",
    event,
    modelVersion: "log5-wl-exploratory-v1",
    probabilityHome: 0.61,
    probabilityAway: 0.39,
    forecastAt: "2026-12-10T18:00:00.000Z",
  });
  assert.ok(snapshot);
  return snapshot;
}

test("creates only valid pre-event immutable forecast snapshots", () => {
  assert.ok(record());
  const late = createMultiSportForecastSnapshot({
    id: "late",
    event,
    modelVersion: "v1",
    probabilityHome: 0.61,
    probabilityAway: 0.39,
    forecastAt: "2026-12-10T21:00:00.000Z",
  });
  assert.equal(late, null);
});

test("appends forecasts once and does not overwrite an existing snapshot", () => {
  const first = record();
  const list = appendMultiSportForecast([], first);
  assert.equal(list.length, 1);
  assert.equal(appendMultiSportForecast(list, { ...first, probabilityHome: 0.99 })[0].probabilityHome, 0.61);
});

test("settles only the outcome while preserving original probabilities", () => {
  const first = record();
  const settled = settleMultiSportForecast([first], first.id, "home", "2026-12-10T23:00:00.000Z");
  assert.equal(settled[0].result, "home");
  assert.equal(settled[0].status, "settled");
  assert.equal(settled[0].probabilityHome, 0.61);
  assert.equal(settled[0].forecastAt, first.forecastAt);
  assert.equal(settleMultiSportForecast(settled, first.id, "away")[0].result, "home");
});

test("does not settle before kickoff and summarizes settled metrics by sport", () => {
  const first = record();
  const early = settleMultiSportForecast([first], first.id, "home", "2026-12-10T19:00:00.000Z");
  assert.equal(early[0].status, "pending");
  const done = settleMultiSportForecast([first], first.id, "home", "2026-12-10T23:00:00.000Z");
  const summary = summarizeMultiSportLedger(done);
  assert.equal(summary.length, 1);
  assert.equal(summary[0].sport, "basketball");
  assert.equal(summary[0].settled, 1);
  assert.equal(summary[0].brier, (0.61 - 1) ** 2);
});

test("finds past pending dates and settles matching finished multi-sport events across days", () => {
  const pastRecord = createMultiSportForecastSnapshot({
    id: "basketball:NBA:nba-past-1:2026-12-09T20:00:00.000Z:v1",
    event: { ...event, id: "nba-past-1", start: "2026-12-09T20:00:00.000Z" },
    modelVersion: "v1",
    probabilityHome: 0.61,
    probabilityAway: 0.39,
    forecastAt: "2026-12-09T18:00:00.000Z",
  })!;
  const nowMs = Date.parse("2026-12-10T12:00:00.000Z");
  const dates = findPendingMultiSportDates([pastRecord], "2026-12-10", nowMs, 3);
  assert.deepEqual(dates, ["2026-12-09"]);

  const batchResult = settleMultiSportRecordsFromEvents(
    [pastRecord],
    [{ ...event, id: "nba-past-1", phase: "post", homeScore: "108", awayScore: "102" }],
    "2026-12-10T12:05:00.000Z"
  );
  assert.equal(batchResult.settledCount, 1);
  assert.equal(batchResult.records[0].status, "settled");
  assert.equal(batchResult.records[0].result, "home");
});

test("captures all 70 multi-sport agent votes (and up to 120) in forecast snapshot without truncation", () => {
  const votes70 = Array.from({ length: 70 }, (_, i) => ({
    id: `agent-${i + 1}`,
    family: `Familia ${(i % 6) + 1}`,
    vote: (i % 4 === 0 ? "away" : "home") as "home" | "away",
    confidence: 0.65,
  }));
  const snapshot = createMultiSportForecastSnapshot({
    id: "snapshot-70",
    event,
    modelVersion: "log5-pyth-70agents-v4",
    probabilityHome: 0.64,
    probabilityAway: 0.36,
    forecastAt: "2026-12-10T18:00:00.000Z",
    agentVotesSummary: votes70,
  });
  assert.ok(snapshot);
  assert.equal(snapshot.agentVotesSummary?.length, 70);

  const votes100 = Array.from({ length: 100 }, (_, i) => ({
    id: `agent-extra-${i + 1}`,
    family: `Familia ${(i % 6) + 1}`,
    vote: (i % 3 === 0 ? "away" : "home") as "home" | "away",
    confidence: 0.64,
  }));
  const snapshot100 = createMultiSportForecastSnapshot({
    id: "snapshot-100",
    event,
    modelVersion: "log5-pyth-70agents-v4",
    probabilityHome: 0.64,
    probabilityAway: 0.36,
    forecastAt: "2026-12-10T18:00:00.000Z",
    agentVotesSummary: votes100,
  });
  assert.ok(snapshot100);
  assert.equal(snapshot100.agentVotesSummary?.length, 100);
});

test("saveMultiSportForecastLedger reports persistence status accurately on quota errors", () => {
  const store = new Map<string, string>();
  const workingStorage = {
    get length() { return store.size; },
    clear() { store.clear(); },
    key() { return null; },
    getItem(k: string) { return store.get(k) ?? null; },
    removeItem(k: string) { store.delete(k); },
    setItem(k: string, v: string) { store.set(k, v); },
  } as Storage;
  assert.equal(saveMultiSportForecastLedger(workingStorage, [record()]), true);

  const throwingStorage = {
    ...workingStorage,
    setItem() {
      throw new Error("QuotaExceededError");
    },
  } as Storage;
  assert.equal(saveMultiSportForecastLedger(throwingStorage, [record()]), false);
});


