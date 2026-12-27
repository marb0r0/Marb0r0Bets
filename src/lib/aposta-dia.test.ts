import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { blank } from "../../scripts/aprender.ts";
import { chooseDayBet, dayBetPrice, dayBetView, paysOff, updateDayBets, type DayBet } from "./aposta-dia.ts";
import { anchorMatchToMarket, type MatchView } from "./football.ts";
import { checkSeals, sealBlock } from "./selo.ts";
import { dayPicksHeader, formatDayPicks } from "./telegram-escolhas.ts";

const NOW = Date.parse("2026-12-26T08:00:00Z"), DAY = "2026-12-26";
const game = (id: string, odds: [number, number, number] | null, over: Partial<MatchView> = {}): MatchView => anchorMatchToMarket({
  ...blank("eng.1", { home: `Casa ${id}`, away: `Fora ${id}`, kickoff: "2026-12-26T15:00Z" }), id, league: "Premier League", book: "DraftKings",
  odds: odds && { home: odds[0], draw: odds[1], away: odds[2] }, ...over,
});
const none = new Set<string>();

test("aposta do dia: vitória com odd real de 1,25 a 1,60, no jogo com menos margem", () => {
  const cheap = game("a", [1.5, 4.6, 7.2]), dear = game("b", [1.5, 4.1, 5.8]), away = game("c", [8, 5, 1.2]);
  const bet = chooseDayBet([dear, away, cheap], DAY, NOW)!;
  assert.deepEqual([bet.matchId, bet.market, bet.title, bet.odds, bet.livro, bet.tier], ["a", "1", "Casa a vence", 1.5, "DraftKings", "normais"]);
  assert.equal(chooseDayBet([game("d", [6.5, 4.6, 1.5])], DAY, NOW)?.title, "Fora d vence");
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
  const first = updateDayBets([], [game("a", [1.5, 4.5, 7])], none, NOW, 60);
  const later = updateDayBets(first, [game("a", [1.45, 4.6, 7.4]), game("b", [1.5, 4.9, 8])], none, NOW + 3_600_000, 60);
  assert.deepEqual(later.map((p) => [p.matchId, p.odds]), [["a", 1.45]]);
  const played = { ...game("a", null), phase: "post", detail: "FT", homeScore: 2, awayScore: 0 } as MatchView, end = NOW + 10 * 3_600_000;
  const done = updateDayBets(later, [played], none, end, 60);
  assert.deepEqual([done.length, done[0].won, done[0].score, done[0].odds], [1, true, "2–0", 1.45]);
  assert.equal(updateDayBets(later, [{ ...played, detail: "AET" }], none, end, 60)[0].won, undefined);
  assert.deepEqual(dayBetView(done, "2026-12-27"), { bet: null, last: done[0] });
  assert.equal(dayBetView(done, DAY).last, null);
});

test("aposta do dia: um jogo adiado dá lugar a outro", () => {
  const first = updateDayBets([], [game("a", [1.5, 4.5, 7])], none, NOW, 60);
  assert.deepEqual(updateDayBets(first, [game("b", [1.5, 4.4, 6.8])], new Set(["a"]), NOW, 60).map((p) => p.matchId), ["b"]);
});

test("aposta do dia: entra no selo e no bot", () => {
  const destaques = updateDayBets([], [game("a", [1.5, 4.5, 7])], none, NOW, 60) as DayBet[], hash = (text: string) => createHash("sha256").update(text).digest("hex");
  const data = { livros: {}, escolhas: [], destaques }, block = sealBlock(hash, [], data, NOW)!;
  assert.ok(block.itens["e|dia|a"]);
  assert.deepEqual(checkSeals(hash, [block], data).alterados, []);
  assert.deepEqual(checkSeals(hash, [block], { ...data, destaques: [{ ...destaques[0], odds: 9 }] }).alterados.length, 1);
  const file = { em: "", desde: "", destaques, escolhas: [{ ...destaques[0], tier: "normais" as const, matchId: "z" }] };
  assert.match(formatDayPicks(file, DAY)!, /⭐ \*Aposta do dia\*[\s\S]*DraftKings paga 1,50/);
  assert.match(dayPicksHeader(file, DAY).join("\n"), /Aposta do dia[\s\S]*Escolhas do dia/);
  assert.doesNotMatch(formatDayPicks({ ...file, destaques: undefined }, DAY)!, /⭐/);
  assert.equal(paysOff({ odds: 1.5, probability: 0.7 }), true);
  assert.equal(paysOff({ odds: 1.5, probability: 0.65 }), false);
});
