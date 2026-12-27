import assert from "node:assert/strict";
import test from "node:test";
import { EMPTY_FEED, type LiveTip } from "../src/lib/conversa.ts";
import { cardPng, cardSvg, wrap } from "./cartao-imagem.ts";
import { captionOf, deliverCards, type Bot } from "./telegram-cartoes.ts";
import { accepts, noteChange, readTargets, rememberTargets } from "./telegram-inscritos.ts";
import { alertsButtons, toggleAlert } from "../src/lib/telegram-escolhas.ts";
import type { TelegramSubscriberPrefs } from "../src/lib/telegram-alerts.ts";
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
  assert.deepEqual(await deliverCards({ ...EMPTY_FEED, apostas: [tip()] }, options), { enviados: 0, fechados: 0, resumos: 0 }, "sem saber quem recebe não envia");
  await rememberTargets([{ chatId: "123456" }, { chatId: "-1009876" }, { chatId: "não é" }], store);
  assert.deepEqual(await deliverCards({ ...EMPTY_FEED, apostas: [tip()] }, options), { enviados: 2, fechados: 0, resumos: 0 });
  assert.ok(calls.every((c) => c.method === "sendPhoto" && c.photo));
  assert.deepEqual(await deliverCards({ ...EMPTY_FEED, apostas: [tip()] }, options), { enviados: 0, fechados: 0, resumos: 0 });
  const over = tip({ won: true, score: "2–0", fimMinuto: "61'", fim: new Date(now).toISOString() });
  await rememberTargets([{ chatId: "123456" }], store);
  assert.deepEqual(await deliverCards({ ...EMPTY_FEED, apostas: [over] }, options), { enviados: 0, fechados: 1, resumos: 0 }, "quem se calou já não recebe o resultado");
  assert.deepEqual(calls.slice(2).map((c) => c.method), ["editMessageMedia", "sendMessage"]);
  assert.match(String(calls[3].fields.text), /✅ Mais de 1,5 golos\nCerta: 2–0, 61'/);
  await deliverCards({ ...EMPTY_FEED, apostas: [over] }, options);
  assert.equal(calls.length, 4);
});
test("apostas antigas ou do próprio bot não seguem, e sem imagem vai o texto", async () => {
  const store = memory(), { calls, send } = fake(), options = { now, store, send, wait, draw: async () => null };
  await rememberTargets([{ chatId: "123456" }], store);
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

const prefs = (extra: Partial<TelegramSubscriberPrefs> = {}): TelegramSubscriberPrefs => ({ chatId: "123456", active: true, preMatch: true, live: true, minEv: 0.02, leagues: [], updatedAt: "2026-12-27T10:00:00Z", ...extra });
test("cada conversa só recebe os desportos e campeonatos que escolheu", () => {
  const off = toggleAlert(prefs(), "a:d:basketball", "2026-12-27T11:00:00Z")!, only = toggleAlert(prefs(), "a:l:portugal", "2026-12-27T11:00:00Z")!;
  assert.deepEqual(off.semDesportos, ["basketball"]);
  assert.deepEqual(toggleAlert(off, "a:d:basketball", "x")!.semDesportos, []);
  assert.equal(accepts(off, tip({ sport: "basketball" })), false);
  assert.equal(accepts(off, tip()), true);
  assert.equal(accepts(only, tip({ ligaId: "por.2" })), true);
  assert.equal(accepts(only, tip({ ligaId: "eng.1" })), false);
  assert.equal(accepts({ ...only, ligas: "grandes" }, tip({ ligaId: "gha.1" })), false);
  assert.equal(toggleAlert(prefs(), "a:l:outra", "x"), null);
  assert.equal(toggleAlert(prefs(), "p:normais", "x"), null);
  assert.ok(alertsButtons(off).inline_keyboard.flat().every((b) => b.callback_data.length <= 64));
});
test("uma inscrição e um /stop contam mesmo com a base de dados parada", async () => {
  const store = memory(), down = async () => ({ lista: [{ chatId: "555555" }], certo: false });
  assert.deepEqual(await readTargets(store, down), [{ chatId: "555555" }]);
  await noteChange(prefs(), store);
  assert.deepEqual((await readTargets(store, down))!.map((t) => t.chatId), ["555555", "123456"]);
  await noteChange(prefs({ chatId: "555555", active: false }), store);
  assert.deepEqual((await readTargets(store, down))!.map((t) => t.chatId), ["123456"]);
});
test("o resumo segue uma vez, à noite e só quando já não falta nada", async () => {
  const store = memory(), { calls, send } = fake(), at = Date.parse("2026-12-27T22:30:00Z"), done = tip({ em: "2026-12-27T18:00:00Z", won: true, score: "2–0" });
  await rememberTargets([{ chatId: "123456" }, { chatId: "777777", resumo: false }], store);
  const options = { store, send, wait, draw: async () => null, drawDay: async () => Buffer.from("png") };
  assert.equal((await deliverCards({ ...EMPTY_FEED, apostas: [done, tip({ matchId: "8", em: "2026-12-27T18:00:00Z" })] }, { ...options, now: at })).resumos, 0);
  assert.equal((await deliverCards({ ...EMPTY_FEED, seguidos: 2, apostas: [done] }, { ...options, now: at })).resumos, 0);
  assert.equal((await deliverCards({ ...EMPTY_FEED, apostas: [done] }, { ...options, now: Date.parse("2026-12-27T19:00:00Z") })).resumos, 0);
  assert.equal((await deliverCards({ ...EMPTY_FEED, apostas: [done] }, { ...options, now: at })).resumos, 1);
  assert.equal((await deliverCards({ ...EMPTY_FEED, apostas: [done] }, { ...options, now: at + 60_000 })).resumos, 0);
  assert.equal(calls.length, 1);
  assert.match(String(calls[0].fields.caption), /1 certa em 1/);
});
