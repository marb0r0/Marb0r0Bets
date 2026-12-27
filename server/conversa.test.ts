import assert from "node:assert/strict";
import test from "node:test";
import { noteBotTip, conversaTurn } from "./conversa.ts";
import type { Board, MatchView } from "../src/lib/football.ts";
import type { Store } from "./memoria.ts";

const memory = (): Store => { const kept = new Map<string, string>(); return { get: async <T,>(k: string) => (kept.has(k) ? (JSON.parse(kept.get(k)!) as T) : null), set: async (k, v) => { kept.set(k, JSON.stringify(v)); } }; };
const now = Date.now(), match = { id: "9", leagueId: "por.1", league: "Liga Portugal", home: "Porto", away: "Braga", kickoff: new Date(now - 40 * 60_000).toISOString(), phase: "in", detail: "38'", homeScore: 0, awayScore: 0, homeXg: 1.9, awayXg: 0.9, homeTeam: null, awayTeam: null, priorSource: "odds", modelSource: "historical-strength", historicalMatches: 30, markets: [] } as unknown as MatchView;
const board = async () => ({ matches: [match] }) as unknown as Board;

test("a conversa avança no máximo uma vez por 45 segundos e junta as jogadas do bot", async () => {
  globalThis.fetch = (async () => new Response("", { status: 404 })) as typeof fetch;
  const store = memory();
  const first = await conversaTurn({ now, store, board });
  assert.equal(first.seguidos, 1);
  let reads = 0;
  await conversaTurn({ now: now + 10_000, store, board: async () => { reads += 1; return board(); } });
  assert.equal(reads, 0);
  assert.equal(await noteBotTip(match, "1X", 0.8, "Enviada no Telegram.", { now: now + 20_000, store }), true);
  assert.equal(await noteBotTip(match, "1X", 0.8, "Enviada no Telegram.", { now: now + 21_000, store }), false);
  assert.equal(await noteBotTip(match, "não existe", 0.8, "", { now, store }), false);
  const next = await conversaTurn({ now: now + 60_000, store, board });
  assert.ok(next.apostas.some((t) => t.bot && t.market === "1X"));
  // Uma falha da fonte não apaga o que já lá estava.
  const kept = await conversaTurn({ now: now + 120_000, store, board: async () => null });
  assert.equal(kept.apostas.length, next.apostas.length);
});
