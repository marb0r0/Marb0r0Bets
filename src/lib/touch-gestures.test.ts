import assert from "node:assert/strict";
import test from "node:test";
import { isDownwardPull, shouldCloseSheet } from "./touch-gestures.ts";

test("a folha fecha com um arrasto longo ou rápido, e não com um toque tremido", () => {
  assert.equal(shouldCloseSheet(20, 10, 700), false);
  assert.equal(shouldCloseSheet(80, 900, 700), false);
  assert.equal(shouldCloseSheet(80, 100, 700), true);
  assert.equal(shouldCloseSheet(200, 2000, 700), true);
  assert.equal(shouldCloseSheet(100, 2000, 300), true);
});

test("deslizar para o lado ou para cima não conta como puxar", () => {
  assert.equal(isDownwardPull(0, 30), true);
  assert.equal(isDownwardPull(30, 30), false);
  assert.equal(isDownwardPull(0, -30), false);
});
