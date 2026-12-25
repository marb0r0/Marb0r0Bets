import assert from "node:assert/strict";
import test from "node:test";
import { slimBoard } from "../../server/handlers/football-board.ts";
import { duel, findClubs, rankClubs } from "./duelo.ts";
import type { Board } from "./football.ts";
import { splitClubs } from "./telegram-escolhas.ts";

const clubs = rankClubs({ em: "x", clubes: { "por|Benfica": [1880, 70], "esp|Real Madrid": [2075, 79], "esp|Atlético Madrid": [1909, 85], "por|Sporting CP": [1847, 76], "esp|Sporting Gijón": [1625, 60], "por|Recém-chegado": [1300, 3], "xyz|Outro": [1900, 90] } });

test("duelo: quem é mais forte tem mais hipóteses, o campo neutro tira o fator casa e as contas somam 100%", () => {
  const [home, away] = [clubs.find((c) => c.name === "Benfica")!, clubs.find((c) => c.name === "Real Madrid")!];
  const there = duel(home, away, false), neutral = duel(home, away, true);
  assert.ok(there.home > neutral.home && neutral.away > neutral.home);
  assert.ok(Math.abs(there.home + there.draw + there.away - 1) < 1e-9);
  assert.ok(Math.abs(duel(home, home, true).home - duel(home, home, true).away) < 1e-9);
});

test("duelo: encontra clubes sem acentos e separa os dois nomes", () => {
  assert.ok(!clubs.some((c) => c.name === "Recém-chegado" || c.name === "Outro"), "poucos jogos ou país desconhecido ficam de fora");
  assert.deepEqual([findClubs(clubs, "atletico")[0].name, findClubs(clubs, "sporting")[0].name, findClubs(clubs, "x").length], ["Atlético Madrid", "Sporting CP", 0]);
  const names = (text: string) => splitClubs(clubs, text)?.map((c) => c.name) ?? null;
  assert.deepEqual(names("benfica - real madrid"), ["Benfica", "Real Madrid"]);
  assert.deepEqual(names("Real Madrid Benfica"), ["Real Madrid", "Benfica"]);
  assert.deepEqual(names("atletico madrid vs sporting"), ["Atlético Madrid", "Sporting CP"]);
  assert.equal(names("benfica"), null);
  assert.equal(names("benfica - benfica"), null);
});

test("quadro mais leve: quatro casas chegam e os inteiros e textos não mudam", () => {
  const board = { generatedAt: "2026-12-25T10:00:00.000Z", matches: [{ id: "1", homeXg: 1.23456789, homeScore: 2, odds: null }], source: "", failedLeagues: [] } as unknown as Board;
  assert.deepEqual(slimBoard(board), { ...board, matches: [{ id: "1", homeXg: 1.2346, homeScore: 2, odds: null }] });
});
