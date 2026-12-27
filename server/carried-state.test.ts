import assert from "node:assert/strict";
import test from "node:test";
import { openState, sealState } from "./carried-state.ts";
import { loadLeagueHistory, loadProfiles, loadSummary, resetDadosForTests } from "./dados.ts";
import { mergeCarriedStore } from "./handlers/telegram.ts";
import { newerStore, restsDatabase } from "./handlers/telegram/store.ts";

test("a memória do bot só abre com o segredo certo e sem alterações", () => {
  const state = { sentKeys: { a: 1 }, texto: "conversa 123456" };
  const sealed = sealState(state, "segredo", 1000);
  assert.deepEqual(openState(sealed, "segredo"), { savedAt: 1000, state });
  assert.equal(sealed.includes("123456"), false);
  assert.equal(openState(sealed, "outro"), null);
  const bytes = Buffer.from(sealed, "base64");
  bytes[40] ^= 1;
  assert.equal(openState(bytes.toString("base64"), "segredo"), null);
  for (const bad of [undefined, "", "lixo", 5, "A".repeat(100)]) assert.equal(openState(bad, "segredo"), null);
});

test("quando a base de dados volta, junta-se a memória sem perder nenhuma das duas", () => {
  const base = { sentKeys: { velho: 1 }, trackedPicks: [{ id: "a", outcome: null }], predictionAudit: [], subscribers: { "1": { chatId: "1" } }, learning: { x: 1 }, lastDailySlateDate: "2026-12-20", lastDailySummaryDate: null, lastNoPickReportAt: null } as never;
  const extra = { sentKeys: { novo: 2 }, trackedPicks: [{ id: "a", outcome: "GREEN" }, { id: "b" }], predictionAudit: [], subscribers: {}, learning: {}, lastDailySlateDate: "2026-12-22", lastDailySummaryDate: "2026-12-21", lastNoPickReportAt: null, liveSnapshots: {}, apiFootball: {}, rateLimits: {} } as never;
  const merged = mergeCarriedStore(base, extra) as unknown as Record<string, any>;
  assert.deepEqual(merged.sentKeys, { velho: 1, novo: 2 });
  assert.deepEqual(merged.trackedPicks, [{ id: "a", outcome: "GREEN" }, { id: "b" }]);
  assert.deepEqual(Object.keys(merged.subscribers), ["1"]);
  assert.deepEqual(merged.learning, { x: 1 });
  assert.equal(merged.lastDailySlateDate, "2026-12-22");
  assert.equal(merged.lastDailySummaryDate, "2026-12-21");
});

test("os dados gratuitos falham em silêncio e ficam em cache", async () => {
  resetDadosForTests();
  let calls = 0;
  const missing = (async () => { calls += 1; return new Response("404", { status: 404 }); }) as typeof fetch;
  assert.equal(await loadSummary(missing), null);
  assert.equal(await loadSummary(missing), null);
  assert.equal(calls, 1);
  assert.deepEqual(await loadLeagueHistory("../segredo", missing), []);
  assert.equal(calls, 1, "ligas desconhecidas nem chegam a ser pedidas");
  const ok = (async () => new Response(JSON.stringify({ "12": { id: "12", jogos: 3 } }))) as unknown as typeof fetch;
  assert.deepEqual(Object.keys(await loadProfiles(["12", "99", "constructor"], ok)), ["12"]);
  const history = (async () => new Response(JSON.stringify([["2026-12-01T20:00Z", "A", "B", 2, 1, 5, 3, null, null, null, null]]))) as unknown as typeof fetch;
  assert.deepEqual(await loadLeagueHistory("por.1", history), [{ leagueId: "por.1", kickoff: "2026-12-01T20:00Z", home: "A", away: "B", homeGoals: 2, awayGoals: 1, homeShotsOnTarget: 5, awayShotsOnTarget: 3 }]);
  resetDadosForTests();
});

test("a base de dados descansa enquanto a memória do agendador for recente, e acerta-se de seis em seis horas", () => {
  const now = 100 * 3_600_000, hour = 3_600_000;
  assert.equal(restsDatabase({ savedAt: now - 5 * 60_000, syncedAt: now - hour }, now), true);
  assert.equal(restsDatabase({ savedAt: now - 5 * 60_000, syncedAt: now - 7 * hour }, now), false);
  assert.equal(restsDatabase({ savedAt: now - 2 * hour, syncedAt: now - 3 * hour }, now), false);
  assert.equal(restsDatabase({ savedAt: now - 5 * 60_000 }, now), false);
  assert.equal(restsDatabase(null, now), false);
  assert.equal(openState(sealState({ a: 1 }, "segredo", 1000, 900), "segredo")?.syncedAt, 900);
  const base = { sentKeys: { a: 1 }, trackedPicks: [], predictionAudit: [], learning: { x: 1 }, subscribers: { "1": { chatId: "1", updatedAt: "2" }, "2": { chatId: "2", updatedAt: "1" } } }, extra = { sentKeys: { b: 2 }, trackedPicks: [], predictionAudit: [], learning: { x: 2 }, subscribers: { "1": { chatId: "1", updatedAt: "1" } } };
  const merged = newerStore(base as never, extra as never) as unknown as typeof base;
  assert.deepEqual([merged.learning, Object.keys(merged.sentKeys), merged.subscribers["1"].updatedAt, Object.keys(merged.subscribers)], [{ x: 2 }, ["a", "b"], "2", ["1", "2"]]);
});
