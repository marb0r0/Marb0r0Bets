import test from "node:test";
import assert from "node:assert/strict";
import { betNow, isExtraTime, ownBets, type BetGame } from "./aposta-agora.ts";
import { betNews } from "./avisos-regras.ts";

const game = (h: number, a: number, phase: BetGame["phase"] = "in", part: Partial<BetGame> = {}): BetGame => ({ sport: "football", phase, home: { name: "Benfica", score: h }, away: { name: "Braga", score: a }, ...part });
const bet = (mercado: string, selecao = mercado) => ({ mercado, selecao });
test("só diz ganha ou perdida quando já nada a pode mudar", () => {
  assert.equal(betNow(bet("Over 2,5"), game(2, 0)), null);
  assert.equal(betNow(bet("Over 2,5"), game(2, 1)), true);
  assert.equal(betNow(bet("Under 2,5"), game(2, 1)), false);
  assert.equal(betNow(bet("Under 2,5"), game(1, 1)), null);
  assert.equal(betNow(bet("1", "Benfica"), game(4, 0)), null, "quem vai à frente ainda não ganhou");
  assert.equal(betNow(bet("1", "Benfica"), game(1, 0, "post")), true);
  assert.equal(betNow(bet("Over 2,5"), game(2, 1, "post", { extra: true })), null, "com prolongamento não se arrisca");
  assert.equal(betNow({ mercado: "Mais de 215,5", selecao: "Mais de 215,5 pontos" }, game(110, 108, "in", { sport: "basketball" })), true);
});
test("reconhece prolongamento e jogos que não contam", () => {
  for (const t of ["AET", "Pens", "Adiado", "105'"]) assert.equal(isExtraTime(t), true, t);
  for (const t of ["FT", "90'+4'", "45'"]) assert.equal(isExtraTime(t), false, t);
});
test("avisa uma vez, quando a aposta fica decidida", () => {
  const bets = ownBets([{ matchId: "9", market: "Over 1,5", selection: "Mais de 1,5 golos" }], [{ matchId: "9", market: "Over 1,5", selection: "Mais de 1,5 golos" }]);
  assert.equal(bets.length, 1);
  const now = { id: "9", leagueId: "por.1", league: "Liga", start: "2026-12-27T20:00:00Z", when: "60'", ...game(2, 0), sport: "football" as const, home: { name: "Benfica", logo: null, score: 2 }, away: { name: "Braga", logo: null, score: 0 } };
  const news = betNews(bets, { h: 1, a: 0, f: "in" }, now);
  assert.deepEqual([news[0].kind, news[0].alert?.title, news[0].alert?.aposta?.ganha], ["aposta", "Aposta ganha", true]);
  assert.equal(betNews(bets, { h: 2, a: 0, f: "in" }, now).length, 0);
  assert.equal(betNews(bets, undefined, now).length, 0);
});
