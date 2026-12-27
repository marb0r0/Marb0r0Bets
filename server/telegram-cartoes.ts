/**
 * Leva os cartões da página Ao vivo ao Telegram: a mesma aposta, à mesma hora, uma só vez por conversa.
 * Quando a aposta fecha, o cartão passa a mostrar o resultado e segue uma resposta curta.
 */
import { counted, summaryLines, tipKey, type DaySummary, type Feed, type LiveTip } from "../src/lib/conversa.ts";
import { dayOf } from "../src/lib/day-picks.ts";
import { pt } from "../src/pt/texto.ts";
import { cardPng, summaryPng } from "./cartao-imagem.ts";
import { DAY, type Store } from "./memoria.ts";
import { accepts, cardStore, readTargets, type Target } from "./telegram-inscritos.ts";

const AGE = 8 * 60_000, KEEP = 3 * DAY, SUMMARY_FROM = 22;
type Sent = { em: number; foto: boolean; chats: Record<string, number | null>; fechada?: true };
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
const closing = (tip: LiveTip) => (tip.nula ? "Não conta: o jogo não acabou no tempo normal." : `${tip.won ? "Certa" : "Errada"}: ${tip.score}${tip.fimMinuto ? `, ${pt(tip.fimMinuto)}` : ", no fim"}`);
const buttons = () => {
  const base = (process.env.APP_PUBLIC_URL ?? "").trim().replace(/\/$/, "");
  return base.startsWith("https://") ? { reply_markup: { inline_keyboard: [[{ text: "Abrir na app", url: `${base}/?pagina=vivo` }]] } } : {};
};
type Fallback = () => Promise<{ lista: Target[]; certo: boolean } | null>;
const fromBot: Fallback = async () => (await import("./handlers/telegram.ts")).liveTargets();
type Options = { targets?: Fallback; drawDay?: typeof summaryPng; now?: number; store?: Store; send?: Bot; draw?: (tip: LiveTip) => Promise<Buffer | null>; wait?: (ms: number) => Promise<unknown> };
const active = () => Boolean((process.env.TELEGRAM_BOT_TOKEN ?? "").trim());
/** Envia um cartão a uma conversa; sem imagem vai o texto. */
export async function sendCard(chat: string, tip: LiveTip, { send = bot, draw = cardPng }: Options = {}, art?: Buffer | null): Promise<Reply & { foto: boolean }> {
  const photo = art === undefined ? await draw(tip) : art;
  if (photo) {
    const reply = await send("sendPhoto", { chat_id: chat, photo: "attach://cartao", caption: captionOf(tip), ...buttons() }, photo);
    if (reply.ok) return { ...reply, foto: true };
  }
  return { ...(await send("sendMessage", { chat_id: chat, text: captionOf(tip), disable_web_page_preview: true, ...buttons() })), foto: false };
}
export async function deliverCards(feed: Feed, options: Options = {}): Promise<{ enviados: number; fechados: number; resumos: number }> {
  const none = { enviados: 0, fechados: 0, resumos: 0 };
  if (!options.send && !active()) return none;
  const now = options.now ?? Date.now(), store = options.store ?? cardStore(), send = options.send ?? bot, draw = options.draw ?? cardPng, wait = options.wait ?? ((ms: number) => new Promise((done) => setTimeout(done, ms)));
  const ledger = Object.fromEntries(Object.entries((await store.get<Ledger>("enviados").catch(() => null)) ?? {}).filter(([, s]) => now - s.em < KEEP * 1000));
  const save = () => store.set("enviados", ledger, KEEP);
  const fresh = feed.apostas.filter((t) => !t.bot && isOpen(t) && now - Date.parse(t.em) < AGE && !ledger[tipKey(t)]), ended = feed.apostas.filter((t) => { const s = ledger[tipKey(t)]; return s && !s.fechada && !isOpen(t); });
  const today = dayOf(new Date(now).toISOString()), hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Lisbon", hour: "2-digit", hourCycle: "h23" }).format(now)), yesterday = dayOf(new Date(now - DAY * 1000).toISOString());
  // O resumo segue à noite, quando já não há nada por decidir. Se os jogos acabarem de madrugada, espera pela manhã.
  const over = [hour >= 9 && hour < 13 ? yesterday : "", hour >= SUMMARY_FROM && !feed.seguidos ? today : ""].filter((day) => day && !ledger[`resumo|${day}`] && summaryLines(feed.apostas.filter((t) => t.day === day), today, true).length);
  if (!fresh.length && !ended.length && !over.length) return none;
  // Sem a lista guardada, lê-se da base de dados; se ela não responder, vale a conversa configurada pelo dono.
  const targets = await readTargets(store, options.targets ?? fromBot);
  if (!targets?.length) return none;
  // Marca antes de enviar: dois servidores ao mesmo tempo não mandam a dobrar.
  for (const t of fresh) ledger[tipKey(t)] = { em: now, foto: false, chats: {} };
  for (const t of ended) ledger[tipKey(t)].fechada = true;
  for (const day of over) ledger[`resumo|${day}`] = { em: now, foto: false, chats: {}, fechada: true };
  await save();
  const out = { ...none };
  for (const tip of fresh) {
    const own = ledger[tipKey(tip)], wanted = targets.filter((t) => accepts(t, tip)), art = wanted.length ? await draw(tip).catch(() => null) : null;
    for (const { chatId: chat } of wanted) {
      const reply = await sendCard(chat, tip, { send, draw }, art);
      if (reply.ok) { own.chats[chat] = reply.id; own.foto = reply.foto; out.enviados += 1; }
      await wait(1100);
    }
  }
  for (const tip of ended) {
    const own = ledger[tipKey(tip)], art = own.foto ? await draw(tip).catch(() => null) : null;
    for (const [chat, id] of Object.entries(own.chats)) {
      if (!targets.some((t) => t.chatId === chat)) continue;
      if (id !== null && own.foto && art) await send("editMessageMedia", { chat_id: chat, message_id: id, media: { type: "photo", media: "attach://cartao", caption: captionOf(tip) }, ...buttons() }, art);
      const reply = await send("sendMessage", { chat_id: chat, text: `${tip.nula ? "⚪" : tip.won ? "✅" : "❌"} ${pt(tip.title)}\n${closing(tip)}`, ...(id !== null ? { reply_parameters: { message_id: id, allow_sending_without_reply: true } } : { }) });
      if (reply.ok) out.fechados += 1;
      await wait(1100);
    }
  }
  for (const day of over) for (const target of targets.filter((t) => t.resumo !== false)) {
    // Cada conversa recebe a conta das apostas que quis receber.
    const tips = counted(feed.apostas).filter((t) => t.day === day && accepts(target, t)), line = summaryLines(tips, today, true)[0];
    if (line?.tipo !== "resumo") continue;
    const art = await (options.drawDay ?? summaryPng)(day, line.resumo, tips).catch(() => null), caption = summaryCaption(day, line.resumo);
    const sent = art ? await send("sendPhoto", { chat_id: target.chatId, photo: "attach://cartao", caption, ...buttons() }, art) : null;
    const reply = sent?.ok ? sent : await send("sendMessage", { chat_id: target.chatId, text: caption, ...buttons() });
    if (reply.ok) { ledger[`resumo|${day}`].chats[target.chatId] = reply.id; out.resumos += 1; }
    await wait(1100);
  }
  await save();
  return out;
}
export const summaryCaption = (day: string, { certas, erradas, melhor }: DaySummary): string => {
  const name = new Date(`${day}T12:00:00Z`).toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon", weekday: "long", day: "numeric", month: "long" });
  return `📋 Ao vivo, ${name}\n${certas} ${certas === 1 ? "certa" : "certas"} em ${certas + erradas}${melhor ? `\nA melhor: ${pt(melhor.title)}, odd ${two(melhor.odds)}` : ""}`;
};
/** O que já seguiu para cada conversa, para o bot contar estas apostas nos resumos e aprender com elas. */
export const deliveredCards = async (store: Store = cardStore()): Promise<Ledger> => (await store.get<Ledger>("enviados").catch(() => null)) ?? {};
/** Só números, para conferir que os cartões estão a seguir. Nunca diz para quem. */
export async function cardStatus(store: Store = cardStore()): Promise<{ conversas: number | null; enviados: number; fechados: number; comImagem: number; resumos: number }> {
  const [targets, ledger] = await Promise.all([readTargets(store), deliveredCards(store)]), all = Object.entries(ledger).filter(([, s]) => Object.keys(s.chats).length), cards = all.filter(([key]) => !key.startsWith("resumo|")).map(([, s]) => s);
  return { conversas: targets?.length ?? null, enviados: cards.length, fechados: cards.filter((s) => s.fechada).length, comImagem: cards.filter((s) => s.foto).length, resumos: all.length - cards.length };
}
