/**
 * Leva os cartões da página Ao vivo ao Telegram: a mesma aposta, à mesma hora, uma só vez por conversa.
 * Quando a aposta fecha, certa ou errada, responde-lhe com o cartão do resultado. As múltiplas do dia seguem da mesma forma.
 */
import { counted, dayTally, isGameEvent, type FeedEvent, summaryLines, summaryNote, tipKey, type DaySummary, type Feed, type LiveTip } from "../src/lib/conversa.ts";
import { outText } from "../src/lib/especiais.ts";
import { dayOf } from "../src/lib/day-picks.ts";
import { lisbonTime } from "../src/lib/hora.ts";
import { isOpenMulti, multiChance, multiName, multiOdds, multiStart, type Multi } from "../src/lib/multiplas.ts";
import { percentText } from "../src/lib/percentagem.ts";
import { byGame, type PrePick } from "../src/lib/pre-vivo.ts";
import { pt } from "../src/pt/texto.ts";
import { cardPng, eventPng, multiPng, resultPng, summaryPng } from "./cartao-imagem.ts";
import { DAY, type Store } from "./memoria.ts";
import { accepts, acceptsAll, acceptsMulti, cardStore, readTargets, type Target } from "./telegram-inscritos.ts";

const AGE = 8 * 60_000, KEEP = 3 * DAY, SUMMARY_FROM = 22, MULTI_LEFT = 5 * 60_000, MULTI_AGE = 7 * 3_600_000, EVENT_AGE = 6 * 60_000, /** O servidor tem 60 segundos por volta: os acontecimentos que não couberem seguem na volta seguinte. */ EVENT_TIME = 32_000;
type Sent = { em: number; foto: boolean; chats: Record<string, number | null>; /** A mensagem do resultado em cada conversa. */ fechos?: Record<string, number | null>; fechada?: true };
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
const two = (v: number) => v.toFixed(2).replace(".", ",");
const isOpen = (t: LiveTip) => t.won === undefined && !t.nula;
export function captionOf(tip: LiveTip): string {
  const head = isOpen(tip) ? "🔴" : tip.nula ? "⚪" : tip.won ? "✅" : "❌";
  return `${head} ${pt(tip.title)}\n${tip.match}\n${isOpen(tip) ? `${tip.casa ? "Odd na casa" : "Odd mínima"} ${two(tip.odds)}, ${Math.round(tip.probability * 100)}% de hipótese` : closing(tip)}`;
}
const closing = (tip: LiveTip) => (tip.nula ? "Não conta: o jogo não acabou no tempo normal." : `${tip.won ? "Certa" : "Errada"}${tip.score ? `: ${tip.score}` : ""}${tip.fimMinuto ? `, ${pt(tip.fimMinuto)}` : ", no fim"}`);
/** O texto que acompanha o cartão do resultado. */
export function resultCaption(tip: LiveTip, tally: { certas: number; total: number } | null): string {
  return `${tip.nula ? "⚪" : tip.won ? "✅" : "❌"} ${pt(tip.title)}\n${tip.match}\n${closing(tip)}${tally && !tip.nula ? `\nHoje: ${tally.certas} ${tally.certas === 1 ? "certa" : "certas"} em ${tally.total}` : ""}`;
}
/** O mesmo em texto, só para quando a imagem não se consegue desenhar. */
export function eventText(e: FeedEvent): string {
  if (e.tipo === "antes") return ["🔵 Pré live", ...byGame(e.escolhas).flatMap((g) => [`${lisbonTime(g[0].kickoff)} ${pt(g[0].match)}`, ...g.map((p) => `     ${percentText(p.probability)} ${pt(p.title)}, odd ${two(p.odds)}`)])].join("\n");
  if (e.tipo === "ausentes") return ["🚑 Ficaram de fora", ...e.escolhas.map((p) => `${pt(p.title)}\n     ${pt(p.match)}. ${outText(p)}${p.entra ? `\n     🔁 Entra: ${pt(p.entra)}` : ""}`)].join("\n");
  if (e.tipo === "feitos") return [e.pre ? "🔵 Pré live, resultados" : "🎯 Jogadores e cantos", ...e.escolhas.map((p) => `${p.won ? "✅" : "❌"} ${pt(p.title)}: ${p.fez ?? p.score ?? ""}\n     ${pt(p.match)}`)].join("\n");
  return `${{ golo: "⚽", anulado: "🚫", vermelho: "🟥", fim: "🏁" }[e.tipo]} ${pt(e.texto)}\n${e.casa_ && e.fora_ ? `${pt(e.casa_.nome)} – ${pt(e.fora_.nome)}, ` : ""}${e.ao[0]}–${e.ao[1]}${e.minuto === "Fim" ? "" : `, ${pt(e.minuto)}`}`;
}
/** O que uma conversa escolheu receber lê-se da mesma forma numa aposta de antes do jogo. */
const asTip = (p: PrePick): LiveTip => ({ ...p, vivo: true }) as unknown as LiveTip;
export function multiCaption(m: Multi, now = Date.now()): string {
  const started = multiStart(m) <= now, open = isOpenMulti(m), legs = m.pernas.map((l) => `${l.nula || l.incerta ? "⚪" : l.won === undefined ? "▫️" : l.won ? "✅" : "❌"} ${pt(l.title)}\n     ${pt(l.match)}${l.won !== undefined ? `, ${l.score}` : l.nula || l.incerta ? ", não conta" : `, ${lisbonTime(l.kickoff)}`}`);
  const head = open ? `🎟 ${multiName(m)}, ${m.pernas.length} jogos${started ? ", já a decorrer" : ""}` : m.nula ? `⚪ ${multiName(m)}: não conta` : m.won ? `✅ ${multiName(m)} certa` : `❌ ${multiName(m)} errada`;
  return [head, ...(m.nula ? [] : [`Odd mínima ${two(multiOdds(m))}${open ? `, ${Math.round(multiChance(m) * 100)}% de hipótese` : ""}`]), "", ...legs].join("\n");
}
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
/** Envia um cartão a uma conversa, só com a imagem. O texto é o último recurso, para nenhuma aposta se perder. */
export async function sendCard(chat: string, tip: LiveTip, { send = bot, draw = cardPng }: Options = {}, art?: Buffer | null): Promise<Reply & { foto: boolean }> {
  const photo = art === undefined ? await draw(tip) : art;
  if (photo) {
    const reply = await send("sendPhoto", { chat_id: chat, photo: "attach://cartao", ...buttons() }, photo);
    if (reply.ok) return { ...reply, foto: true };
  }
  return { ...(await send("sendMessage", { chat_id: chat, text: captionOf(tip), disable_web_page_preview: true, ...buttons() })), foto: false };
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
  const fresh = feed.apostas.filter((t) => !t.bot && isOpen(t) && shows(`t:${tipKey(t)}`) && now - Date.parse(t.em) < AGE && !ledger[tipKey(t)]), ended = feed.apostas.filter((t) => { const s = ledger[tipKey(t)]; return s && !s.fechada && !isOpen(t) && shows(`t:${tipKey(t)}`, `f:${tipKey(t)}`); });
  const today = dayOf(new Date(now).toISOString()), hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Lisbon", hour: "2-digit", hourCycle: "h23" }).format(now)), yesterday = dayOf(new Date(now - DAY * 1000).toISOString());
  // O resumo segue à noite, quando já não há nada por decidir nem jogos por começar. Se os jogos acabarem de madrugada, espera pela manhã.
  const over = [hour >= 9 && hour < 13 ? yesterday : "", hour >= SUMMARY_FROM && !feed.seguidos && !options.later ? today : ""].filter((day) => day && shows(`r:${day}`) && !ledger[`resumo|${day}`] && summaryLines(feed.apostas.filter((t) => t.day === day), today, true).length);
  // Só antes do primeiro jogo e até 7 horas depois de feita: o robô gratuito chega a falhar 4 horas seguidas, e se a memória se perder não se repete à noite.
  const multis = (feed.multiplas ?? []).filter((m) => isOpenMulti(m) && shows(`m:${m.id}`) && !ledger[`multi|${m.id}`] && multiStart(m) - now > MULTI_LEFT && now - Date.parse(m.em) < MULTI_AGE), closed = (feed.multiplas ?? []).filter((m) => { const s = ledger[`multi|${m.id}`]; return s && !s.fechada && !isOpenMulti(m) && shows(`m:${m.id}`, `n:${m.id}`); });
  // Golos, expulsões e o que vai começar: o mesmo que a página mostra, sem tocar no telefone.
  const news = feed.eventos.filter((e) => now - Date.parse(e.em) < EVENT_AGE && !ledger[`evento|${e.id}`] && shows(e.id));
  if (!news.length && !fresh.length && !ended.length && !over.length && !multis.length && !closed.length) return none;
  // Sem a lista guardada, lê-se da base de dados; se ela não responder, vale a conversa configurada pelo dono.
  const targets = await readTargets(store, options.targets ?? fromBot);
  if (!targets?.length) return none;
  // Marca antes de enviar: dois servidores ao mesmo tempo não mandam a dobrar.
  for (const t of fresh) ledger[tipKey(t)] = { em: now, foto: false, chats: {} };
  for (const t of ended) ledger[tipKey(t)].fechada = true;
  for (const m of multis) ledger[`multi|${m.id}`] = { em: now, foto: false, chats: {} };
  for (const m of closed) ledger[`multi|${m.id}`].fechada = true;
  for (const day of over) ledger[`resumo|${day}`] = { em: now, foto: false, chats: {}, fechada: true };
  await save();
  const out = { ...none }, began = Date.now();
  /** O resultado responde sempre à mensagem da aposta. */
  const answer = (id: number | null) => (id !== null ? { reply_parameters: { message_id: id, allow_sending_without_reply: true } } : {});
  const post = async (chat: string, caption: string, art: Buffer | null, id: number | null, quiet = false): Promise<Reply & { foto: boolean }> => {
    const still = quiet ? { disable_notification: true } : {};
    const sent = art ? await send("sendPhoto", { chat_id: chat, photo: "attach://cartao", ...still, ...answer(id), ...buttons() }, art) : null;
    return sent?.ok ? { ...sent, foto: true } : { ...(await send("sendMessage", { chat_id: chat, text: caption, disable_web_page_preview: true, ...still, ...answer(id), ...buttons() })), foto: false };
  };
  /** As conversas recebem todas ao mesmo tempo; o Telegram só pede um segundo entre mensagens da mesma. */
  const each = async <T>(list: readonly T[], one: (item: T) => Promise<unknown>) => { for (let i = 0; i < list.length; i += 25) { await Promise.all(list.slice(i, i + 25).map(one)); await wait(1100); } };
  // As imagens começam logo a ser feitas: quando chega a vez de cada aposta, já está pronta.
  const arts = new Map(fresh.filter((tip) => targets.some((t) => accepts(t, tip))).map((tip) => [tipKey(tip), draw(tip).catch(() => null)]));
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
    const own = ledger[`multi|${m.id}`], wanted = targets.filter((t) => acceptsMulti(t, m)), art = wanted.length ? await drawMulti(m).catch(() => null) : null;
    await each(wanted, async ({ chatId: chat }) => {
      const reply = await post(chat, multiCaption(m), art, null);
      if (reply.ok) { own.chats[chat] = reply.id; own.foto = reply.foto; out.multiplas += 1; }
    });
    await save();
  }
  for (const tip of ended) {
    const own = ledger[tipKey(tip)], chats = Object.entries(own.chats).filter(([chat]) => targets.some((t) => t.chatId === chat)), tally = dayTally(feed.apostas, tip), art = chats.length ? await (options.drawResult ?? resultPng)(tip, tally).catch(() => null) : null;
    await each(chats, async ([chat, id]) => { const reply = await post(chat, resultCaption(tip, tally), art, id); if (reply.ok) { (own.fechos ??= {})[chat] = reply.id; out.fechados += 1; } });
  }
  for (const m of closed) {
    const own = ledger[`multi|${m.id}`], chats = Object.entries(own.chats).filter(([chat]) => targets.some((t) => t.chatId === chat)), art = chats.length ? await drawMulti(m).catch(() => null) : null;
    await each(chats, async ([chat, id]) => { const reply = await post(chat, multiCaption(m), art, id); if (reply.ok) { (own.fechos ??= {})[chat] = reply.id; out.fechados += 1; } });
  }
  for (const day of over) for (const target of targets.filter((t) => t.resumo !== false)) {
    // Cada conversa recebe a conta das apostas que quis receber.
    const tips = counted(feed.apostas).filter((t) => t.day === day && accepts(target, t)), line = summaryLines(tips, today, true)[0];
    if (line?.tipo !== "resumo") continue;
    const art = await (options.drawDay ?? summaryPng)(day, line.resumo, tips).catch(() => null), caption = summaryCaption(day, line.resumo);
    const sent = art ? await send("sendPhoto", { chat_id: target.chatId, photo: "attach://cartao", ...buttons() }, art) : null;
    const reply = sent?.ok ? sent : await send("sendMessage", { chat_id: target.chatId, text: caption, ...buttons() });
    if (reply.ok) { ledger[`resumo|${day}`].chats[target.chatId] = reply.id; out.resumos += 1; }
    await wait(1100);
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
      const drawn = new Map<string, Buffer | null>();
      for (const target of targets.filter((t) => t.eventos !== false)) {
        const own = { ...e, escolhas: still.filter((p) => accepts(target, asTip(p))) } as typeof e;
        if (!own.escolhas.length) continue;
        const key = own.escolhas.map((p) => p.market + p.matchId + p.title).join("|");
        if (!drawn.has(key)) drawn.set(key, await (options.drawEvent ?? eventPng)(own).catch(() => null));
        const reply = await post(target.chatId, eventText(own), drawn.get(key) ?? null, null, true);
        if (reply.ok) { ledger[`evento|${e.id}`].chats[target.chatId] = reply.id; out.eventos += 1; }
        await wait(1100);
      }
      continue;
    }
    const tips = !isGameEvent(e) ? [] : feed.apostas.filter((t) => t.matchId === e.jogo);
    // Um jogo das múltiplas ou das escolhas do dia não tem aposta ao vivo: vale a equipa, o campeonato e o desporto dele.
    const stand = isGameEvent(e) && e.casa_ && e.fora_ ? { matchId: e.jogo, match: `${e.casa_.nome} – ${e.fora_.nome}`, ligaId: e.ligaId, sport: e.sport, odds: 99 } as LiveTip : null;
    const wanted = targets.filter((t) => t.eventos !== false && (!isGameEvent(e) ? acceptsAll(t) : tips.some((tip) => accepts(t, tip)) || ((!tips.length || e.falado) && stand !== null && accepts(t, stand)))), art = wanted.length ? await (options.drawEvent ?? eventPng)(e).catch(() => null) : null;
    await each(wanted, async (target) => {
      const about = tips.map((tip) => ledger[tipKey(tip)]?.chats[target.chatId]).find((id) => typeof id === "number") ?? null;
      const reply = await post(target.chatId, eventText(e), art, about, true);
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
export const summaryCaption = (day: string, resumo: DaySummary): string => {
  const { certas, erradas, melhor, altas, longas } = resumo;
  const name = new Date(`${day}T12:00:00Z`).toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon", weekday: "long", day: "numeric", month: "long" });
  return `📋 Ao vivo, ${name}\n${certas} ${certas === 1 ? "certa" : "certas"} em ${certas + erradas}${altas || longas ? `\n${summaryNote(resumo)}` : ""}${melhor ? `\nA melhor: ${pt(melhor.title)}, odd ${two(melhor.odds)}` : ""}`;
};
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
  const art = await drawMulti(multi), sent = art ? await send("sendPhoto", { chat_id: chat, photo: "attach://cartao", ...buttons() }, art) : null;
  return sent?.ok ? sent : send("sendMessage", { chat_id: chat, text: multiCaption(multi), disable_web_page_preview: true, ...buttons() });
}
