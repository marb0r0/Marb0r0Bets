import assert from "node:assert/strict";
import test from "node:test";
import { EMPTY_FEED, type LiveTip } from "../src/lib/conversa.ts";
import { cardPng, cardSvg, wrap } from "./cartao-imagem.ts";
import { captionOf, deliverCards, rememberTargets, type Bot } from "./telegram-cartoes.ts";
import type { Store } from "./memoria.ts";

const memory = (): Store => { const kept = new Map<string, string>(); return { get: async <T,>(k: string) => (kept.has(k) ? (JSON.parse(kept.get(k)!) as T) : null), set: async (k, v) => { kept.set(k, JSON.stringify(v)); } }; };
const now = Date.now(), tip = (extra: Partial<LiveTip> = {}): LiveTip => ({ day: "2026-12-27", tier: "normais", matchId: "9", match: "Porto – Braga", kickoff: new Date(now - 3_000_000).toISOString(), market: "Over 1,5", title: "Mais de 1,5 golos", probability: 0.77, odds: 1.3, vivo: true, em: new Date(now - 5000).toISOString(), minuto: "38'", ao: [1, 0], liga: "Liga Portugal", casa_: { nome: "Porto", logo: null }, fora_: { nome: "Braga & <Filhos>", logo: null }, porque: "Esperamos mais 1,6 golos até ao fim.", ...extra });
const wait = async () => undefined;
function fake() {
  const calls: Array<{ method: string; fields: Record<string, unknown>; photo: boolean }> = [];
  const send: Bot = async (method, fields, photo) => { calls.push({ method, fields, photo: Boolean(photo) }); return { ok: true, id: calls.length }; };
  return { calls, send };
}

test("cada aposta ao vivo segue uma vez para cada conversa e o cartão muda quando fecha", async () => {
  const store = memory(), { calls, send } = fake(), options = { now, store, send, wait, draw: async () => Buffer.from("png"), targets: async () => null };
  assert.deepEqual(await deliverCards({ ...EMPTY_FEED, apostas: [tip()] }, options), { enviados: 0, fechados: 0 }, "sem saber quem recebe não envia");
  await rememberTargets(["123456", "-1009876", "não é"], store);
  assert.deepEqual(await deliverCards({ ...EMPTY_FEED, apostas: [tip()] }, options), { enviados: 2, fechados: 0 });
  assert.ok(calls.every((c) => c.method === "sendPhoto" && c.photo));
  assert.deepEqual(await deliverCards({ ...EMPTY_FEED, apostas: [tip()] }, options), { enviados: 0, fechados: 0 });
  const over = tip({ won: true, score: "2–0", fimMinuto: "61'", fim: new Date(now).toISOString() });
  await rememberTargets(["123456"], store);
  assert.deepEqual(await deliverCards({ ...EMPTY_FEED, apostas: [over] }, options), { enviados: 0, fechados: 1 }, "quem se calou já não recebe o resultado");
  assert.deepEqual(calls.slice(2).map((c) => c.method), ["editMessageMedia", "sendMessage"]);
  assert.match(String(calls[3].fields.text), /✅ Mais de 1,5 golos\nCerta: 2–0, 61'/);
  await deliverCards({ ...EMPTY_FEED, apostas: [over] }, options);
  assert.equal(calls.length, 4);
});
test("apostas antigas ou do próprio bot não seguem, e sem imagem vai o texto", async () => {
  const store = memory(), { calls, send } = fake(), options = { now, store, send, wait, draw: async () => null };
  await rememberTargets(["123456"], store);
  await deliverCards({ ...EMPTY_FEED, apostas: [tip({ em: new Date(now - 20 * 60_000).toISOString() }), tip({ matchId: "10", bot: true }), tip({ matchId: "11" })] }, options);
  assert.deepEqual(calls.map((c) => [c.method, c.photo]), [["sendMessage", false]]);
});
test("o cartão desenha-se em imagem e o texto não parte o desenho", async () => {
  assert.ok(cardSvg(tip()).includes("Braga &amp; &lt;Filhos&gt;"));
  assert.ok(captionOf(tip()).startsWith("🔴 Mais de 1,5 golos\nPorto – Braga"));
  assert.equal(wrap("Uma frase muito comprida que nunca caberia numa linha só", 56, 400, 2).length, 2);
  const png = await cardPng(tip());
  assert.ok(png && png.length > 20_000 && png.subarray(1, 4).toString() === "PNG");
});
