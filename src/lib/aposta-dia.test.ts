import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { blank } from "../../scripts/aprender.ts";
import { chooseDayBet, dayBetCandidates, dayBetPrice, type DayPrices, dayBetView, paysOff, updateDayBets, type DayBet } from "./aposta-dia.ts";
import { anchorMatchToMarket, type MatchView } from "./football.ts";
import { checkSeals, sealBlock } from "./selo.ts";
import { dayPicksHeader, formatDayPicks } from "./telegram-escolhas.ts";

const NOW = Date.parse("2026-12-26T08:00:00Z"), DAY = "2026-12-26";
const game = (id: string, odds: [number, number, number] | null, over: Partial<MatchView> = {}): MatchView => anchorMatchToMarket({
  ...blank("eng.1", { home: `Casa ${id}`, away: `Fora ${id}`, kickoff: "2026-12-26T15:00Z" }), id, league: "Premier League", book: "DraftKings",
  odds: odds && { home: odds[0], draw: odds[1], away: odds[2] }, ...over,
});
const none = new Set<string>();
/** Uma casa a pagar um pouco mais do que a referência, que é quando há aposta. */
const pays = (list: Record<string, number>): DayPrices => Object.fromEntries(Object.entries(list).map(([key, odd]) => [key, { casa: "Betano", odd }]));

test("aposta do dia: só entra quando uma casa paga pelo menos o preço justo", () => {
  const cheap = game("a", [1.5, 4.6, 7.2]), dear = game("b", [1.5, 4.1, 5.8]), away = game("c", [8, 5, 1.2]), list = [dear, away, cheap];
  assert.equal(dayBetCandidates(list, DAY, NOW)[0].matchId, "a");
  const bet = chooseDayBet(list, DAY, NOW, pays({ "a|1": 1.57 }))!;
  assert.deepEqual([bet.matchId, bet.market, bet.title, bet.odds, bet.livro, bet.tier], ["a", "1", "Casa a vence", 1.57, "Betano", "normais"]);
  assert.equal(chooseDayBet([game("d", [6.5, 4.6, 1.5])], DAY, NOW, pays({ "d|2": 1.58 }))?.title, "Fora d vence");
  // Comparou-se e ninguém paga o justo, ou o preço é bom demais para ser verdade.
  assert.equal(chooseDayBet(list, DAY, NOW, pays({ "a|1": 1.5 })), null);
  assert.equal(chooseDayBet(list, DAY, NOW, pays({ "a|1": 1.9 })), null);
});

test("aposta do dia: sem comparação de casas, só se decide perto do primeiro jogo", () => {
  const one = game("a", [1.5, 4.6, 7.2]), start = Date.parse(one.kickoff);
  assert.equal(chooseDayBet([one], DAY, start - 5 * 3_600_000), null);
  assert.equal(chooseDayBet([one], DAY, start - 3_600_000)?.odds, 1.5);
});

test("aposta do dia: com margem a mais não há aposta, e a melhor odd à vista diz se compensa", () => {
  assert.equal(chooseDayBet([game("e", [6, 4.1, 1.45])], DAY, NOW), null);
  const bet = { odds: 1.38, livro: "DraftKings", probability: 0.707 };
  assert.deepEqual(dayBetPrice(bet), { odd: 1.38, casa: "DraftKings", chega: false });
  assert.deepEqual(dayBetPrice(bet, { casa: "Betano", odd: 1.45 }), { odd: 1.45, casa: "Betano", chega: true });
});

test("aposta do dia: sem jogo que cumpra a regra não há aposta", () => {
  const good: [number, number, number] = [1.5, 4.5, 7];
  assert.equal(chooseDayBet([game("a", null), game("b", [2.4, 3.3, 3]), game("c", good, { leagueId: "bhr.1" }), game("d", good, { kickoff: "2026-12-26T07:00Z" }), game("e", good, { kickoff: "2026-12-27T15:00Z" })], DAY, NOW), null);
});

