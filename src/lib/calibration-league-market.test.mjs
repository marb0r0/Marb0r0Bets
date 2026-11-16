import test from "node:test";
import assert from "node:assert/strict";
import { getLeagueMarketCalibrationMetrics } from "./calibration.ts";

test("calibration is isolated by league and market", () => {
  const records = [
    ...Array.from({ length: 30 }, () => ({
      league: "Liga A",
      markets: { "Over 2,5": { probability: 0.8, outcome: true } }
    })),
    ...Array.from({ length: 30 }, () => ({
      league: "Liga B",
      markets: { "Over 2,5": { probability: 0.8, outcome: false } }
    }))
  ];
  const result = getLeagueMarketCalibrationMetrics(records, 30);
  assert.equal(result.length, 2);
  const a = result.find(row => row.league === "Liga A");
  const b = result.find(row => row.league === "Liga B");
  assert.equal(a?.eligible, true);
  assert.equal(b?.eligible, true);
  assert.ok(Math.abs((a?.brier ?? NaN) - 0.04) < 1e-10);
  assert.ok(Math.abs((b?.brier ?? NaN) - 0.64) < 1e-10);
  assert.notEqual(a?.brier, b?.brier);
});

test("league-market calibration excludes unresolved and invalid probabilities", () => {
  const result = getLeagueMarketCalibrationMetrics([
    { league: "Liga A", markets: { "BTTS": { probability: 0.7, outcome: true } } },
    { league: "Liga A", markets: { "BTTS": { probability: 0.7 } } },
    { league: "Liga A", markets: { "BTTS": { probability: 1.2, outcome: true } } },
    { league: "", markets: { "BTTS": { probability: 0.7, outcome: true } } }
  ], 2);
  assert.equal(result.length, 1);
  assert.equal(result[0].observations, 1);
  assert.equal(result[0].eligible, false);
});

test("league-market calibration validates minimum sample", () => {
  assert.throws(() => getLeagueMarketCalibrationMetrics([], 0), RangeError);
});
