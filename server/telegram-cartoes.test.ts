import assert from "node:assert/strict";
import test from "node:test";
import { EMPTY_FEED, limpaFim, linesOf, tipKey, umSoFim, type FeedEvent, type LiveTip } from "../src/lib/conversa.ts";
import { closeMulti, type Multi } from "../src/lib/multiplas.ts";
import { cardPng, cardSvg, eventPng, multiPng, multiSvg, resultPng, resultSvg, wrap } from "./cartao-imagem.ts";
import { deliverCards, type Bot } from "./telegram-cartoes.ts";
import { accepts, acceptsMulti, noteChange, readTargets, rememberTargets } from "./telegram-inscritos.ts";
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
  const store = memory(), { calls, send } = fake(), options = { now, store, send, wait, draw: async () => Buffer.from("png"), drawResult: async () => Buffer.from("png"), targets: async () => null };
  assert.deepEqual(await deliverCards({ ...EMPTY_FEED, apostas: [tip()] }, options), { enviados: 0, fechados: 0, resumos: 0, multiplas: 0, eventos: 0 }, "sem saber quem recebe não envia");
  await rememberTargets([{ chatId: "123456" }, { chatId: "-1009876" }, { chatId: "não é" }], store);
  assert.deepEqual(await deliverCards({ ...EMPTY_FEED, apostas: [tip()] }, options), { enviados: 2, fechados: 0, resumos: 0, multiplas: 0, eventos: 0 });
  assert.ok(calls.every((c) => c.method === "sendPhoto" && c.photo));
  assert.deepEqual(await deliverCards({ ...EMPTY_FEED, apostas: [tip()] }, options), { enviados: 0, fechados: 0, resumos: 0, multiplas: 0, eventos: 0 });
  const over = tip({ won: true, score: "2–0", fimMinuto: "61'", fim: new Date(now).toISOString() });
  // Sem resumo do dia, para o teste dar o mesmo a qualquer hora.
  await rememberTargets([{ chatId: "123456", resumo: false }], store);
  assert.deepEqual(await deliverCards({ ...EMPTY_FEED, apostas: [over] }, options), { enviados: 0, fechados: 1, resumos: 0, multiplas: 0, eventos: 0 }, "quem se calou já não recebe o resultado");
  assert.deepEqual(calls.slice(2).map((c) => c.method), ["sendPhoto"]);
  assert.ok(calls.every((c) => !("caption" in c.fields)), "só cartões, sem texto");
  assert.ok(calls[2].fields.reply_parameters);
  await deliverCards({ ...EMPTY_FEED, apostas: [over] }, options);
  assert.equal(calls.length, 3);
});
test("apostas antigas ou do próprio bot não seguem, e uma imagem que falha tenta-se outra vez, sem nunca ir texto", async () => {
  const store = memory(), { calls, send } = fake(), options = { now, store, send, wait, draw: async () => null };
  await rememberTargets([{ chatId: "123456" }], store);
  await deliverCards({ ...EMPTY_FEED, apostas: [tip({ em: new Date(now - 20 * 60_000).toISOString() }), tip({ matchId: "10", bot: true }), tip({ matchId: "11" })] }, options);
  assert.equal(calls.length, 0, "sem imagem não segue nada");
  let tries = 0;
  const shaky: Bot = async (method, fields, photo) => { await send(method, fields, photo); return { ok: calls.length > 1, id: 1 }; };
  assert.equal((await deliverCards({ ...EMPTY_FEED, apostas: [tip({ matchId: "12" })] }, { ...options, send: shaky, draw: async () => (++tries > 1 ? Buffer.from("png") : null) })).enviados, 1);
  assert.deepEqual([tries, calls.map((c) => c.method)], [2, ["sendPhoto", "sendPhoto"]]);
});
test("o cartão desenha-se em imagem e o texto não parte o desenho", async () => {
  assert.ok(cardSvg(tip()).includes("Braga &amp; &lt;Filhos&gt;"));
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
  assert.equal((await deliverCards({ ...EMPTY_FEED, apostas: [done] }, { ...options, now: at, later: true })).resumos, 0, "ainda há jogos por começar");
  assert.equal((await deliverCards({ ...EMPTY_FEED, apostas: [done] }, { ...options, now: Date.parse("2026-12-27T19:00:00Z") })).resumos, 0);
  assert.equal((await deliverCards({ ...EMPTY_FEED, apostas: [done] }, { ...options, now: at })).resumos, 1);
  assert.equal((await deliverCards({ ...EMPTY_FEED, apostas: [done] }, { ...options, now: at + 60_000 })).resumos, 0);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].photo && !calls[0].fields.caption);
});
const leg = (n: number, more: object = {}) => ({ matchId: `${n}`, match: `Casa${n} – Fora${n}`, kickoff: new Date(now + n * 3_600_000).toISOString(), market: "Over 1,5", title: "Mais de 1,5 golos", probability: 0.75, ...more });
const multi = (more: Partial<Multi> = {}): Multi => ({ id: "2026-12-28|2", day: "2026-12-28", em: new Date(now).toISOString(), pernas: [leg(1), leg(2)], ...more });
test("uma múltipla segue uma vez antes do primeiro jogo e responde com o resultado, certa ou errada", async () => {
  const store = memory(), { calls, send } = fake(), options = { now, store, send, wait, drawMulti: async () => Buffer.from("png") };
  await rememberTargets([{ chatId: "123456" }, { chatId: "777777", multiplas: false }], store);
  assert.equal((await deliverCards({ ...EMPTY_FEED, multiplas: [multi({ id: "tarde", pernas: [leg(-1), leg(2)] })] }, options)).multiplas, 0, "depois de começar já não segue");
  assert.equal((await deliverCards({ ...EMPTY_FEED, multiplas: [multi()] }, options)).multiplas, 1);
  assert.equal((await deliverCards({ ...EMPTY_FEED, multiplas: [multi()] }, options)).multiplas, 0);
  assert.ok(calls[0].photo && !calls[0].fields.caption);
  const lost = closeMulti(multi({ pernas: [leg(1, { won: false, score: "0–0" }), leg(2)] }), now);
  assert.equal((await deliverCards({ ...EMPTY_FEED, multiplas: [lost] }, options)).fechados, 1);
  assert.equal((await deliverCards({ ...EMPTY_FEED, multiplas: [lost] }, options)).fechados, 0);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].fields.reply_parameters, { message_id: 1, allow_sending_without_reply: true });
  assert.equal(acceptsMulti({ chatId: "1", ligas: "portugal" }, multi()), false);
  assert.equal(acceptsMulti({ chatId: "1", semDesportos: ["football"] }, multi()), false);
});
test("sem o registo dos envios não se repete a meio do dia, e dois servidores não apagam as marcas um do outro", async () => {
  const { calls, send } = fake(), fresh = memory(), options = { send, wait, draw: async () => Buffer.from("png"), drawMulti: async () => Buffer.from("png") };
  await rememberTargets([{ chatId: "123456", resumo: false }], fresh);
  const late = multi({ pernas: [leg(8), leg(9)] });
  assert.equal((await deliverCards({ ...EMPTY_FEED, multiplas: [late] }, { ...options, store: fresh, now: now + 7.5 * 3_600_000 })).multiplas, 0);
  // Enquanto o primeiro envia, o segundo marca uma aposta nova.
  let other: Promise<unknown> | null = null;
  const slow = { ...options, store: fresh, now, wait: async () => { other ??= deliverCards({ ...EMPTY_FEED, apostas: [tip({ matchId: "50" })] }, { ...options, store: fresh, now }); await other; } };
  await deliverCards({ ...EMPTY_FEED, apostas: [tip()] }, slow);
  const before = calls.length;
  assert.equal((await deliverCards({ ...EMPTY_FEED, apostas: [tip(), tip({ matchId: "50" })] }, { ...options, store: fresh, now })).enviados, 0);
  assert.equal(calls.length, before);
});
test("os cartões do resultado e das múltiplas desenham-se em imagem", async () => {
  const lost = tip({ won: false, score: "0–0" });
  assert.ok(resultSvg(lost, { certas: 3, total: 5 }).includes(">Errada<") && resultSvg(lost, { certas: 3, total: 5 }).includes("3 em 5"));
  assert.ok(resultSvg(tip({ nula: true }), null).includes(">Não conta<"));
  assert.ok(multiSvg(multi()).includes("Múltipla 2"));
  for (const png of [await resultPng(lost, null), await multiPng(multi())]) assert.ok(png && png.length > 15_000 && png.subarray(1, 4).toString() === "PNG");
});
test("golos e avisos da página também seguem, em silêncio, em resposta à aposta e uma só vez", async () => {
  const store = memory(), { calls, send } = fake(), options = { now, store, send, wait, draw: async () => Buffer.from("png"), drawEvent: async () => Buffer.from("png") }, em = new Date(now - 60_000).toISOString();
  await rememberTargets([{ chatId: "123456" }, { chatId: "777777", eventos: false }], store);
  await deliverCards({ ...EMPTY_FEED, apostas: [tip({ alta: true })] }, options);
  assert.equal(calls.length, 2, "sem odd escolhida recebe também as de odd alta");
  const goal = { id: "g:9:1-0", em, tipo: "golo" as const, jogo: "9", equipa: "Porto", texto: "Golo: Porto", minuto: "34'", ao: [1, 0] as [number, number], casa_: { nome: "Porto", logo: null }, fora_: { nome: "Braga", logo: null }, ligaId: "por.1", v: [0, 1] as [number, number], apostas: [{ titulo: "Mais de 0,5 golos", won: true }, { titulo: "Porto vence" }] }, old = { ...goal, id: "g:velho", em: new Date(now - 30 * 60_000).toISOString() };
  const feed = { ...EMPTY_FEED, apostas: [tip({ alta: true })], eventos: [old, goal] };
  assert.equal((await deliverCards(feed, options)).eventos, 1);
  assert.equal((await deliverCards(feed, options)).eventos, 0);
  assert.ok(calls[2].photo && !calls[2].fields.caption);
  const png = await eventPng(goal), soon = await eventPng({ id: "a:1", em, tipo: "antes", escolhas: [tip()] });
  for (const art of [png, soon]) assert.ok(art && art.length > 10_000);
  // Um jogo que só está numa múltipla também dá notícia, a quem quer esse campeonato.
  await rememberTargets([{ chatId: "123456" }, { chatId: "888888", ligas: "grandes" }, { chatId: "999999", semDesportos: ["football"] }], store);
  assert.equal((await deliverCards({ ...EMPTY_FEED, eventos: [{ ...goal, id: "g:77", jogo: "77", ligaId: "gha.1" }] }, options)).eventos, 1);
  assert.equal(calls[2].fields.disable_notification, true);
  assert.deepEqual(calls[2].fields.reply_parameters, { message_id: 1, allow_sending_without_reply: true });
});

