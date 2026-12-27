import assert from "node:assert/strict";
import test from "node:test";
import { cutOf, experienceOf, marketCuts, suspended } from "./experiencia.ts";

const rows = (market: string, n: number, won: number, probability: number) => Array.from({ length: n }, (_, i) => ({ market, probability, won: i < won }));
test("quem falhou mais do que o previsto perde confiança, quem acertou não ganha", () => {
  assert.equal(cutOf(rows("a", 20, 18, 0.75), 20), 0);
  assert.ok(Math.abs(cutOf(rows("a", 8, 3, 0.75), 20) - 3 / 28) < 1e-9);
  assert.equal(cutOf([], 20), 0);
});
test("o tipo que falhou paga mais do que os outros, e a prova acaba às cem apostas", () => {
  const e = experienceOf([...rows("golos", 8, 3, 0.76), ...rows("dupla", 6, 5, 0.77)], (r) => r.market);
  assert.ok(e.trial && e.cut("golos") > e.cut("dupla"));
  assert.equal(experienceOf(rows("golos", 100, 76, 0.76), (r) => r.market).trial, false);
});
test("ambas marcam com 3 certas em 12 fica suspenso; poucos casos não suspendem", () => {
  assert.deepEqual([...suspended([...rows("BTTS — Sim", 12, 3, 0.53), ...rows("Over 1,5", 9, 6, 0.79)])], ["BTTS — Sim"]);
  assert.ok((marketCuts(rows("Over 1,5", 9, 6, 0.79)).get("Over 1,5") ?? 0) > 0.03);
});
