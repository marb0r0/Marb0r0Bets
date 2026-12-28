import assert from "node:assert/strict";
import test from "node:test";
import { canBoth } from "./coerencia.ts";

test("duas apostas no mesmo jogo têm de poder acertar as duas", () => {
  assert.equal(canBoth("Over 2,5", "Under 2,5"), false);
  assert.equal(canBoth("BTTS — Sim", "BTTS — Não"), false);
  assert.equal(canBoth("1X", "Fora vence sem sofrer"), false);
  assert.equal(canBoth("1", "X2"), false);
  assert.equal(canBoth("1", "Over 2,5"), true);
  assert.equal(canBoth("Under 3,5", "Casa over 1,5"), true);
  // Com 2–1 já não cabem as duas.
  assert.equal(canBoth("Under 3,5", "Casa over 2,5", [2, 1]), false);
  assert.equal(canBoth("Cantos · mais de 8", "1"), true);
});
