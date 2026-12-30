import assert from "node:assert/strict";
import test from "node:test";
import { bestOfMine, myBook, priceKey, readPrices } from "./casas.ts";
import { periods, updateCounts, type CountFile } from "./contagem.ts";
import { longBraked, type SavedPick } from "./day-picks.ts";
import { boardOfDay, type Board, type MatchView } from "./football.ts";
import { gameDay, onGameDay, plays } from "./hora.ts";
import { ownBooks } from "../../server/handlers/casas.ts";

const NOW = Date.parse("2026-12-30T01:00:00Z");
test("uma aposta conta no dia em que o jogo começa em Portugal, das 00:00 às 23:59", () => {
  assert.equal(gameDay({ day: "2026-12-29", kickoff: "2026-12-30T00:00Z" }), "2026-12-30");
  assert.equal(gameDay({ day: "2026-12-30", kickoff: "2026-12-29T23:59Z" }), "2026-12-29");
  // No verão a hora de Portugal vai uma à frente.
  assert.equal(gameDay({ day: "2026-07-01", kickoff: "2026-07-01T23:30Z" }), "2026-07-02");
  assert.equal(gameDay({ day: "2026-12-29", kickoff: "sem hora" }), "2026-12-29");
  const list = [{ day: "2026-12-30", kickoff: "2026-12-30T20:00Z" }];
  assert.equal(onGameDay(list)[0], list[0]);
});
test("a mesma noite deixa de contar em dois dias e a contagem antiga refaz-se", () => {
  const old = { em: "", dias: { "2026-12-29": { m: [2, 1, 0], v: [1, 0, 0] }, "2026-12-30": { v: [1, 1, 0] } } } as CountFile;
  const sports = [{ day: "2026-12-29", kickoff: "2026-12-30T00:00Z", won: true, sport: "basketball" as const }, { day: "2026-12-29", kickoff: "2026-12-29T20:00Z", sport: "hockey" as const }];
  const live = [{ day: "2026-12-29", kickoff: "2026-12-30T00:30Z", won: true }, { day: "2026-12-30", kickoff: "2026-12-29T23:00Z", won: false }];
  const file = updateCounts(old, [], sports, NOW, 60, live), of = (day: string) => { const p = periods(file, "dia", "tudo", "2026-12-30").find((x) => x.key === day)!; return [p.launched, p.won, p.lost]; };
  assert.deepEqual([of("2026-12-29"), of("2026-12-30")], [[2, 0, 1], [2, 2, 0]]);
  // Entra mais uma ao vivo: a conta do dia sobe logo, sem repetir as outras.
  const next = updateCounts(file, [], sports, NOW, 60, [...live, { day: "2026-12-30", kickoff: "2026-12-30T00:45Z" }]);
  assert.deepEqual(next.dias["2026-12-30"].v, [2, 1, 0]);
  assert.deepEqual(next.dias["2026-12-29"], file.dias["2026-12-29"]);
});
test("o quadro do futebol vai buscar à véspera os jogos da madrugada", () => {
  const board = (...games: Array<[string, string]>) => ({ matches: games.map(([id, kickoff]) => ({ id, kickoff }) as MatchView) }) as Board;
  const own = board(["tarde", "2026-12-30T20:00Z"], ["seguinte", "2026-12-31T00:30Z"]), before = board(["ontem", "2026-12-29T22:00Z"], ["madrugada", "2026-12-30T00:30Z"]);
  assert.deepEqual(boardOfDay("20261230", own, before).matches.map((m) => m.id), ["madrugada", "tarde"]);
  const whole = board(["tarde", "2026-12-30T20:00Z"]);
  assert.equal(boardOfDay("20261230", whole, null), whole);
});
test("só fica a odd mais alta das três casas, e as sem licença só para o dono", () => {
  const book = (name: string, odd: string) => ({ name, bets: [{ name: "Match Winner", values: [{ value: "Home", odd }] }] });
  const table = readPrices("football", [book("Betano", "2.00"), book("1xBet", "2.10"), book("Pinnacle", "2.40")], ""), offers = table.precos["1"].map(([at, odd]) => ({ casa: table.casas[at], odd, licenca: table.casas[at] === "Betano" }));
  assert.deepEqual([bestOfMine(offers, true)?.casa, bestOfMine(offers, false)?.casa, bestOfMine([offers[2]], true)], ["1xBet", "Betano", null]);
  assert.deepEqual(["BetAndYou", "Bet&You", "betandyou", "1XBET", "Bet365"].map(myBook), ["BetAndYou", "BetAndYou", "BetAndYou", "1xBet", null]);
});
test("a tabela que sai do servidor só leva as casas de quem pergunta", () => {
  const table = { em: "x", casas: ["Pinnacle", "1xBet", "Betano"], precos: { "1": [[0, 2.4], [1, 2.1], [2, 2]], X: [[0, 3]] } as Record<string, Array<[number, number]>> };
  assert.deepEqual(ownBooks(table, true), { em: "x", casas: ["1xBet", "Betano"], precos: { "1": [[0, 2.1], [1, 2]] } });
  assert.deepEqual(ownBooks(table, false), { em: "x", casas: ["Betano"], precos: { "1": [[0, 2]] } });
});
test("à noite, a lista de hoje inclui os jogos da madrugada seguinte", () => {
  const night = { day: "2026-12-31", kickoff: "2026-12-31T00:30Z" }, evening = Date.parse("2026-12-30T22:00Z");
  assert.deepEqual([plays(night, "2026-12-30", evening), plays(night, "2026-12-31", evening), plays(night, "2026-12-30", evening + 4 * 3_600_000), plays({ ...night, kickoff: "2026-12-31T20:00Z" }, "2026-12-30", evening)], [true, true, false, false]);
});
test("as apostas de odd alta também encontram preço nas casas", () => {
  const table = readPrices("football", [{ name: "Betano", bets: [{ name: "Result/Total Goals", values: [{ value: "Home/Over 2.5", odd: "2.6" }, { value: "Draw/Over 2.5", odd: "9" }] }, { name: "Total Goals/Both Teams To Score", values: [{ value: "o/yes 2.5", odd: "2.2" }] }, { name: "Win to Nil", values: [{ value: "Home", odd: "3.1" }] }] }], "");
  const odd = (market: string) => table.precos[priceKey({ market, title: "" }, "A", "B") ?? ""]?.[0][1];
  assert.deepEqual([odd("Casa & Over 2,5"), odd("BTTS & Over 2,5"), odd("Casa vence sem sofrer")], [2.6, 2.2, 3.1]);
});
test("as odds altas só travam depois de 100 casos a acertar claramente menos do que o prometido", () => {
  const list = (n: number, right: number) => Array.from({ length: n }, (_, i) => ({ grande: true, probability: 0.4, won: i < right }) as SavedPick);
  assert.deepEqual([longBraked(list(99, 0)), longBraked(list(100, 40)), longBraked(list(100, 32)), longBraked(list(100, 28))], [false, false, false, true]);
});
