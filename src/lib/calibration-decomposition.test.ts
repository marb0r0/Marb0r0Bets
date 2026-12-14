import test from "node:test";
import assert from "node:assert/strict";
import { computeCalibrationDecomposition, type ForecastLedgerRecord } from "./calibration.ts";

test("Murphy decomposition handles empty records safely", () => {
  const empty = computeCalibrationDecomposition([]);
  assert.equal(empty.observations, 0);
  assert.equal(empty.brierScore, null);
  assert.equal(empty.reliability, null);
  assert.equal(empty.ece, null);
  assert.deepEqual(empty.bins, []);
});

test("Murphy decomposition yields exact zero ECE and Reliability on perfectly calibrated predictions", () => {
  const records: ForecastLedgerRecord[] = [
    ...Array.from({ length: 6 }, () => ({ home: 0.6, draw: 0.2, away: 0.2, result: "home" as const })),
    ...Array.from({ length: 2 }, () => ({ home: 0.6, draw: 0.2, away: 0.2, result: "draw" as const })),
    ...Array.from({ length: 2 }, () => ({ home: 0.6, draw: 0.2, away: 0.2, result: "away" as const })),
  ];
  const decomp = computeCalibrationDecomposition(records, 10);
  assert.equal(decomp.observations, 10);
  assert.ok(decomp.reliability !== null && Math.abs(decomp.reliability) < 1e-10);
  assert.ok(decomp.ece !== null && Math.abs(decomp.ece) < 1e-10);
  assert.ok(decomp.mce !== null && Math.abs(decomp.mce) < 1e-10);
  assert.ok(decomp.overconfidenceBias !== null && Math.abs(decomp.overconfidenceBias) < 1e-10);
  assert.ok(
    decomp.brierScore !== null &&
      decomp.reliability !== null &&
      decomp.resolution !== null &&
      decomp.uncertainty !== null &&
      Math.abs(decomp.brierScore - (decomp.reliability - decomp.resolution + decomp.uncertainty)) < 1e-10
  );
});

test("Murphy decomposition flags overconfidence, positive resolution, and algebraic Brier identity", () => {
  const records: ForecastLedgerRecord[] = [
    ...Array.from({ length: 12 }, (_, idx) => ({
      home: 0.85,
      draw: 0.1,
      away: 0.05,
      result: idx < 6 ? ("home" as const) : ("away" as const),
    })),
    ...Array.from({ length: 8 }, (_, idx) => ({
      home: 0.2,
      draw: 0.2,
      away: 0.6,
      result: idx < 7 ? ("away" as const) : ("draw" as const),
    })),
  ];
  const decomp = computeCalibrationDecomposition(records, 10);
  assert.equal(decomp.observations, 20);
  assert.ok((decomp.reliability ?? 0) > 0.05);
  assert.ok((decomp.resolution ?? 0) > 0.05);
  assert.ok((decomp.ece ?? 0) > 0.15);
  assert.ok((decomp.mce ?? 0) >= (decomp.ece ?? 0));
  assert.ok((decomp.overconfidenceBias ?? 0) > 0);
  assert.ok(
    Math.abs(
      (decomp.brierScore ?? 0) -
        ((decomp.reliability ?? 0) - (decomp.resolution ?? 0) + (decomp.uncertainty ?? 0))
    ) < 1e-10
  );
});
