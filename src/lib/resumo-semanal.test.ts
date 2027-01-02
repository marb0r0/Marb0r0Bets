import test from "node:test";
import assert from "node:assert/strict";
import { missedBy, missReason, periodReport, readingOf } from "./resumo-semanal.ts";
import type { SavedPick } from "./day-picks.ts";

const pick = (n: number, won: boolean, extra: Partial<SavedPick> = {}): SavedPick => ({ day: `2026-12-${20 + (n % 6)}`, tier: "normais", matchId: String(n), match: "A – B", kickoff: `2026-12-${20 + (n % 6)}T20:00:00Z`, market: "Over 2,5", title: "Mais de 2,5 golos", probability: 0.7, odds: 1.4, won, score: won ? "2–1" : "1–1", ...extra });
test("diz por quanto falhou cada aposta", () => {
  assert.equal(missedBy(pick(1, false)), 1);
  assert.equal(missedBy(pick(1, false, { score: "0–0" })), 3);
  assert.equal(missedBy({ ...pick(1, false, { market: "Mais de 215,5", title: "Mais de 215,5 pontos", score: "104–108" }), sport: "basketball" }), 4);
  assert.equal(missReason({ pick: pick(1, false), por: 1, mercado: true }), "Falhou por 1 golo. As odds já tinham mudado contra ela antes do jogo.");
});
test("explica um período e não chama azar a uma semana normal", () => {
  const list = Array.from({ length: 20 }, (_, i) => pick(i, i % 10 < 7)), r = periodReport([...list, pick(99, false, { day: "2026-12-26" }), pick(98, true, { day: "2026-12-15" })], "2026-12-19", "2026-12-25")!;
  assert.deepEqual([r.falhas.length, r.porPouco, r.melhor?.total], [6, 6, 20]);
  assert.deepEqual([readingOf(14, 20, 14), readingOf(12, 40, 28), readingOf(3, 4, 2.8), readingOf(38, 40, 28)], ["normal", "abaixo", "poucas", "acima"]);
  assert.equal(periodReport([], "2026-12-19", "2026-12-25"), null);
});
test("os cantos e jogadores juntam-se pelo tipo, e não jogo a jogo", () => {
  const corner = (n: number, won: boolean) => ({ ...pick(n, won, { market: `cantos · ${n}`, day: "2026-12-20" }), fonte: "equipas", estat: "cantos" }) as SavedPick;
  assert.equal(periodReport([corner(1, true), corner(2, true), corner(3, true)], "2026-12-20", "2026-12-20")?.melhor?.nome, "Cantos, equipas");
});
