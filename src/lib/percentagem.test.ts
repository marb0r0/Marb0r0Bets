import assert from "node:assert/strict";
import test from "node:test";
import { calledOff, percentText, sideMarket } from "./percentagem.ts";
import { ptNames } from "../pt/nomes.ts";
test("a meio do jogo nada é 0% nem 100%", () => assert.deepEqual([0.9991, 0.001, 0.505, 0.994].map(percentText), [">99%", "<1%", "51%", "99%"]));
test("um jogo cancelado não é um jogo terminado", () => assert.deepEqual(["Postponed", "Canceled", "Adiado", "FT", "Terminado"].map(calledOff), [true, true, true, false, false]));
test("cantos e cartões ficam para o fim", () => assert.deepEqual([sideMarket({ category: "Cantos" }), sideMarket({ category: "Total de golos" })], [true, false]));
test("o râguebi não é a 2.ª liga inglesa", () => assert.deepEqual([ptNames("United Rugby Championship"), ptNames("Championship")], ["United Rugby Championship", "2.ª Liga Inglesa"]));
