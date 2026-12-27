import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { loadPublicPicks, resetDadosForTests } from "../../server/dados.ts";
import { buildOpsAlerts } from "../../server/feed-resilience.ts";
import { realOdd, realReturn, type SavedPick } from "./day-picks.ts";
import { closingChance, closingGoalsChance, measure, probabilityMargin, qualityReport, tiersUnderWatch } from "./qualidade.ts";
import { checkSeals, sealBlock } from "./selo.ts";

const pick = (i: number, over: Partial<SavedPick> = {}): SavedPick => ({ day: "2026-12-26", tier: "normais", matchId: `m${i}`, match: "A – B", kickoff: "2026-12-26T15:00:00Z", market: "1X", title: "A ou empate", probability: 0.7, odds: 1.5, won: i % 10 < 7, ...over });
const list = (n: number, over: (i: number) => Partial<SavedPick> = () => ({})) => Array.from({ length: n }, (_, i) => pick(i, over(i)));

test("margem: encolhe com mais jogos, e com odds quase não depende deles", () => {
  const at = (games: number, odds: boolean) => probabilityMargin(0.72, { odds: odds ? { home: 2, draw: 3, away: 4 } : null, historicalMatches: 200, historicalHomeMatches: games, historicalAwayMatches: games } as never);
  assert.ok(at(3, false) > at(30, false) && at(30, false) > at(30, true));
  assert.ok(at(30, false) > 0.07 && at(30, false) < 0.1 && at(3, true) < 0.035);
  assert.ok(probabilityMargin(0.99, { odds: null, historicalMatches: 0 } as never) <= 0.01 + 1e-9, "nunca passa dos 100%");
});

test("fecho: só os mercados do 1X2 se comparam", () => {
  const fair = [0.5, 0.3, 0.2] as const;
  assert.deepEqual(["1", "X2", "12", "Over 2,5"].map((m) => closingChance(m, fair)), [0.5, 0.5, 0.7, null]);
  assert.equal(closingChance("1", null), null);
});

test("relatório: erro, retorno e fecho só com odd de casa", () => {
  const q = measure("x", list(100, (i) => (i < 50 ? { casa: true, fechoP: 0.7 } : {})))!;
  assert.ok(Math.abs(q.brier - 0.21) < 1e-9 && q.certas === 70 && Math.abs(q.desvio) < 1e-9);
  assert.ok(q.retorno?.casos === 50 && Math.abs(q.retorno.valor - 0.05) < 1e-9 && Math.abs(q.fecho!.valor - 0.05) < 1e-9);
  assert.equal(measure("x", [pick(1, { won: undefined })]), null);
});

test("em observação: só com 60 casos e uma falha que o acaso não explica", () => {
  const bad = (n: number) => list(n, (i) => ({ won: i % 2 === 0 }));
  assert.deepEqual([tiersUnderWatch(bad(100)), tiersUnderWatch(bad(40)), tiersUnderWatch(list(100))], [["normais"], [], []]);
  assert.ok(qualityReport(bad(100), Date.parse("2026-12-27T00:00:00Z")).avisos.length >= 1);
});

test("selo: juntar o fecho depois do resultado não conta como alteração; mudar a versão conta", () => {
  const hash = (text: string) => createHash("sha256").update(text).digest("hex"), done = pick(1, { v: "abc", score: "1–0" });
  const blocks = [sealBlock(hash, [], { livros: {}, escolhas: [done] }, Date.parse("2026-12-26T10:00:00Z"))!];
  assert.deepEqual(checkSeals(hash, blocks, { livros: {}, escolhas: [{ ...done, fechoP: 0.7 }] }).alterados, []);
  assert.equal(checkSeals(hash, blocks, { livros: {}, escolhas: [{ ...done, v: "xyz" }] }).alterados.length, 1);
});

test("travão: esconde as escolhas por jogar e mantém os resultados", async () => {
  const saved = process.env.RECOMMENDATIONS_PAUSED, fetcher = (async () => Response.json({ em: "x", desde: "x", escolhas: [pick(1), pick(2, { won: undefined })] })) as typeof fetch;
  try {
    resetDadosForTests();
    process.env.RECOMMENDATIONS_PAUSED = "1";
    const paused = await loadPublicPicks(fetcher);
    assert.ok(paused?.pausa && paused.escolhas.length === 1);
    delete process.env.RECOMMENDATIONS_PAUSED;
    assert.equal((await loadPublicPicks(fetcher))?.escolhas.length, 2);
  } finally {
    if (saved === undefined) delete process.env.RECOMMENDATIONS_PAUSED; else process.env.RECOMMENDATIONS_PAUSED = saved;
    resetDadosForTests();
  }
});

test("saúde: avisa quando a recolha está parada, não por saltar umas horas", () => {
  const codes = (collectionHours?: number | null) => buildOpsAlerts({ dbOk: true, envEnvironment: "test", productionReady: true, feeds: {} as never, collectionHours }).map((a) => a.code);
  assert.deepEqual([codes(4), codes(20), codes(null), codes()], [[], ["collection_late"], ["collection_late"], []]);
});

test("a odd de fecho também dá a hipótese dos mercados de golos", () => {
  const row = ["2026-12-26T15:00Z", "A", "B", 0.6, 3.1, 1] as Parameters<typeof closingGoalsChance>[1];
  const over = closingGoalsChance("Over 2,5", row)!, under = closingGoalsChance("Under 2,5", row)!;
  assert.ok(over > 0.55 && over < 0.62 && Math.abs(over + under - 1) < 0.01, String(over));
  assert.ok(closingGoalsChance("Casa over 0,5", row)! > closingGoalsChance("Fora over 0,5", row)!);
  assert.equal(closingGoalsChance("Over 2,5", ["x", "A", "B", 0.6, null, 1]), null);
  assert.equal(closingGoalsChance("Over 2,5", ["x", "A", "B", 0.6, 3.1, 0]), null, "ainda não é a odd de fecho");
  assert.equal(closingGoalsChance("Cantos Over 7,5", row), null);
});

test("a melhor odd vista numa casa conta como preço real", () => {
  const base = { day: "2026-12-26", tier: "normais", matchId: "1", match: "A – B", kickoff: "2026-12-26T15:00Z", market: "Over 1,5", title: "x", probability: 0.75, odds: 1.34, won: true, fechoP: 0.72 } as SavedPick;
  assert.equal(realOdd(base), null);
  assert.equal(realOdd({ ...base, melhor: { casa: "Betano", odd: 1.42 } }), 1.42);
  const back = realReturn([base, { ...base, melhor: { casa: "Betano", odd: 1.42 } }]);
  assert.deepEqual([back.casos, back.semOdd, Number(back.porEuro.toFixed(2))], [1, 1, 0.42]);
});
