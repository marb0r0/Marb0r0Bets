/**
 * Leva os cartões da página Ao vivo ao Telegram: a mesma aposta, à mesma hora, uma só vez por conversa.
 * Quando a aposta fecha, certa ou errada, responde-lhe com o cartão do resultado. As múltiplas do dia seguem da mesma forma.
 */
import { counted, dayTally, isGameEvent, limpaFim, noFim, summaryLines,  tipKey,  type Feed, type FeedEvent, type GameEvent, type LiveTip } from "../src/lib/conversa.ts";
import { dayOf } from "../src/lib/day-picks.ts";
import { isOpenMulti,  multiStart, type Multi } from "../src/lib/multiplas.ts";
import {  type PrePick } from "../src/lib/pre-vivo.ts";
import { cardPng, eventPng, multiPng, resultPng, summaryPng } from "./cartao-imagem.ts";
import { DAY, type Store } from "./memoria.ts";
import { accepts, acceptsAll, acceptsMulti, cardStore, readTargets, type Target } from "./telegram-inscritos.ts";

const AGE = 8 * 60_000, KEEP = 3 * DAY, SUMMARY_FROM = 22, MULTI_LEFT = 5 * 60_000, MULTI_AGE = 7 * 3_600_000, EVENT_AGE = 6 * 60_000, /** O fim do jogo leva os resultados: espera mais pela sua vez. */ END_AGE = 30 * 60_000, END_EDIT = 48 * 3_600_000, END_TRIES = 6, END_WAIT = 50_000, /** O servidor tem 60 segundos por volta: os acontecimentos que não couberem seguem na volta seguinte. */ EVENT_TIME = 32_000;
type Sent = { em: number; foto: boolean; chats: Record<string, number | null>; /** A mensagem do resultado em cada conversa. */ fechos?: Record<string, number | null>; fechada?: true; /** O cartão de fim do jogo em cada conversa: o que já diz e quantas vezes se tentou. */ fim?: Record<string, { diz: string; n: number }>; tentou?: number };
type Ledger = Record<string, Sent>;
type Reply = { ok: boolean; id: number | null };
export type Bot = (method: string, fields: Record<string, unknown>, photo?: Buffer) => Promise<Reply>;
const bot: Bot = async (method, fields, photo) => {
  const token = (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  if (!token) return { ok: false, id: null };
  const controller = AbortSignal.timeout(12_000);
  try {
    let body: BodyInit, headers: Record<string, string> | undefined;
    if (photo) {
      const form = new FormData();
      for (const [key, value] of Object.entries(fields)) form.append(key, typeof value === "string" ? value : JSON.stringify(value));
      form.append("cartao", new Blob([new Uint8Array(photo)], { type: "image/png" }), "cartao.png");
      body = form;
    } else { body = JSON.stringify(fields); headers = { "Content-Type": "application/json" }; }
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: "POST", headers, body, signal: controller });
    const data = (await response.json().catch(() => ({}))) as { ok?: boolean; result?: { message_id?: number }; description?: string };
    if (!data.ok) console.error(JSON.stringify({ event: "telegram_cartao", method, status: response.status, message: String(data.description ?? "").slice(0, 140) }));
    return { ok: data.ok === true, id: data.result?.message_id ?? null };
  } catch {
    // Sem resposta a tempo, a mensagem pode ter chegado: não se repete.
    return { ok: controller.aborted, id: null };
  }
};
const isEnd = (e: FeedEvent): e is GameEvent => e.tipo === "fim";
const markOf = (e: GameEvent) => `${e.ao.join("-")}|${(e.apostas ?? []).map((b) => `${b.titulo}:${b.nula ? "n" : b.won ?? ""}`).join("|")}`;
const isOpen = (t: LiveTip) => t.won === undefined && !t.nula;
/** O que uma conversa escolheu receber lê-se da mesma forma numa aposta de antes do jogo. */
const asTip = (p: PrePick): LiveTip => ({ ...p, vivo: true }) as unknown as LiveTip;
const buttons = () => {
  const base = (process.env.APP_PUBLIC_URL ?? "").trim().replace(/\/$/, "");
  return base.startsWith("https://") ? { reply_markup: { inline_keyboard: [[{ text: "Abrir na app", url: `${base}/?pagina=vivo` }]] } } : {};
};
/** Uma mensagem só de texto. Com `erase` apaga essa mensagem em vez de enviar. */
export const sendText = (chat: string, text: string | null, send: Bot = bot, erase?: number): Promise<Reply> =>
  erase !== undefined ? send("deleteMessage", { chat_id: chat, message_id: erase }) : send("sendMessage", { chat_id: chat, text: text ?? "", disable_web_page_preview: true, ...buttons() });
