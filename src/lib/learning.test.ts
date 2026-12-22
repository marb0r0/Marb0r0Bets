import assert from "node:assert/strict";
import test from "node:test";
import { resolveStudyMarket } from "./agent-learning.ts";
import type { EvidenceFile } from "./evidence.ts";
import { learnedShift, setLearned, withLearnedWeights } from "./learned.ts";
import { learn, learnMarket, shift } from "./learning.ts";
import { calibrateMarketProbability } from "./market-calibration.ts";

/** Números repetíveis entre 0 e 1. */
const random = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const HOUR = 3_600_000;
const cases = (n: number, bias: number, seed: number) => {
  const next = random(seed);
  return Array.from({ length: n }, (_, i) => { const p = 0.55 + next() * 0.35; return { at: i * 5 * HOUR, p, hit: Number(next() < p - bias) }; });
};

test("aprende um exagero real e não inventa correções quando a previsão está certa", () => {
  const biased = learnMarket(cases(500, 0.1, 7));
  assert.ok(biased.ativa && biased.ajuste < -0.2, JSON.stringify(biased));
  assert.equal(learnMarket(cases(40, 0.1, 7)).ativa, false, "poucos casos não bastam");
  const wrong = Array.from({ length: 40 }, (_, seed) => learnMarket(cases(300, 0, seed + 1)).ativa).filter(Boolean).length;
  assert.ok(wrong <= 3, `${wrong} falsos alarmes em 40`);
});

test("a lição nunca usa um jogo que ainda não tinha terminado", () => {
  const same = Array.from({ length: 300 }, () => ({ at: 0, p: 0.8, hit: 0 }));
  assert.equal(learnMarket(same).ativa, false, "jogos à mesma hora não se ensinam uns aos outros");
});

test("todos os mercados do estudo se conseguem fechar", () => {
  const stats = { cantos: [6, 5], enquadrados: [5, 4], amarelos: [2, 3] } as { cantos: [number, number]; enquadrados: [number, number]; amarelos: [number, number] };
  const expected: Record<string, boolean | null> = {
    "Cantos Over 8,5": true, "Cantos Under 10,5": false, "Cartões Over 3,5": true, "Cartões Under 4,5": false, "Casa Cantos Over 4,5": true,
    "Fora Cantos Over 3,5": true, "Casa Remates Enq. Over 3,5": true, "Fora Remates Enq. Over 2,5": true, "Remates Enq. Under 8,5": false,
    "Casa Cartões Over 1,5": true, "Casa -1.0 (AH)": null, "Casa 0.0 (DNB)": true, "Casa over 1,5": true, "Fora over 1,5": false,
    "Over 2,5": true, "BTTS — Sim": true, "BTTS — Não": false, "Under 3,5": true, "Casa sem sofrer": null,
  };
  for (const [market, value] of Object.entries(expected)) assert.equal(resolveStudyMarket(market, [2, 1], stats), value, market);
  assert.equal(resolveStudyMarket("Cantos Over 8,5", [2, 1]), null);
});

test("do registo ao cartão: mercados e agentes aprendem com os jogos terminados", () => {
  const next = random(3);
  const file: EvidenceFile = { agentes: ["bom", "mau"], jogos: {} };
  for (let i = 0; i < 400; i++) {
    const home = next() < 0.5, snapshot = {
      em: "", v: "", p: [0.5, 0.25, 0.25] as [number, number, number], m: [0.5, 0.25, 0.25] as [number, number, number], odds: null, x: [1.5, 1] as [number, number],
      mk: {}, ap: { "Cantos Over 8,5": 0.75 }, votos: `${home ? "1" : "2"}${home ? "2" : "1"}`,
    };
    file.jogos[i] = {
      liga: "por.1", casa: "A", fora: "B", inicio: new Date(Date.UTC(2027, 0, 1) + i * 5 * HOUR).toISOString(), primeira: snapshot, ultima: snapshot,
      resultado: { g: home ? [1, 0] : [0, 1], fecho: null, golos: [], vermelhos: [], est: { cantos: next() < 0.55 ? [6, 5] : [3, 3] } },
    };
  }
  const now = new Date(Date.UTC(2027, 3, 1)).toISOString();
  const lessons = learn([file], now);
  assert.equal(lessons.jogos, 400);
  assert.ok(lessons.mercados["study|Cantos Over 8,5"].ativa);
  assert.ok(lessons.agentes.bom.peso > 1.3 && lessons.agentes.mau.peso < 0.7);
  assert.ok(lessons.semanas.length > 5);
  const before = calibrateMarketProbability("study", "Cantos Over 8,5", 0.75, true)!;
  try {
    setLearned(lessons);
    const after = calibrateMarketProbability("study", "Cantos Over 8,5", 0.75, true)!;
    assert.ok(after < before - 0.03);
    assert.ok(Math.abs(after - shift(before, learnedShift("study", "Cantos Over 8,5"))) < 1e-9);
    assert.equal(calibrateMarketProbability("study", "Cantos Over 8,5", 0.75, true, null), before);
    assert.equal(withLearnedWeights({ outro: 0.9 }).bom, lessons.agentes.bom.peso);
  } finally {
    setLearned(null);
  }
  assert.equal(calibrateMarketProbability("study", "Cantos Over 8,5", 0.75, true), before);
});
