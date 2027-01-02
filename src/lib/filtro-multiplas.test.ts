import assert from "node:assert/strict";
import test from "node:test";
import { ANY_FILTER, filterMultis, multiTally, sportsOfMultis } from "./filtro-multiplas.ts";
import type { Multi, MultiLeg } from "./multiplas.ts";

const leg = (match: string, title: string, probability: number, more: Partial<MultiLeg> = {}): MultiLeg => ({ matchId: match, match, kickoff: "2027-01-01T20:00:00Z", market: "1", title, probability, ...more });
const multi = (id: string, pernas: MultiLeg[], more: Partial<Multi> = {}): Multi => ({ id, day: id.slice(0, 10), em: "2027-01-01T09:00:00Z", pernas, ...more });
const LIST = [
  multi("2027-01-01|1", [leg("Atlético – Porto", "Porto vence", 0.85), leg("Jazz – Kings", "Jazz vence", 0.85, { sport: "basketball" })], { won: true }),
  multi("2027-01-01|A1", [leg("Benfica – Braga", "Benfica vence", 0.4), leg("Lille – Nice", "Lille vence", 0.4)], { won: false }),
  multi("2027-01-02|G1", [leg("Benfica – Porto", "Mais de 1,5 golos", 0.6)]),
  multi("2027-01-02|2", [leg("Roma – Lazio", "Roma vence", 0.8)], { nula: true }),
];
const ids = (f: Partial<typeof ANY_FILTER>) => filterMultis(LIST, { ...ANY_FILTER, ...f }).map((m) => m.id.slice(8));
test("cada filtro escolhe as suas, e juntos apertam", () => {
  assert.equal(ids({}).length, 4);
  assert.deepEqual([ids({ tipo: "seguras" }), ids({ tipo: "altas" }), ids({ tipo: "grandes" })], [["01|1", "02|2"], ["01|A1"], ["02|G1"]]);
  assert.deepEqual([ids({ estado: "aberta" }), ids({ estado: "certa" }), ids({ estado: "errada" })], [["02|G1"], ["01|1"], ["01|A1"]]);
  assert.deepEqual([ids({ desporto: "basketball" }), ids({ odd: 5 }), ids({ odd: 5, estado: "certa" })], [["01|1"], ["01|A1"], []]);
});
test("a procura não liga a acentos e pede as palavras no mesmo jogo", () => {
  assert.deepEqual([ids({ texto: "atletico" }), ids({ texto: "benfica porto" }), ids({ texto: "lille braga" }), ids({ texto: "múltipla alta" })], [["01|1"], ["02|G1"], [], ["01|A1"]]);
});
test("as que não contam ficam fora das contas", () => {
  assert.deepEqual(multiTally(LIST), { total: 4, certas: 1, erradas: 1, abertas: 1 });
  assert.deepEqual(sportsOfMultis(LIST), ["football", "basketball"]);
});