type Fallback = () => Promise<{ lista: Target[]; certo: boolean } | null>;
const fromBot: Fallback = async () => (await import("./handlers/telegram.ts")).liveTargets();
type Options = { /** Linhas que o administrador cancelou: não se enviam. */ escondidas?: ReadonlySet<string>; /** Ainda há jogos por começar hoje. */ later?: boolean; targets?: Fallback; drawDay?: typeof summaryPng; drawEvent?: typeof eventPng; now?: number; store?: Store; send?: Bot; draw?: (tip: LiveTip) => Promise<Buffer | null>; drawResult?: typeof resultPng; drawMulti?: (multi: Multi) => Promise<Buffer | null>; wait?: (ms: number) => Promise<unknown> };
const active = () => Boolean((process.env.TELEGRAM_BOT_TOKEN ?? "").trim());
const NOTHING: Reply = { ok: false, id: null };
/** Uma imagem numa conversa. Se falhar tenta-se outra vez; texto nunca segue: por escrito, só o administrador. */
async function sendImage(chat: string, art: Buffer | null, send: Bot, extra: Record<string, unknown> = {}): Promise<Reply> {
  if (!art) return NOTHING;
  const go = () => send("sendPhoto", { chat_id: chat, photo: "attach://cartao", ...extra, ...buttons() }, art), first = await go();
  return first.ok ? first : go();
}
/** Desenha um cartão, com uma segunda tentativa. */
const drawn = async (make: () => Promise<Buffer | null>): Promise<Buffer | null> => (await make().catch(() => null)) ?? (await make().catch(() => null));
/** Envia um cartão a uma conversa, só com a imagem. */
export async function sendCard(chat: string, tip: LiveTip, { send = bot, draw = cardPng }: Options = {}, art?: Buffer | null): Promise<Reply & { foto: boolean }> {
  const reply = await sendImage(chat, art === undefined ? await drawn(() => draw(tip)) : art, send);
  return { ...reply, foto: reply.ok };
}
/** Um jogo das múltiplas ou das escolhas do dia não tem aposta ao vivo: vale a equipa, o campeonato e o desporto dele. */
function follows(target: Target, e: GameEvent, tips: readonly LiveTip[]): boolean {
  const stand = e.casa_ && e.fora_ ? { matchId: e.jogo, match: `${e.casa_.nome} – ${e.fora_.nome}`, ligaId: e.ligaId, sport: e.sport, odds: 99 } as LiveTip : null;
  return tips.some((tip) => accepts(target, tip)) || ((!tips.length || Boolean(e.falado)) && stand !== null && accepts(target, stand));
}
export async function deliverCards(feed: Feed, options: Options = {}): Promise<{ enviados: number; fechados: number; resumos: number; multiplas: number; eventos: number }> {
  const none = { enviados: 0, fechados: 0, resumos: 0, multiplas: 0, eventos: 0 };
  if (!options.send && !active()) return none;
  const now = options.now ?? Date.now(), store = options.store ?? cardStore(), send = options.send ?? bot, draw = options.draw ?? cardPng, wait = options.wait ?? ((ms: number) => new Promise((done) => setTimeout(done, ms)));
  const ledger = Object.fromEntries(Object.entries((await store.get<Ledger>("enviados").catch(() => null)) ?? {}).filter(([, s]) => now - s.em < KEEP * 1000));
  // Outro servidor pode ter gravado entretanto: junta-se o que ele marcou em vez de o apagar.
  const save = async () => {
    for (const [key, other] of Object.entries((await store.get<Ledger>("enviados").catch(() => null)) ?? {})) {
      const own = ledger[key];
      ledger[key] = own ? { ...own, foto: own.foto || other.foto, chats: { ...other.chats, ...own.chats }, ...(own.fechos || other.fechos ? { fechos: { ...other.fechos, ...own.fechos } } : {}), ...(own.fechada || other.fechada ? { fechada: true as const } : {}) } : other;
    }
    await store.set("enviados", ledger, KEEP);
  };
  const hidden = options.escondidas ?? new Set<string>(), shows = (...ids: string[]) => !ids.some((id) => hidden.has(id));
  // O fim do jogo sem as apostas canceladas. Os que seguiram antes desta regra não se corrigem: o resultado deles sai à parte.
  const ends = limpaFim(feed.eventos, [...hidden], feed.apostas).filter(isEnd).filter((e) => { const own = ledger[`evento|${e.id}`], age = now - Date.parse(e.em); return own ? own.fim !== undefined && age < END_EDIT : age < END_AGE; });
  const fresh = feed.apostas.filter((t) => !t.bot && isOpen(t) && shows(`t:${tipKey(t)}`) && now - Date.parse(t.em) < AGE && !ledger[tipKey(t)]), over_ = feed.apostas.filter((t) => { const s = ledger[tipKey(t)]; return s && !s.fechada && !isOpen(t) && shows(`t:${tipKey(t)}`, `f:${tipKey(t)}`); }), told = noFim(ends), ended = over_.filter((t) => !told(t));
  const today = dayOf(new Date(now).toISOString()), hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Lisbon", hour: "2-digit", hourCycle: "h23" }).format(now)), yesterday = dayOf(new Date(now - DAY * 1000).toISOString());
  // O resumo segue à noite, quando já não há nada por decidir nem jogos por começar. Se os jogos acabarem de madrugada, espera pela manhã.
  const over = [hour >= 9 && hour < 13 ? yesterday : "", hour >= SUMMARY_FROM && !feed.seguidos && !options.later ? today : ""].filter((day) => day && shows(`r:${day}`) && !ledger[`resumo|${day}`] && summaryLines(feed.apostas.filter((t) => t.day === day), today, true).length);
  // Só antes do primeiro jogo e até 7 horas depois de feita: o robô gratuito chega a falhar 4 horas seguidas, e se a memória se perder não se repete à noite.
  const multis = (feed.multiplas ?? []).filter((m) => isOpenMulti(m) && shows(`m:${m.id}`) && !ledger[`multi|${m.id}`] && multiStart(m) - now > MULTI_LEFT && now - Date.parse(m.em) < MULTI_AGE), closed = (feed.multiplas ?? []).filter((m) => { const s = ledger[`multi|${m.id}`]; return s && !s.fechada && !isOpenMulti(m) && shows(`m:${m.id}`, `n:${m.id}`); });
  // Golos, expulsões e o que vai começar: o mesmo que a página mostra, sem tocar no telefone.
  const news = feed.eventos.filter((e) => !isEnd(e) && now - Date.parse(e.em) < EVENT_AGE && !ledger[`evento|${e.id}`] && shows(e.id));
  // O que se decidiu depois do apito escreve-se no cartão que já lá está, sem mensagem nova.
  const lacks = (own: Sent, say: string) => Object.entries(own.fim ?? {}).filter(([, c]) => c.diz !== say && c.n < END_TRIES).map(([chat]) => chat);
  const redo = ends.filter((e) => { const own = ledger[`evento|${e.id}`]; return !own || (now - (own.tentou ?? 0) >= END_WAIT && lacks(own, markOf(e)).length > 0); });
  if (!news.length && !redo.length && !over_.length && !fresh.length && !ended.length && !over.length && !multis.length && !closed.length) return none;
  // Sem a lista guardada, lê-se da base de dados; se ela não responder, vale a conversa configurada pelo dono.
  const targets = await readTargets(store, options.targets ?? fromBot);
  if (!targets?.length) return none;
  // Marca antes de enviar: dois servidores ao mesmo tempo não mandam a dobrar.
  for (const t of fresh) ledger[tipKey(t)] = { em: now, foto: false, chats: {} };
  for (const t of over_) ledger[tipKey(t)].fechada = true;
  for (const m of multis) ledger[`multi|${m.id}`] = { em: now, foto: false, chats: {} };
  for (const m of closed) ledger[`multi|${m.id}`].fechada = true;
  for (const day of over) ledger[`resumo|${day}`] = { em: now, foto: false, chats: {}, fechada: true };
  await save();
  const out = { ...none }, began = Date.now();
  /** O resultado responde sempre à mensagem da aposta. */
  const answer = (id: number | null) => (id !== null ? { reply_parameters: { message_id: id, allow_sending_without_reply: true } } : {});
  const post = async (chat: string, art: Buffer | null, id: number | null, quiet = false): Promise<Reply & { foto: boolean }> => {
    const reply = await sendImage(chat, art, send, { ...(quiet ? { disable_notification: true } : {}), ...answer(id) });
    return { ...reply, foto: reply.ok };
  };
  /** As conversas recebem todas ao mesmo tempo; o Telegram só pede um segundo entre mensagens da mesma. */
  const each = async <T>(list: readonly T[], one: (item: T) => Promise<unknown>) => { for (let i = 0; i < list.length; i += 25) { await Promise.all(list.slice(i, i + 25).map(one)); await wait(1100); } };
  // As imagens começam logo a ser feitas: quando chega a vez de cada aposta, já está pronta.
  const arts = new Map(fresh.filter((tip) => targets.some((t) => accepts(t, tip))).map((tip) => [tipKey(tip), drawn(() => draw(tip))]));
  for (const tip of fresh) {
    const own = ledger[tipKey(tip)], wanted = targets.filter((t) => accepts(t, tip)), art = (await arts.get(tipKey(tip))) ?? null;
    await each(wanted, async ({ chatId: chat }) => {
      const reply = await sendCard(chat, tip, { send, draw }, art);
      if (reply.ok) { own.chats[chat] = reply.id; own.foto = reply.foto; out.enviados += 1; }
    });
    await save();
  }
  const drawMulti = options.drawMulti ?? multiPng;
  for (const m of multis) {
    const own = ledger[`multi|${m.id}`], wanted = targets.filter((t) => acceptsMulti(t, m)), art = wanted.length ? await drawn(() => drawMulti(m)) : null;
    await each(wanted, async ({ chatId: chat }) => {
      const reply = await post(chat, art, null);
      if (reply.ok) { own.chats[chat] = reply.id; own.foto = reply.foto; out.multiplas += 1; }
    });
    await save();
  }
  for (const tip of ended) {
    const own = ledger[tipKey(tip)], chats = Object.entries(own.chats).filter(([chat]) => targets.some((t) => t.chatId === chat)), tally = dayTally(feed.apostas, tip), art = chats.length ? await drawn(() => (options.drawResult ?? resultPng)(tip, tally)) : null;
    await each(chats, async ([chat, id]) => { const reply = await post(chat, art, id); if (reply.ok) { (own.fechos ??= {})[chat] = reply.id; out.fechados += 1; } });
  }
  for (const m of closed) {
    const own = ledger[`multi|${m.id}`], chats = Object.entries(own.chats).filter(([chat]) => targets.some((t) => t.chatId === chat)), art = chats.length ? await drawn(() => drawMulti(m)) : null;
    await each(chats, async ([chat, id]) => { const reply = await post(chat, art, id); if (reply.ok) { (own.fechos ??= {})[chat] = reply.id; out.fechados += 1; } });
  }
  for (const day of over) for (const target of targets.filter((t) => t.resumo !== false)) {
    // Cada conversa recebe a conta das apostas que quis receber.
    const tips = counted(feed.apostas).filter((t) => t.day === day && accepts(target, t)), line = summaryLines(tips, today, true)[0];
    if (line?.tipo !== "resumo") continue;
    const art = await drawn(() => (options.drawDay ?? summaryPng)(day, line.resumo, tips)), reply = await sendImage(target.chatId, art, send);
    if (reply.ok) { ledger[`resumo|${day}`].chats[target.chatId] = reply.id; out.resumos += 1; }
    await wait(1100);
  }
  // O fim de cada jogo, numa só mensagem por conversa. Se falhar tenta-se na volta seguinte, e só em quem ficou a faltar.
  for (const e of redo) {
    if (Date.now() - began > EVENT_TIME) break;
    const key = `evento|${e.id}`, say = markOf(e), tips = feed.apostas.filter((t) => t.matchId === e.jogo), had = (chat: string) => tips.some((tip) => !tip.fimMinuto && ledger[tipKey(tip)]?.chats[chat] !== undefined);
    // Jogadores e cantos de antes do jogo também vêm aqui: interessam a quem recebe tudo, seja qual for a odd.
    const more = (e.apostas ?? []).some((b) => !tips.some((t) => t.title === b.titulo)), open = (t: Target) => more && acceptsAll(t) && !t.semDesportos?.includes(e.sport ?? "football");
    // Quem recebeu uma aposta deste jogo recebe sempre o fim, mesmo sem querer golos: é lá que vem o resultado.
    const own = (ledger[key] ??= { em: now, foto: false, chats: {}, fechada: true, fim: Object.fromEntries(targets.filter((t) => had(t.chatId) || (t.eventos !== false && (follows(t, e, tips) || open(t)))).map((t) => [t.chatId, { diz: "", n: 0 }])) });
    const chats = lacks(own, say).filter((chat) => targets.some((t) => t.chatId === chat));
    own.tentou = now;
    for (const chat of chats) own.fim![chat].n += 1;
    await save();
    const art = chats.length ? await drawn(() => (options.drawEvent ?? eventPng)(e)) : null;
    if (!art) continue;
    await each(chats, async (chat) => {
      const id = ledger[key].chats[chat], about = tips.map((tip) => ledger[tipKey(tip)]?.chats[chat]).find((n) => typeof n === "number") ?? null;
      const reply = typeof id === "number" ? await send("editMessageMedia", { chat_id: chat, message_id: id, media: { type: "photo", media: "attach://cartao" }, ...buttons() }, art) : await post(chat, art, about, !had(chat));
      if (!reply.ok) return;
      if (typeof id !== "number") { ledger[key].chats[chat] = reply.id; out.eventos += 1; }
      ledger[key].fim![chat] = { diz: say, n: 0 };
    });
    await save();
  }
  // No fim, para nunca tirarem a vez a uma aposta ou a um resultado; cada um só se marca quando chega a sua vez.
  for (const e of news) {
    if (Date.now() - began > EVENT_TIME) break;
    ledger[`evento|${e.id}`] = { em: now, foto: false, chats: {}, fechada: true };
    await save();
    if (e.tipo === "antes" || (e.tipo === "feitos" && e.pre)) {
      // Um jogo que entretanto começou já não é "antes do jogo".
      const still = e.tipo === "antes" ? e.escolhas.filter((p) => Date.parse(p.kickoff) > now) : e.escolhas;
      // Cada conversa recebe só as apostas que quis receber; quem recebe o mesmo leva a mesma imagem.
      const images = new Map<string, Buffer | null>();
      for (const target of targets.filter((t) => t.eventos !== false)) {
        const own = { ...e, escolhas: still.filter((p) => accepts(target, asTip(p))) } as typeof e;
        if (!own.escolhas.length) continue;
        const key = own.escolhas.map((p) => p.market + p.matchId + p.title).join("|");
        if (!images.has(key)) images.set(key, await drawn(() => (options.drawEvent ?? eventPng)(own)));
        const reply = await post(target.chatId, images.get(key) ?? null, null, true);
        if (reply.ok) { ledger[`evento|${e.id}`].chats[target.chatId] = reply.id; out.eventos += 1; }
        await wait(1100);
      }
      continue;
    }
    const tips = !isGameEvent(e) ? [] : feed.apostas.filter((t) => t.matchId === e.jogo);
    const wanted = targets.filter((t) => t.eventos !== false && (isGameEvent(e) ? follows(t, e, tips) : acceptsAll(t))), art = wanted.length ? await drawn(() => (options.drawEvent ?? eventPng)(e)) : null;
    await each(wanted, async (target) => {
      const about = tips.map((tip) => ledger[tipKey(tip)]?.chats[target.chatId]).find((id) => typeof id === "number") ?? null;
      const reply = await post(target.chatId, art, about, true);
      if (reply.ok) { ledger[`evento|${e.id}`].chats[target.chatId] = reply.id; out.eventos += 1; }
    });
  }
  if (news.length) await save();
  await save();
  return out;
}
/** Apaga do Telegram uma linha da conversa. O Telegram só deixa apagar o que tem menos de dois dias. */
export async function takeBack(line: string, options: { store?: Store; send?: Bot } = {}): Promise<{ telegram: number; falhou: number }> {
  const store = options.store ?? cardStore(), send = options.send ?? bot, ledger = await deliveredCards(store), [, kind, rest] = /^([tfmnr]):(.+)$/s.exec(line) ?? [];
  const key = kind === "t" || kind === "f" ? rest : kind === "m" || kind === "n" ? `multi|${rest}` : kind === "r" ? `resumo|${rest}` : "", own = ledger[ledger[`evento|${line}`] ? `evento|${line}` : key];
  if (!own) return { telegram: 0, falhou: 0 };
  // Cancelar a aposta leva também o resultado; cancelar só o resultado deixa a aposta.
  const wanted = [...(kind === "f" || kind === "n" ? [] : Object.entries(own.chats)), ...Object.entries(own.fechos ?? {})].filter((c): c is [string, number] => typeof c[1] === "number");
  const done = await Promise.all(wanted.map(([chat, id]) => sendText(chat, null, send, id).then((r) => r.ok, () => false)));
  return { telegram: done.filter(Boolean).length, falhou: done.filter((ok) => !ok).length };
}
/** O que já seguiu para cada conversa, para o bot contar estas apostas nos resumos e aprender com elas. */
export const deliveredCards = async (store: Store = cardStore()): Promise<Ledger> => (await store.get<Ledger>("enviados").catch(() => null)) ?? {};
/** Só números, para conferir que os cartões estão a seguir. Nunca diz para quem. */
export async function cardStatus(store: Store = cardStore()): Promise<{ conversas: number | null; enviados: number; fechados: number; comImagem: number; resumos: number; multiplas: number }> {
  const [targets, ledger] = await Promise.all([readTargets(store), deliveredCards(store)]), all = Object.entries(ledger).filter(([, s]) => Object.keys(s.chats).length), cards = all.filter(([key]) => !/^(resumo|multi|evento)\|/.test(key)).map(([, s]) => s);
  return { conversas: targets?.length ?? null, enviados: cards.length, fechados: cards.filter((s) => s.fechada).length, comImagem: cards.filter((s) => s.foto).length, resumos: all.filter(([key]) => key.startsWith("resumo|")).length, multiplas: all.filter(([key]) => key.startsWith("multi|")).length };
}
/** Uma múltipla de hoje numa conversa, a pedido. Fica no registo, para também receber o resultado. */
export async function sendMulti(chat: string, multi: Multi, { send = bot, drawMulti = multiPng, store = cardStore() }: Options = {}): Promise<Reply> {
  const reply = await showMulti(chat, multi, send, drawMulti), key = `multi|${multi.id}`;
  if (reply.ok && isOpenMulti(multi)) {
    const ledger = await deliveredCards(store), own = ledger[key];
    // Sem registo ainda não seguiu para ninguém: não se marca, para não tirar a vez ao envio normal.
    if (own && !(chat in own.chats)) await store.set("enviados", { ...ledger, [key]: { ...own, chats: { ...own.chats, [chat]: reply.id } } }, KEEP).catch(() => undefined);
  }
  return reply;
}
async function showMulti(chat: string, multi: Multi, send: Bot, drawMulti: (multi: Multi) => Promise<Buffer | null>): Promise<Reply> {
  return sendImage(chat, await drawn(() => drawMulti(multi)), send);
}