test("aposta do dia: não muda durante o dia, acompanha a odd e fecha com o resultado", () => {
  const first = updateDayBets([], [game("a", [1.5, 4.5, 7])], none, NOW, 60, pays({ "a|1": 1.58 }));
  const later = updateDayBets(first, [game("a", [1.45, 4.6, 7.4]), game("b", [1.5, 4.9, 8])], none, NOW + 3_600_000, 60);
  assert.deepEqual(later.map((p) => [p.matchId, p.odds, p.livro]), [["a", 1.58, "Betano"]]);
  const played = { ...game("a", null), phase: "post", detail: "FT", homeScore: 2, awayScore: 0 } as MatchView, end = NOW + 10 * 3_600_000;
  const done = updateDayBets(later, [played], none, end, 60);
  assert.deepEqual([done.length, done[0].won, done[0].score, done[0].odds], [1, true, "2–0", 1.58]);
  assert.equal(updateDayBets(later, [{ ...played, detail: "AET" }], none, end, 60)[0].won, undefined);
  assert.deepEqual(dayBetView(done, "2026-12-27"), { bet: null, last: done[0] });
  assert.equal(dayBetView(done, DAY).last, null);
});

test("aposta do dia: um jogo adiado dá lugar a outro", () => {
  const first = updateDayBets([], [game("a", [1.5, 4.5, 7])], none, NOW, 60, pays({ "a|1": 1.58 }));
  assert.deepEqual(updateDayBets(first, [game("b", [1.5, 4.4, 6.8])], new Set(["a"]), NOW, 60, pays({ "b|1": 1.58 })).map((p) => p.matchId), ["b"]);
});

test("aposta do dia: entra no selo e no bot", () => {
  const destaques = updateDayBets([], [game("a", [1.5, 4.5, 7])], none, NOW, 60, pays({ "a|1": 1.58 })) as DayBet[], hash = (text: string) => createHash("sha256").update(text).digest("hex");
  const data = { livros: {}, escolhas: [], destaques }, block = sealBlock(hash, [], data, NOW)!;
  assert.ok(block.itens["e|dia|a"]);
  assert.deepEqual(checkSeals(hash, [block], data).alterados, []);
  assert.deepEqual(checkSeals(hash, [block], { ...data, destaques: [{ ...destaques[0], odds: 9 }] }).alterados.length, 1);
  const file = { em: "", desde: "", destaques, escolhas: [{ ...destaques[0], tier: "normais" as const, matchId: "z" }] };
  assert.match(formatDayPicks(file, DAY)!, /⭐ \*Aposta do dia\*[\s\S]*Betano paga 1,58/);
  assert.match(dayPicksHeader(file, DAY).join("\n"), /Aposta do dia[\s\S]*Escolhas do dia/);
  assert.doesNotMatch(formatDayPicks({ ...file, destaques: undefined }, DAY)!, /⭐/);
  assert.equal(paysOff({ odds: 1.5, probability: 0.7 }), true);
  assert.equal(paysOff({ odds: 1.5, probability: 0.65 }), false);
});

test("aposta do dia: procura primeiro até 1,40 e só depois as de odd mais alta", () => {
  const safe = game("a", [1.3, 5.8, 10]), other = game("b", [1.5, 4.6, 7.2]);
  assert.deepEqual(dayBetCandidates([other, safe], DAY, NOW).map((b) => b.matchId), ["a", "b"]);
  assert.equal(chooseDayBet([other, safe], DAY, NOW, pays({ "a|1": 1.35, "b|1": 1.58 }))?.matchId, "a");
  assert.equal(chooseDayBet([other, safe], DAY, NOW, pays({ "a|1": 1.3, "b|1": 1.58 }))?.matchId, "b", "a mais segura não paga o justo");
});

test("aposta do dia: com casas por comparar espera, para não trocar a melhor pela primeira", () => {
  const safe = game("a", [1.3, 5.8, 10]), other = game("b", [1.5, 4.6, 7.2]), list = [other, safe], start = Date.parse(safe.kickoff);
  assert.equal(chooseDayBet(list, DAY, NOW, pays({ "b|1": 1.58 })), null);
  assert.equal(chooseDayBet(list, DAY, start - 3_600_000, pays({ "b|1": 1.58 }))?.matchId, "b");
});
