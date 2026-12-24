import assert from "node:assert/strict";
import test from "node:test";
import { calibrateMarketProbability } from "./market-calibration.ts";

test("sem odds de golos o modelo das equipas não é corrigido duas vezes", () => {
  for (const market of ["Over 1,5", "Over 2,5", "Under 3,5", "Fora over 0,5", "Casa sem sofrer"]) {
    assert.ok(Math.abs(calibrateMarketProbability("core", market, 0.7, false)! - 0.7) < 1e-9, market);
  }
  assert.ok(calibrateMarketProbability("core", "BTTS — Sim", 0.77, false)! < 0.74);
  const yes = calibrateMarketProbability("core", "BTTS — Sim", 0.6, false)!, no = calibrateMarketProbability("core", "BTTS — Não", 0.4, false)!;
  assert.ok(Math.abs(yes + no - 1) < 1e-9, "sim e não somam 100%");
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
