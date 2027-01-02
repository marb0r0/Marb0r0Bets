import assert from "node:assert/strict";
import test from "node:test";
import { groupTypes, pausedTypes, recovered, typeStates, type TypeRow } from "./tipos.ts";

type Row = TypeRow & { tipo: string };
let clock = Date.parse("2026-12-27T15:00:00Z");
const rows = (hits: string, probability = 0.75, tipo = "golos"): Row[] => [...hits].map((h) => { clock += 600_000; const at = new Date(clock).toISOString(); return { tipo, probability, won: h === "1", kickoff: at, fim: at }; });
const states = (real: Row[], off: Row[] = []) => typeStates(real, off, (r) => r.tipo);

test("um tipo que falha mais do que o azar explica fica em pausa; poucas falhas não chegam", () => {
  assert.equal(pausedTypes(states(rows("0011"))).size, 0, "quatro apostas não provam nada");
  assert.equal(pausedTypes(states(rows("111011011101"))).size, 0);
  const [bad] = states([...rows("1101001010110"), ...rows("1111", 0.75, "dupla")]);
  assert.equal(bad.tipo, "golos");
  assert.deepEqual([bad.total.certas, bad.total.n], [7, 13]);
  assert.ok(bad.pausa);
});
test("só volta quando o teste cumpre o que promete e acerta mais do que quando parou", () => {
  const real = rows("10010010"), weak = rows("1101001101"), good = rows("1111111111111111");
  assert.equal(pausedTypes(states(real, weak)).has("golos"), true, "6 em 10 é melhor do que antes, mas menos do que o prometido");
  assert.equal(states(real, weak)[0].pausa?.teste.n, 10);
  assert.equal(pausedTypes(states(real, [...weak, ...good])).size, 0);
  assert.equal(recovered({ n: 9, certas: 9, previstas: 7 }, { n: 8, certas: 3, previstas: 6 }), false, "faltam jogos de teste");
});
test("depois de voltar recomeça do zero e pode parar outra vez", () => {
  const first = rows("10010010"), off = rows("1".repeat(20)), again = rows("0010010010");
  assert.equal(pausedTypes(states([...first, ...again], off)).has("golos"), true);
  assert.equal(pausedTypes(states([...first, ...rows("11101111")], off)).size, 0);
});
test("testes feitos antes da pausa não contam para voltar", () => {
  const early = rows("111111111111"), real = rows("10010010");
  assert.equal(pausedTypes(states(real, early)).has("golos"), true);
});

test("cumprir à justa não chega para voltar", () => {
  assert.equal(recovered({ n: 20, certas: 15, previstas: 15 }, { n: 8, certas: 3, previstas: 6 }, 1.9), false);
  assert.equal(recovered({ n: 20, certas: 16, previstas: 15 }, { n: 8, certas: 3, previstas: 6 }, 1.9), true);
});

test("os tipos parecidos juntam-se na vista, sem perder nenhuma aposta", () => {
  const list = [...rows("1101"), ...rows("10", 0.5, "golos+"), ...rows("111", 0.7, "poucos"), ...rows("10", 0.6, "vence"), ...rows("1", 0.3, "hockey++"), ...rows("11", 0.7, "hockey")], groups = groupTypes(states(list));
  assert.deepEqual(groups.map((g) => [g.nome, g.certas, g.n, g.partes.length]), [["Golos", 7, 9, 3], ["Hóquei no gelo", 3, 3, 2], ["Quem vence", 1, 2, 1]]);
  assert.equal(groups.reduce((s, g) => s + g.n, 0), list.length);
});
