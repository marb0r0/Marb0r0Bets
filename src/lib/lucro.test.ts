import assert from "node:assert/strict";
import test from "node:test";
import { gainOf, lacksProfit, profitBySport, profitCurve, profitOf, updateCounts, type CountFile } from "./contagem.ts";

const NOW = Date.parse("2027-01-02T12:00:00Z");
const pick = (day: string, won: boolean | undefined, odds: number, more: object = {}) => ({ day, kickoff: `${day}T18:00:00Z`, won, odds, probability: 1 / odds, ...more });
test("lucro com uma unidade em cada aposta; por decidir e anuladas não contam", () => {
  assert.deepEqual(gainOf([pick("2027-01-01", true, 1.5), pick("2027-01-01", false, 2), pick("2027-01-01", undefined, 3), pick("2027-01-01", true, 9, { nula: true })]), [2, -0.5, 0, 0]);
  assert.deepEqual(gainOf([pick("2027-01-01", true, 1.8, { casa: true }), pick("2027-01-01", false, 2)]), [2, -0.2, 1, 0.8], "o preço real de uma casa conta-se também à parte");
});
test("uma múltipla usa a odd mínima, sem os jogos que não contam", () => {
  assert.deepEqual(gainOf([{ day: "2027-01-01", won: true, pernas: [{ probability: 0.5 }, { probability: 0.5 }, { probability: 0.1, nula: true }] }]), [1, 3, 0, 0]);
});
test("soma por período e por tipo, e sem apostas não há percentagem", () => {
  const file = updateCounts(null, [pick("2026-12-30", true, 2), pick("2027-01-02", false, 2)], [], NOW, 60, [pick("2027-01-02", true, 1.5)]);
  assert.equal(profitOf(file, "sempre", "sempre").taxa, 0.5 / 3);
  assert.deepEqual([profitOf(file, "dia", "2027-01-02").taxa, profitOf(file, "sempre", "sempre", "f").taxa, profitOf(file, "sempre", "sempre", "x").taxa], [-0.25, 0, null]);
  assert.equal(profitOf(file, "sempre", "sempre").casa.taxa, null);
  assert.equal(profitOf(null, "sempre", "sempre").taxa, null);
});
test("um dia antigo, contado antes de haver lucro, recebe-o sem mudar a contagem", () => {
  const old: CountFile = { em: "", regra: 2, dias: { "2026-10-01": { x: [1, 1, 0] }, "2026-10-02": { x: [2, 1, 1] } } };
  assert.equal(lacksProfit(old, "x"), true);
  const next = updateCounts(old, [], [], NOW, 60, [], [pick("2026-10-01", true, 3), pick("2026-10-02", true, 3)]);
  assert.deepEqual(next.dias["2026-10-01"], { x: [1, 1, 0], g: { x: [1, 2, 0, 0] } });
  assert.equal(next.dias["2026-10-02"].g, undefined, "faltam apostas desse dia: um lucro a meio enganava");
});
test("a curva acumula dia a dia, salta os dias sem apostas decididas e acaba no total", () => {
  const file = updateCounts(null, [pick("2026-12-30", true, 2), pick("2026-12-31", undefined, 2), pick("2027-01-01", false, 2), pick("2027-01-02", false, 2)], [], NOW);
  assert.deepEqual(profitCurve(file), [{ dia: "2026-12-30", n: 1, taxa: 1 }, { dia: "2027-01-01", n: 2, taxa: 0 }, { dia: "2027-01-02", n: 3, taxa: -1 / 3 }]);
  assert.equal(profitCurve(file).at(-1)!.taxa, profitOf(file, "sempre", "sempre").taxa);
  assert.deepEqual(profitCurve(null), []);
});

test("lucro por desporto: soma o mesmo que o total das simples, e diz quantas antigas faltam", () => {
  const nba = { sport: "basketball" as const }, file = updateCounts(null, [pick("2027-01-01", true, 2), pick("2027-01-02", false, 2)], [pick("2027-01-01", false, 1.5, nba)], NOW, 60, [pick("2027-01-02", true, 1.8, nba)], [], [pick("2027-01-02", true, 1.5, { fonte: "nhl" })]), { linhas, faltam } = profitBySport(file, "sempre", "sempre");
  assert.deepEqual(linhas.map((s) => [s.sport, s.n, Number(s.taxa!.toFixed(3))]), [["football", 2, 0], ["basketball", 2, -0.1], ["hockey", 1, 0.5]]);
  assert.equal(faltam, 0);
  const all = profitOf(file, "sempre", "sempre"), sum = linhas.reduce((s, x) => s + x.taxa! * x.n, 0);
  assert.ok(Math.abs(all.taxa! * all.n - sum) < 1e-9);
  const old: CountFile = { em: "", regra: 2, dias: { "2026-08-01": { f: [3, 2, 1], g: { f: [3, 1, 0, 0] }, d: { football: [3, 2, 1] } } } };
  assert.deepEqual(profitBySport(old, "sempre", "sempre"), { linhas: [], faltam: 3 });
  assert.deepEqual(updateCounts(old, [pick("2026-08-01", true, 2)], [], NOW).dias["2026-08-01"].gd, undefined, "uma lista incompleta não serve");
  assert.deepEqual(updateCounts(old, [pick("2026-08-01", true, 2), pick("2026-08-01", true, 2), pick("2026-08-01", false, 2)], [], NOW).dias["2026-08-01"].gd, { football: [3, 1, 0, 0] });
});
