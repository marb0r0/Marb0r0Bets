import assert from "node:assert/strict";
import test from "node:test";
import { calledOff, overdue, percentText, sideMarket } from "./percentagem.ts";
import { ptNames } from "../pt/nomes.ts";
test("a meio do jogo nada é 0% nem 100%", () => assert.deepEqual([0.9991, 0.001, 0.505, 0.994].map(percentText), [">99%", "<1%", "51%", "99%"]));
test("um jogo cancelado não é um jogo terminado", () => assert.deepEqual(["Postponed", "Canceled", "Adiado", "FT", "Terminado"].map(calledOff), [true, true, true, false, false]));
test("cantos e cartões ficam para o fim", () => assert.deepEqual([sideMarket({ category: "Cantos" }), sideMarket({ category: "Total de golos" })], [true, false]));
test("o râguebi não é a 2.ª liga inglesa", () => assert.deepEqual([ptNames("United Rugby Championship"), ptNames("Championship")], ["United Rugby Championship", "2.ª Liga Inglesa"]));

test("nomes de equipas com o nome de um país lá dentro ficam como são", () => {
  assert.equal(ptNames("New York Jets – New England Patriots"), "New York Jets – New England Patriots");
  assert.equal(ptNames("New South Wales Waratahs"), "New South Wales Waratahs");
  assert.equal(ptNames("New Mexico United"), "New Mexico United");
  assert.equal(ptNames("England – Wales"), "Inglaterra – País de Gales");
  assert.equal(ptNames("New Zealand"), "Nova Zelândia");
});
test("um jogo que passou da hora sem começar deixa de ser um próximo jogo", () => {
  const now = Date.parse("2026-12-28T17:35:00Z"), at = (kickoff: string, phase = "pre") => overdue({ phase, kickoff }, now);
  assert.deepEqual([at("2026-12-28T16:00:00Z"), at("2026-12-28T17:30:00Z"), at("2026-12-28T18:00:00Z"), at("2026-12-28T16:00:00Z", "in")], [true, false, false, false]);
});