test("cada conversa recebe os pré live que escolheu, também nos resultados, e nada de um jogo já começado", async () => {
  const em = new Date(now).toISOString(), store = memory(), sent: Array<{ chat: string; caption: string }> = [];
  await rememberTargets([{ chatId: "111111", semDesportos: ["basketball"] }, { chatId: "222222", semDesportos: ["football"] }], store);
  const pre = (matchId: string, title: string, minutes: number, more = {}) => ({ day: "2026-12-28", tier: "normais" as const, matchId, match: "Porto – Braga", kickoff: new Date(now + minutes * 60_000).toISOString(), market: "Over 1,5", title, probability: 0.72, odds: 1.39, ...more });
  const nba = { sport: "basketball" as const }, feed = { ...EMPTY_FEED, eventos: [{ id: "a:1", em, tipo: "antes" as const, pre: true as const, escolhas: [pre("1", "Futebol", 30), pre("2", "Basquete", 30, nba), pre("3", "Já começou", -2)] }, { id: "p:1", em, tipo: "feitos" as const, pre: true as const, escolhas: [pre("4", "Fechada", -200, { won: true, score: "2–1" }), pre("5", "Cesto", -200, { ...nba, won: false, score: "90–99" })] }] };
  await deliverCards(feed, { store, now, drawEvent: async (e) => Buffer.from((e as { escolhas: Array<{ title: string }> }).escolhas.map((p) => p.title).join(" ")), wait: async () => undefined, send: async (m, f, art) => { assert.equal(m, "sendPhoto"); sent.push({ chat: String(f.chat_id), caption: String(art) }); return { ok: true, id: sent.length }; } });
  const of = (chat: string) => sent.filter((s) => s.chat === chat).map((s) => s.caption).join("\n");
  assert.equal(sent.length, 4);
  assert.ok(of("111111").includes("Futebol") && of("111111").includes("Fechada") && !/Basquete|Cesto|Já começou/.test(of("111111")));
  assert.ok(of("222222").includes("Basquete") && of("222222").includes("Cesto") && !/Futebol|Fechada/.test(of("222222")));
});

