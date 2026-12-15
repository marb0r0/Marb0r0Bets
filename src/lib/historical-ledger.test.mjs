import test from "node:test";
import assert from "node:assert/strict";
import {
  HISTORICAL_RESULTS_KEY, HISTORICAL_RESULTS_SCHEMA, exportHistoricalResults,
  historicalResultId, importHistoricalResults, loadHistoricalResults,
  mergeHistoricalResults, normalizeHistoricalResults, saveHistoricalResults,
  validateHistoricalResult
} from "./historical-ledger.ts";

function memoryStorage() {
  const values = new Map();
  return {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); }
  };
}
const rows = [
  { leagueId:"por.1", kickoff:"2026-01-01T18:00:00Z", home:"Porto", away:"Braga", homeGoals:2, awayGoals:1, source:"ESPN" },
  { leagueId:"por.1", kickoff:"2026-01-02T18:00:00Z", home:"Sporting", away:"Benfica", homeGoals:1, awayGoals:1 }
];

test("validates and canonicalizes confirmed historical results", () => {
  const result = validateHistoricalResult(rows[0]);
  assert.ok(result);
  assert.equal(result.id, historicalResultId(result));
  assert.equal(result.kickoff, "2026-01-01T18:00:00.000Z");
  assert.equal(validateHistoricalResult({ ...rows[0], homeGoals: -1 }), null);
  assert.equal(validateHistoricalResult({ ...rows[0], awayGoals: 31 }), null);
  assert.equal(validateHistoricalResult({ ...rows[0], kickoff: "bad-date" }), null);
  assert.equal(validateHistoricalResult({ ...rows[0], home: " Porto ", away: "porto" }), null);
});

test("normalization removes malformed rows and duplicate fixtures", () => {
  const result = normalizeHistoricalResults([rows[0], rows[0], { ...rows[1], homeGoals: 1.5 }]);
  assert.equal(result.results.length, 1);
  assert.equal(result.duplicates, 1);
  assert.equal(result.invalid, 1);
});

test("ledger merges idempotently and persists results", () => {
  const storage = memoryStorage();
  const first = mergeHistoricalResults(storage, rows);
  assert.deepEqual(first, { imported: 2, duplicates: 0, invalid: 0, total: 2 });
  const second = mergeHistoricalResults(storage, [rows[0], rows[1]]);
  assert.deepEqual(second, { imported: 0, duplicates: 2, invalid: 0, total: 2 });
  assert.equal(loadHistoricalResults(storage).length, 2);
  assert.equal(storage.getItem(HISTORICAL_RESULTS_KEY) !== null, true);
});

test("save replaces ledger with validated unique records", () => {
  const storage = memoryStorage();
  const saved = saveHistoricalResults(storage, [...rows, rows[0]]);
  assert.equal(saved.length, 2);
  assert.equal(loadHistoricalResults(storage).length, 2);
});

test("export and import preserve schema and deduplicate safely", () => {
  const source = memoryStorage();
  mergeHistoricalResults(source, rows);
  const exported = exportHistoricalResults(source);
  const payload = JSON.parse(exported);
  assert.equal(payload.schema, HISTORICAL_RESULTS_SCHEMA);
  assert.equal(payload.results.length, 2);
  const destination = memoryStorage();
  const report = importHistoricalResults(destination, exported);
  assert.deepEqual(report, { imported: 2, duplicates: 0, invalid: 0, total: 2 });
  const repeated = importHistoricalResults(destination, exported);
  assert.equal(repeated.imported, 0);
  assert.equal(repeated.duplicates, 2);
  assert.equal(loadHistoricalResults(destination).length, 2);
});

test("import rejects invalid JSON, unsupported schema and oversized files", () => {
  const storage = memoryStorage();
  assert.throws(() => importHistoricalResults(storage, "{"), /JSON válido/);
  assert.throws(() => importHistoricalResults(storage, JSON.stringify({ schema:"v0", results:[] })), /não suportada/);
  assert.throws(() => importHistoricalResults(storage, "x".repeat(25_000_001)), RangeError);
});

test("legacy malformed storage fails closed without crashing", () => {
  const storage = memoryStorage();
  storage.setItem(HISTORICAL_RESULTS_KEY, "not-json");
  assert.deepEqual(loadHistoricalResults(storage), []);
});


test("normalizes repeated spaces and tabs before deduplicating teams and fixture IDs", () => {
  const normalized = validateHistoricalResult({
    ...rows[0], home: "  Porto   Futebol\tClube  ", away: " Braga  "
  });
  assert.ok(normalized);
  assert.equal(normalized.home, "Porto Futebol Clube");
  assert.equal(normalized.away, "Braga");
  const merged = normalizeHistoricalResults([
    rows[0],
    { ...rows[0], home: "  Porto  ", away: "Braga\t" }
  ]);
  assert.equal(merged.results.length, 1);
  assert.equal(merged.duplicates, 1);
});


test("validates optional corner and card pairs without accepting partial or impossible counts", () => {
  const complete = validateHistoricalResult({
    ...rows[0], homeCorners: 8, awayCorners: 3,
    homeYellowCards: 2, awayYellowCards: 4, homeRedCards: 0, awayRedCards: 1
  });
  assert.equal(complete?.homeCorners, 8);
  assert.equal(complete?.awayYellowCards, 4);
  assert.equal(validateHistoricalResult({ ...rows[0], homeCorners: 4 }), null);
  assert.equal(validateHistoricalResult({ ...rows[0], homeRedCards: -1, awayRedCards: 0 }), null);
  assert.equal(validateHistoricalResult({ ...rows[0], homeYellowCards: 101, awayYellowCards: 0 }), null);
});

test("enriches an existing fixture with newly available verified corner and card totals", () => {
  const storage = memoryStorage();
  mergeHistoricalResults(storage, [rows[0]]);
  const report = mergeHistoricalResults(storage, [{
    ...rows[0], homeCorners: 7, awayCorners: 5,
    homeYellowCards: 1, awayYellowCards: 3, homeRedCards: 0, awayRedCards: 0
  }]);
  assert.deepEqual(report, { imported: 0, duplicates: 1, invalid: 0, total: 1 });
  const [saved] = loadHistoricalResults(storage);
  assert.equal(saved.homeGoals, 2);
  assert.equal(saved.homeCorners, 7);
  assert.equal(saved.awayCorners, 5);
  assert.equal(saved.awayYellowCards, 3);
});

test("mergeHistoricalResults reports imported: 0 and persisted: false when storage.setItem throws", () => {
  const failingStorage = {
    getItem() { return null; },
    setItem() { throw new Error("QuotaExceededError"); }
  };
  const report = mergeHistoricalResults(failingStorage, rows);
  assert.deepEqual(report, { imported: 0, duplicates: 0, invalid: 0, total: 0, persisted: false });
});
