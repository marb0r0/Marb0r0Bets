import assert from "node:assert/strict";
import test from "node:test";
import type { Store } from "./memoria.ts";
import { readManual, resultIn, saveManual, searchMissing } from "./resultados.ts";

const NOW = Date.parse("2026-12-29T23:00:00Z"), at = (h: number) => new Date(NOW + h * 3_600_000).toISOString();
const memory = (): Store => { const map = new Map<string, unknown>(); return { get: async <T>(k: string) => (map.get(k) as T) ?? null, set: async (k, v) => { map.set(k, structuredClone(v)); } }; };
const game = (home: string, away: string, code: string, full: [number, number] | null, h = -6) => ({ fixture: { date: at(h), status: { short: code } }, teams: { home: { name: home }, away: { name: away } }, score: { fulltime: full ? { home: full[0], away: full[1] } : {} } });

test("encontra o jogo pelo nome e pela hora, e no futebol valem os 90 minutos", () => {
  const rows = [game("FC Porto", "Benfica", "AET", [1, 1]), game("Braga", "Estoril", "PST", null), game("Lille", "Lens", "2H", null)];
  assert.deepEqual(resultIn(rows, "football", "FC Porto", "Benfica", NOW - 6 * 3_600_000), { hs: 1, as: 1 });
  assert.equal(resultIn(rows, "football", "Braga", "Estoril", NOW - 6 * 3_600_000), "nula");
  assert.equal(resultIn(rows, "football", "Lille", "Lens", NOW - 6 * 3_600_000), null, "ainda a decorrer");
  assert.equal(resultIn(rows, "football", "FC Porto", "Benfica", NOW), null, "outro dia");
  assert.equal(resultIn([rows[0], rows[0]], "football", "FC Porto", "Benfica", NOW - 6 * 3_600_000), null, "na dúvida não escolhe");
});
test("a segunda fonte só se pergunta pelo que falta, uma vez de duas em duas horas, e guarda o que encontra", async () => {
  const manual = memory(), store = memory(), asked: string[] = [];
  const fetcher = (async (url: string) => { asked.push(String(url)); return Response.json({ errors: [], response: [game("FC Porto", "Benfica", "FT", [2, 1])] }); }) as typeof fetch;
  const bet = { matchId: "1", match: "FC Porto – Benfica", title: "Mais de 2,5 golos", market: "Over 2,5", kickoff: at(-6) }, reach = { key: "k", fetcher, store, manual, now: NOW };
  const found = await searchMissing([bet, { ...bet, matchId: "2", kickoff: at(-1) }, { ...bet, matchId: "3", won: true }], reach);
  assert.deepEqual(found.map((m) => [m.chave, m.won, m.score, m.de]), [["1|Mais de 2,5 golos", true, "2–1", "fonte"]]);
  assert.equal(asked.length, 1);
  await searchMissing([bet, { ...bet, matchId: "7", match: "Outro – Jogo" }], reach);
  assert.equal(asked.length, 1);
});
test("guardar um resultado: arruma o texto e recusa o que não serve", async () => {
  const store = memory();
  assert.equal((await saveManual({ chave: "1|X", won: false, score: " 2 - 1 " }, "dono", { store, now: NOW }))?.score, "2–1");
  assert.equal(await saveManual({ chave: "1|X", won: "sim" }, "dono", { store }), null);
  assert.equal(await saveManual({ won: true }, "dono", { store }), null);
  assert.equal((await readManual(store)).length, 1);
});