test("depois do jogo acabar sai um só cartão por conversa, e o que se decide mais tarde corrige-se nele", async () => {
  const store = memory(), { calls, send } = fake(), options = { store, send, wait, draw: async () => Buffer.from("png"), drawResult: async () => Buffer.from("png"), drawEvent: async () => Buffer.from("png") }, iso = (min: number) => new Date(now + min * 60_000).toISOString();
  await rememberTargets([{ chatId: "123456", resumo: false }, { chatId: "777777", eventos: false, resumo: false }], store);
  const a = tip({ em: iso(0) }), b = tip({ em: iso(0), market: "1", title: "Porto vence" }), c = tip({ em: iso(0), market: "LC cantos casa mais 3", title: "Porto faz 3 ou mais cantos" }), early = tip({ em: iso(0), market: "Over 0,5", title: "Mais de 0,5 golos" });
  await deliverCards({ ...EMPTY_FEED, apostas: [a, b, c, early] }, { ...options, now });
  assert.equal(calls.length, 8);
  // Durante o jogo cada resultado continua a ter o seu cartão.
  const hit = { ...early, won: true, score: "1–0", fim: iso(10), fimMinuto: "40'" };
  await deliverCards({ ...EMPTY_FEED, apostas: [a, b, c, hit] }, { ...options, now: now + 10 * 60_000 });
  assert.equal(calls.length, 10);
  const end = (min: number) => ({ id: `z:${a.matchId}`, em: iso(min), tipo: "fim" as const, jogo: a.matchId, equipa: "", texto: "Fim do jogo", minuto: "Fim", ao: [2, 0] as [number, number], casa_: a.casa_, fora_: a.fora_, ligaId: a.ligaId, falado: true as const });
  const goal = { ...end(60), id: `g:${a.matchId}:2-0:Porto`, tipo: "golo" as const, equipa: "Porto", texto: "Golo: Porto" }, done = (t: LiveTip, won: boolean) => ({ ...t, won, score: "2–0", fim: iso(60) }), pre = { id: "s:1", em: iso(60), tipo: "feitos" as const, escolhas: [{ ...a, title: "João faz 2 remates", market: "remates · 1", won: false }] };
  const first = umSoFim([goal, end(60), pre] as FeedEvent[], [done(a, true), done(b, true), c, hit]), feed = { ...EMPTY_FEED, apostas: [done(a, true), done(b, true), c, hit], eventos: first };
  assert.deepEqual(first.map((e) => e.tipo), ["fim"]);
  for (const min of [60, 61, 65, 70]) await deliverCards(feed, { ...options, now: now + min * 60_000 });
  assert.equal(calls.length, 12, "um por conversa, também a quem não quer golos mas tinha apostas");
  // Os cantos chegam depois: corrige-se o cartão, sem mensagem nova.
  const all = [done(a, true), done(b, true), { ...done(c, false), fim: iso(75) }, hit], later = { ...feed, apostas: all, eventos: umSoFim(first, all) };
  for (const min of [75, 76]) await deliverCards(later, { ...options, now: now + min * 60_000 });
  assert.deepEqual(calls.slice(12).map((x) => x.method), ["editMessageMedia", "editMessageMedia"]);
  const [card] = later.eventos;
  assert.ok(card.tipo === "fim" && card.apostas?.length === 5 && card.apostas.every((x) => x.won !== undefined));
  assert.equal(linesOf(all, later.eventos).filter((l) => l.tipo === "fecho").length, 1, "na página também só fica o que se decidiu durante o jogo");
  // Uma cancelada sai do cartão; sem o cartão, os resultados voltam a ter linha própria.
  const [clean] = limpaFim(later.eventos, [`t:${tipKey(a)}`], all);
  assert.ok(clean.tipo === "fim" && clean.apostas?.length === 4);
  assert.equal(linesOf(all, limpaFim(later.eventos, [card.id], all)).filter((l) => l.tipo === "fecho").length, 4);
  const png = await eventPng({ ...card, apostas: [...card.apostas!, { titulo: "Maria faz 3 remates", nula: true }] } as FeedEvent);
  assert.ok(png && png.length > 10_000);
  if (process.env.CARTAO) (await import("node:fs")).writeFileSync(process.env.CARTAO, png);
});

