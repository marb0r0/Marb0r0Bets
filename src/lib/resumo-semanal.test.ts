import test from "node:test";
import assert from "node:assert/strict";
import { missedBy, missReason, weekReport } from "./resumo-semanal.ts";
import type { SavedPick } from "./day-picks.ts";

const pick = (n: number, won: boolean, extra: Partial<SavedPick> = {}): SavedPick => ({ day: `2026-12-${20 + (n % 6)}`, tier: "normais", matchId: String(n), match: "A – B", kickoff: `2026-12-${20 + (n % 6)}T20:00:00Z`, market: "Over 2,5", title: "Mais de 2,5 golos", probability: 0.7, odds: 1.4, won, score: won ? "2–1" : "1–1", ...extra });
test("diz por quanto falhou cada aposta", () => {
  assert.equal(missedBy(pick(1, false)), 1);
  assert.equal(missedBy(pick(1, false, { score: "0–0" })), 3);
  assert.equal(missedBy({ ...pick(1, false, { market: "Mais de 215,5", title: "Mais de 215,5 pontos", score: "104–108" }), sport: "basketball" }), 4);
  assert.equal(missReason({ pick: pick(1, false), por: 1, mercado: true }), "Falhou por 1 golo. As odds já tinham mudado contra ela antes do jogo.");
});
test("resume os sete dias completos e não chama azar a uma semana normal", () => {
  const list = Array.from({ length: 20 }, (_, i) => pick(i, i % 10 < 7)), r = weekReport([...list, pick(99, false, { day: "2026-12-26" }), pick(98, true, { day: "2026-12-15" })], "2026-12-26")!;
  assert.deepEqual([r.de, r.ate, r.total, r.certas, r.leitura, r.porPouco], ["2026-12-19", "2026-12-25", 20, 14, "normal", 6]);
  assert.deepEqual(r.antes, { total: 1, certas: 1 });
  assert.equal(weekReport(Array.from({ length: 40 }, (_, i) => pick(i, i % 10 < 3)), "2026-12-26")!.leitura, "abaixo");
  assert.equal(weekReport(list.slice(0, 4), "2026-12-26")!.leitura, "poucas");
  assert.equal(weekReport([], "2026-12-26"), null);
});
