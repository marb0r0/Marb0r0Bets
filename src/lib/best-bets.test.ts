import assert from "node:assert/strict";
import test from "node:test";
import type { PreMatchMarketOpportunity } from "./agent-engine.ts";
import { bestBets, readableBet } from "./best-bets.ts";

const bet = (selection: string, probability: number, bookOdds: number | null = null) =>
  ({ id: selection, selection, probability, bookOdds, fairOdds: Number((1 / probability).toFixed(2)) }) as unknown as PreMatchMarketOpportunity;

test("as apostas leem-se sem abreviaturas", () => {
  assert.equal(readableBet("Sporting CP +3,5 rem. enquadrados"), "Sporting CP: mais de 3,5 remates à baliza");
  assert.equal(readableBet("Sporting CP +4,5 cantos"), "Sporting CP: mais de 4,5 cantos");
  assert.equal(readableBet("Sporting CP vence por 2+ (1 golo devolve)"), "Sporting CP vence por 2 ou mais (por 1, devolvem o dinheiro)");
  assert.equal(readableBet("Mais de 2,5 golos @ 1.90"), "Mais de 2,5 golos");
});

test("não repete a linha mais segura e só diz que compensa com odd acima da justa", () => {
  const list = bestBets([bet("Mais de 1,5 golos @ 1.20", 0.9, 1.2), bet("Braga marca 2+ golos", 0.8), bet("Vitória Braga", 0.6, 1.8), bet("Empate", 0.2, 4)], "Mais de 1,5 golos");
  assert.deepEqual(list.map((b) => b.title), ["Braga marca 2 ou mais golos", "Vitória Braga", "Empate"]);
  assert.deepEqual(list.map((b) => b.pays), [null, true, false]);
});
