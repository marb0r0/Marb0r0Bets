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

test("só pede odds e só avisa quando há mesmo uma aposta nova, e respeita o preço da casa", async () => {
  globalThis.fetch = (async () => new Response("", { status: 404 })) as typeof fetch;
  const run = async (price: number | null) => {
    const store = memory(), sent: string[] = [];
    let asked = 0;
    const options = { store, board, prices: async () => { asked += 1; return price === null ? null : () => price; }, push: async (tips: Array<{ title: string }>) => { sent.push(...tips.map((t) => t.title)); return tips.length; } };
    await conversaTurn({ now, ...options });
    const feed = await conversaTurn({ now: now + 60_000, ...options });
    return { asked, sent, tips: feed.apostas };
  };
  const none = await run(null);
  assert.equal(none.sent.length, none.tips.length);
  assert.ok(none.tips.length >= 1 && none.asked >= 1);
  // Em prova, um jogo sem preço à vista não segue quando as casas responderam.
  const silent = memory(), quiet = { store: silent, board, prices: async () => () => null, push: async () => 0 };
  await conversaTurn({ now, ...quiet });
  assert.equal((await conversaTurn({ now: now + 60_000, ...quiet })).apostas.length, 0);
  const poor = await run(1.02);
  assert.equal(poor.tips.length, 0);
  assert.equal(poor.sent.length, 0);
  const good = await run(1.36);
  assert.ok(good.tips.length >= 1 && good.tips.every((t) => t.casa && t.odds === 1.36));
  assert.equal((await run(2.4)).tips.length, 0, "uma odd boa demais também não se envia");
});

test("um tipo que falhou demais deixa de sair e é testado à parte", async () => {
  const { readTest } = await import("./conversa.ts"), { typeStates } = await import("../src/lib/tipos.ts"), { liveGroupOf } = await import("../src/lib/conversa.ts");
  const bad = Array.from({ length: 10 }, (_, i) => ({ day: "2026-12-27", tier: "normais", matchId: `x${i}`, match: "A – B", kickoff: new Date(now - 20 * 3_600_000 + i * 60_000).toISOString(), market: "Over 1,5", title: "Mais de 1,5 golos", probability: 0.76, odds: 1.32, vivo: true, em: new Date(now - 19 * 3_600_000 + i * 60_000).toISOString(), fim: new Date(now - 18 * 3_600_000 + i * 60_000).toISOString(), minuto: "HT", ao: [0, 0], liga: "x", casa_: { nome: "A", logo: null }, fora_: { nome: "B", logo: null }, porque: "x", won: i < 4 }));
  const store = memory();
  await store.set("conversa", { em: "", apostas: bad, eventos: [], jogos: {}, seguidos: 0 }, 60);
  const feed = await conversaTurn({ now, store, board, push: async () => 0, cards: async () => null, events: async () => [] } as Parameters<typeof conversaTurn>[0]);
  assert.ok(feed.tipos?.find((t) => t.tipo === "golos")?.pausa);
  assert.equal(typeStates(bad as never, [], liveGroupOf as never).length, 1);
  assert.deepEqual((await readTest(store)).eventos, []);
});

test("uma aposta recusada pelo preço não se volta a pedir a cada minuto, nem sai quando os pedidos acabam", async () => {
  globalThis.fetch = (async () => new Response("", { status: 404 })) as typeof fetch;
  const store = memory();
  let asked = 0, over = false;
  const options = { store, board, prices: async () => { asked += 1; return over ? null : () => 1.02; }, push: async () => 0 };
  // Aos poucos recusam-se todas as que o jogo permite; depois deixa de perguntar.
  for (let i = 0; i < 8; i++) await conversaTurn({ now: now + i * 60_000, ...options });
  const first = asked;
  assert.ok(first >= 1 && first <= 5, String(first));
  over = true;
  const feed = await conversaTurn({ now: now + 8 * 60_000, ...options });
  assert.equal(feed.apostas.length, 0);
});