test("se o Telegram falhar no fim do jogo tenta-se outra vez só em quem falta, e um cartão antigo não cala os resultados", async () => {
  const store = memory(), calls: Array<{ method: string; chat: unknown }> = [];
  let broken: string | null = "222222";
  const send: Bot = async (method, fields) => { calls.push({ method, chat: fields.chat_id }); return fields.chat_id === broken ? { ok: false, id: null } : { ok: true, id: calls.length }; };
  const options = { store, send, wait, draw: async () => Buffer.from("png"), drawResult: async () => Buffer.from("png"), drawEvent: async () => Buffer.from("png") }, iso = (min: number) => new Date(now + min * 60_000).toISOString(), at = (min: number) => ({ ...options, now: now + min * 60_000 });
  await rememberTargets([{ chatId: "111111", resumo: false }, { chatId: "222222", resumo: false }], store);
  const a = tip({ em: iso(0) }), c = tip({ em: iso(0), market: "LC cantos casa mais 3", title: "Porto faz 3 ou mais cantos" }), won = { ...a, won: true, score: "2–0", fim: iso(60) };
  broken = null;
  await deliverCards({ ...EMPTY_FEED, apostas: [a, c] }, at(0));
  const whistle = { id: "z:9", em: iso(60), tipo: "fim", jogo: "9", equipa: "", texto: "Fim do jogo", minuto: "Fim", ao: [2, 0], casa_: a.casa_, fora_: a.fora_, ligaId: a.ligaId } as FeedEvent, feed = { ...EMPTY_FEED, apostas: [won, c], eventos: umSoFim([whistle], [won, c]) };
  calls.length = 0; broken = "222222";
  await deliverCards(feed, at(60));
  broken = null; calls.length = 0;
  await deliverCards(feed, at(62)); await deliverCards(feed, at(64));
  assert.deepEqual(calls, [{ method: "sendPhoto", chat: "222222" }]);
  // Uma correção que falha também se repete, e não para sempre.
  const all = [won, { ...c, won: false, score: "2–0", fim: iso(70) }], later = { ...feed, apostas: all, eventos: umSoFim(feed.eventos, all) };
  calls.length = 0; broken = "111111";
  for (let min = 70; min < 90; min++) await deliverCards(later, at(min));
  assert.equal(calls.filter((x) => x.chat === "222222").length, 1);
  assert.equal(calls.filter((x) => x.chat === "111111").length, 6);
  // Registo de antes desta regra: o resultado que faltava sai à parte.
  const old = memory(), before = { ...options, store: old };
  broken = null;
  await rememberTargets([{ chatId: "111111", resumo: false }], old);
  await deliverCards({ ...EMPTY_FEED, apostas: [c] }, { ...before, now });
  await old.set("enviados", { ...(await old.get<Record<string, unknown>>("enviados")), "evento|z:9": { em: now, foto: false, chats: { 111111: 5 }, fechada: true } }, 1000);
  assert.equal((await deliverCards(later, { ...before, now: now + 70 * 60_000 })).fechados, 1);
});
