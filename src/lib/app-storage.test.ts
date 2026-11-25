import test from "node:test";
import assert from "node:assert/strict";
import { readForecasts, readSlip, readStake } from "./app-storage.ts";

function withLocalStorage(values: Record<string, string>, run: () => void) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (key: string) => values[key] ?? null },
  });
  try {
    run();
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
}

test("readSlip keeps only structurally valid picks", () => {
  withLocalStorage({
    "marb0ro-bets:slip:v1": JSON.stringify([
      { id: "p1", matchId: "m1", match: "A - B", league: "Liga", market: "1X2", selection: "1", odds: 2 },
      { id: "bad", odds: 1 },
    ]),
  }, () => {
    assert.deepEqual(readSlip().map((pick) => pick.id), ["p1"]);
  });
});

test("readStake falls back to ten for invalid or missing values", () => {
  withLocalStorage({}, () => assert.equal(readStake(), 10));
  withLocalStorage({ "marb0ro-bets:stake:v1": "-2" }, () => assert.equal(readStake(), 10));
  withLocalStorage({ "marb0ro-bets:stake:v1": "25" }, () => assert.equal(readStake(), 25));
});

test("readForecasts rejects invalid distributions and accepts valid records", () => {
  withLocalStorage({
    "marb0ro-bets:forecast-ledger:v1": JSON.stringify([
      { id: "f1", match: "A - B", kickoff: "2026-01-01", home: 0.5, draw: 0.25, away: 0.25 },
      { id: "bad", match: "C - D", kickoff: "2026-01-01", home: 2, draw: 0, away: 0 },
    ]),
  }, () => {
    assert.deepEqual(readForecasts().map((record) => record.id), ["f1"]);
  });
});

test("storage readers fail safely when storage contains malformed JSON", () => {
  withLocalStorage({
    "marb0ro-bets:slip:v1": "{",
    "marb0ro-bets:stake:v1": "{",
    "marb0ro-bets:forecast-ledger:v1": "{",
  }, () => {
    assert.deepEqual(readSlip(), []);
    assert.equal(readStake(), 10);
    assert.deepEqual(readForecasts(), []);
  });
});
