import assert from "node:assert/strict";
import test from "node:test";
import { probabilityError, quarterKelly, uncertaintyShrink } from "./kelly.ts";

test("menos amostra dá sempre stake menor, e sem amostra não há stake", () => {
  const stakes = [0, 5, 20, 60, 400].map((matches) => quarterKelly(0.55, 2.1, { matches }));
  assert.equal(stakes[0], 0);
  for (let i = 1; i < stakes.length; i++) assert.ok(stakes[i] > stakes[i - 1], `${stakes}`);
  assert.ok(stakes[4] < 0.25 * ((0.55 * 2.1 - 1) / 1.1));
});

test("sem erro é o quarto de Kelly normal; sem valor é zero", () => {
  assert.ok(Math.abs(quarterKelly(0.55, 2, { error: 0 }) - 0.025) < 1e-12);
  assert.equal(quarterKelly(0.45, 2, { matches: 100 }), 0);
  assert.equal(quarterKelly(0.55, 1, { matches: 100 }), 0);
  assert.equal(quarterKelly(NaN, 2, { matches: 100 }), 0);
});

test("com o erro igual ao valor por unidade de odd a stake cai para metade", () => {
  assert.ok(Math.abs(uncertaintyShrink(0.55, 2, 0.05) - 0.5) < 1e-9);
  assert.equal(probabilityError(0.5, 0), Infinity);
  assert.ok(probabilityError(0.5, 1e9) >= 0.0149);
});
