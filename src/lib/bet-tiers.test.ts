import assert from "node:assert/strict";
import test from "node:test";
import { buildBetTiers, finalScoreMatrix, PER_TIER, TIERS, tierOf, type BetTiers } from "./bet-tiers.ts";
import { resolveBinaryMarketOutcome } from "./calibration.ts";
import { scoreMatrix, summarize, type LiveForecast, type MatchView } from "./football.ts";

const game = (homeXg: number, awayXg: number, extra: Partial<MatchView> = {}): MatchView => {
  const model = summarize(scoreMatrix(homeXg, awayXg, -0.09));
  return { id: "j", phase: "pre", home: "Braga", away: "Estoril", homeXg, awayXg, model, modelRaw: model, consensus: null, odds: null, marketTotal: null, ...extra } as unknown as MatchView;
};
const all = (tiers: BetTiers) => TIERS.flatMap(({ id }) => tiers[id]);

test("quatro apostas em cada nível nos jogos normais, sempre na faixa de odds certa", () => {
  for (let home = 0.7; home <= 2.6; home += 0.1) for (let away = 0.6; away <= 2; away += 0.1) {
    const tiers = buildBetTiers({ match: game(home, away) })!;
    for (const { id } of TIERS) {
      assert.equal(tiers[id].length, PER_TIER, `${id} ${home.toFixed(1)}-${away.toFixed(1)}`);
      for (const bet of tiers[id]) assert.equal(tierOf(bet.bookOdds ?? bet.fairOdds), id);
    }
    assert.equal(new Set(all(tiers).map((bet) => bet.title)).size, 12);
  }
});

test("nenhum par de apostas do mesmo jogo é impossível de acertar", () => {
  for (const [home, away] of [[1.4, 1.2], [2.3, 0.7], [0.9, 0.9], [0.8, 1.9]]) {
    const match = game(home, away);
    const matrix = finalScoreMatrix(match, null);
    const bets = all(buildBetTiers({ match })!);
    for (const a of bets) for (const b of bets) {
      const joint = matrix.flatMap((row, h) => row.map((p, x) => (resolveBinaryMarketOutcome(a.market, h, x) && resolveBinaryMarketOutcome(b.market, h, x) ? p : 0))).reduce((s, p) => s + p, 0);
      assert.ok(joint > 0.01, `${a.title} + ${b.title}`);
    }
  }
});

test("todas as apostas têm um mercado que a app sabe liquidar", () => {
  for (const bet of all(buildBetTiers({ match: game(1.5, 1.1) })!)) assert.notEqual(resolveBinaryMarketOutcome(bet.market, 1, 0), null, bet.market);
});

test("a odd conhecida decide o nível, e a da Betclic passa à frente", () => {
  const match = game(2.1, 0.8, { odds: { home: 1.4, draw: 5, away: 8 } });
  assert.equal(all(buildBetTiers({ match })!).find((bet) => bet.market === "1")?.bookOdds ?? 1.4, 1.4);
  const own = buildBetTiers({ match, betclic: { home: 1.2, updatedAt: "" } })!;
  assert.ok(!own.normais.some((bet) => bet.market === "1"));
});

test("ao vivo conta o resultado atual e deixa de fora o que já aconteceu", () => {
  const match = game(1.5, 1.1, { phase: "in" });
  const live = { minute: 60, score: { home: 1, away: 0 }, remainingXg: { home: 0.6, away: 0.4 }, probabilities: { home: 0.81, draw: 0.15, away: 0.04 } } as unknown as LiveForecast;
  const bets = all(buildBetTiers({ match, live })!);
  assert.equal(bets.length, 12);
  assert.ok(!bets.some((bet) => ["Over 0,5", "Casa over 0,5", "Fora sem perder"].includes(bet.market)));
  assert.ok(bets.every((bet) => bet.bookOdds === null));
  assert.equal(buildBetTiers({ match }), null);
});
