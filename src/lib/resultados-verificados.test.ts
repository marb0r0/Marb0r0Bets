import assert from "node:assert/strict";
import test from "node:test";
import { applyManual, isManual, mergeManual } from "./resultado-manual.ts";
import { unsolvable, VERIFIED } from "./resultados-verificados.ts";

const NOW = Date.parse("2027-01-05T12:00:00Z"), bet = (days: number, more: object = {}) => ({ matchId: "1", title: "X", kickoff: new Date(NOW - days * 86_400_000).toISOString(), ...more });
test("os resultados confirmados à mão são válidos e fecham as apostas", () => {
  assert.ok(VERIFIED.every(isManual));
  const open = VERIFIED.map((m) => { const [matchId, title] = m.chave.split("|"); return { matchId, title } as { matchId: string; title: string; won?: boolean; nula?: boolean }; });
  assert.deepEqual(applyManual(open, VERIFIED).map((p) => [p.won, p.nula]), [[true, undefined], [true, undefined], [undefined, true]]);
  const own = { ...VERIFIED[2], nula: undefined, won: true, de: "dono" as const, em: "2027-01-01T00:00:00Z" };
  assert.equal(mergeManual(VERIFIED, [own]).find((m) => m.chave === own.chave)?.won, true, "o administrador vale mais");
});
test("o que ninguém sabe decidir deixa de contar ao fim de dias, e nunca antes", () => {
  assert.equal(unsolvable([bet(1.9, { estat: "cedo" }), bet(5, { estat: "pontos" }), bet(9, { won: false }), bet(9, { nula: true })], NOW).length, 0);
  assert.deepEqual(unsolvable([bet(2.1, { estat: "cedo" }), bet(6.1, { estat: "pontos" })], NOW).map((m) => [m.nula, m.de]), [[true, "fonte"], [true, "fonte"]]);
});
