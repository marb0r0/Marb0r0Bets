import assert from "node:assert/strict";
import test from "node:test";
import { calibrateMarketProbability } from "./market-calibration.ts";

test("lowers markets that history shows to be inflated and keeps order", () => {
  const btts = calibrateMarketProbability("core", "BTTS — Sim", 0.77, false);
  assert.ok(btts !== null && btts < 0.74);
  const low = calibrateMarketProbability("core", "Over 1,5", 0.76, false);
  const high = calibrateMarketProbability("core", "Over 1,5", 0.88, false);
  assert.ok(low !== null && high !== null && low < high && high < 0.88);
});

test("keeps probabilities within bounds at the extremes", () => {
  for (const p of [0, 0.5, 1]) {
    const value = calibrateMarketProbability("study", "Cantos Over 7,5", p, false);
    assert.ok(value !== null && value > 0 && value < 1);
  }
});

test("returns null for markets without enough evidence or invalid input", () => {
  assert.equal(calibrateMarketProbability("study", "Jogador a marcar", 0.9, false), null);
  assert.equal(calibrateMarketProbability("core", "toString", 0.9, false), null);
  assert.equal(calibrateMarketProbability("core", "1X", Number.NaN, false), null);
});

test("goals odds need less correction than the team model alone", () => {
  const priced = calibrateMarketProbability("core", "Over 1,5", 0.85, true)!;
  const unpriced = calibrateMarketProbability("core", "Over 1,5", 0.85, false)!;
  assert.ok(Math.abs(priced - 0.85) < Math.abs(unpriced - 0.85));
});
