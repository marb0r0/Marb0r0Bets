import test from "node:test";
import assert from "node:assert/strict";
import { getTemporalValidation, getModelVersionValidation } from "./calibration.ts";

test("chronological holdout never splits records sharing the same kickoff", () => {
  const kickoffA = "2026-01-01T18:00:00.000Z";
  const kickoffB = "2026-01-02T18:00:00.000Z";
  const kickoffC = "2026-01-03T18:00:00.000Z";
  const records = [
    ...Array.from({ length: 4 }, (_, index) => ({ kickoff: kickoffA, home: 0.7, draw: 0.2, away: 0.1, result: "home" as const, id: `a-${index}` })),
    { kickoff: kickoffB, home: 0.7, draw: 0.2, away: 0.1, result: "home" as const, id: "b" },
    { kickoff: kickoffC, home: 0.7, draw: 0.2, away: 0.1, result: "away" as const, id: "c" },
  ];
  const result = getTemporalValidation(records, 0.5);
  assert.equal(result.trainCount, 4);
  assert.equal(result.testCount, 2);
  assert.equal(result.train.observations, 4);
  assert.equal(result.test.observations, 2);
});

test("model-version holdout keeps simultaneous kickoff records together", () => {
  const records = [
    ...Array.from({ length: 3 }, (_, index) => ({ modelVersion: "v1", kickoff: "2026-02-01T12:00:00Z", home: 0.7, draw: 0.2, away: 0.1, result: "home" as const, id: `first-${index}` })),
    { modelVersion: "v1", kickoff: "2026-02-02T12:00:00Z", home: 0.7, draw: 0.2, away: 0.1, result: "home" as const, id: "second" },
    { modelVersion: "v1", kickoff: "2026-02-03T12:00:00Z", home: 0.7, draw: 0.2, away: 0.1, result: "away" as const, id: "third" },
  ];
  const result = getModelVersionValidation(records, { trainFraction: 0.5, minimumTestSample: 1 })[0];
  assert.equal(result.trainCount, 3);
  assert.equal(result.testCount, 2);
});

test("a single kickoff cannot produce an artificial out-of-sample test set", () => {
  const records = Array.from({ length: 5 }, (_, index) => ({
    kickoff: "2026-03-01T12:00:00Z", home: 0.7, draw: 0.2, away: 0.1,
    result: "home" as const, id: String(index)
  }));
  const result = getTemporalValidation(records, 0.7);
  assert.equal(result.trainCount, 5);
  assert.equal(result.testCount, 0);
  assert.equal(result.test.brier, null);
});
