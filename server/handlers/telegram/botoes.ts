/** Botões dentro das mensagens: carregar muda a mensagem que já lá está, sem enviar outra. */
import { escapeTelegramMarkdownV2, isValidPublicHttpUrl, type TelegramSubscriberPrefs } from "../../../src/lib/telegram-alerts.ts";
import { alertsButtons, alertsText, toggleAlert, formatCounts, formatDayPicks, formatSportPicks, parseView, viewButtons, type View } from "../../../src/lib/telegram-escolhas.ts";
import { ptTelegram } from "../../../src/pt/texto.ts";
import { loadCounts, loadPublicPicks, loadSportPicks } from "../../dados.ts";
import { checkRateLimit } from "../../http-utils.ts";
import { noteChange } from "../../telegram-inscritos.ts";
import { lisbonDateKey } from "./helpers.ts";
import { hydrateStoreAsync, persistStoreAsync, type TelegramStore } from "./store.ts";

const PAUSED = "As recomendações estão em pausa. Vê os resultados anteriores com /registo.";
/** As escolhas de hoje ou, se já não houver nenhuma por jogar, as de amanhã. */
export async function viewText(view: View, now = Date.now()): Promise<string | null> {
  const appUrl = isValidPublicHttpUrl(process.env.APP_PUBLIC_URL), today = lisbonDateKey(new Date(now));
  if (view.kind === "c") return formatCounts(await loadCounts().catch(() => null), today, appUrl, view.sport);
  if (view.kind === "m") return formatSportPicks(await loadSportPicks(), today, appUrl, "", view.tier);
  const file = await loadPublicPicks().catch(() => null), tomorrow = lisbonDateKey(new Date(now + 86_400_000)), { tier } = view;
  if (file?.pausa) return escapeTelegramMarkdownV2(PAUSED);
  const open = (file?.escolhas ?? []).some((p) => p.day === today && Date.parse(p.kickoff) > now);
  return open ? formatDayPicks(file, today, { appUrl, tier }) : formatDayPicks(file, tomorrow, { appUrl, tomorrow: true, tier }) ?? formatDayPicks(file, today, { appUrl, tier });
}

const api = async (method: string, body: unknown): Promise<{ ok?: boolean; result?: unknown } | null> => {
  const token = (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  if (!token) return null;
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(8000), body: JSON.stringify(body) });
    return (await response.json().catch(() => null)) as { ok?: boolean; result?: unknown } | null;
  } catch { return null; }
};

export type Callback = { id?: string; data?: string; from?: { id?: number }; message?: { message_id?: number; chat?: { id?: number | string } } };
export async function handleCallback(query: Callback): Promise<boolean> {
  const id = typeof query.id === "string" ? query.id : "", view = typeof query.data === "string" ? parseView(query.data) : null, chat = String(query.message?.chat?.id ?? ""), message = query.message?.message_id;
  if (!id) return false;
  if (typeof query.data === "string" && query.data.startsWith("a:") && /^-?\d{4,20}$/.test(chat) && Number.isInteger(message)) return changeAlerts(id, query.data, chat, message!, query.from?.id);
  if (!view || !/^-?\d{4,20}$/.test(chat) || !Number.isInteger(message)) { await api("answerCallbackQuery", { callback_query_id: id }); return false; }
  if (!checkRateLimit(`botoes:${chat}`, 30, 60_000).allowed) { await api("answerCallbackQuery", { callback_query_id: id, text: "Espera uns segundos." }); return false; }
  // Responde já, para o botão não ficar a rodar enquanto se leem os dados.
  const [, text] = await Promise.all([api("answerCallbackQuery", { callback_query_id: id }), viewText(view)]);
  if (!text) return false;
  const edited = await api("editMessageText", { chat_id: chat, message_id: message, text: ptTelegram(text), parse_mode: "MarkdownV2", disable_web_page_preview: true, reply_markup: viewButtons(view) });
  return edited?.ok === true;
}

/** Num grupo só um administrador muda o que o grupo recebe. */
async function mayChange(chat: string, user: number | undefined): Promise<boolean> {
  if (!chat.startsWith("-")) return true;
  if (!user) return false;
  const member = (await api("getChatMember", { chat_id: chat, user_id: user }))?.result as { status?: string } | undefined;
  return member?.status === "creator" || member?.status === "administrator";
}
async function changeAlerts(id: string, data: string, chat: string, message: number, user: number | undefined): Promise<boolean> {
  if (!checkRateLimit(`botoes:${chat}`, 30, 60_000).allowed) { await api("answerCallbackQuery", { callback_query_id: id, text: "Espera uns segundos." }); return false; }
  if (!(await mayChange(chat, user))) { await api("answerCallbackQuery", { callback_query_id: id, text: "Só um administrador do grupo pode mudar isto." }); return false; }
  const store = await hydrateStoreAsync(), next = toggleAlert(prefsOf(store, chat), data, new Date().toISOString());
  if (!next) { await api("answerCallbackQuery", { callback_query_id: id }); return false; }
  store.subscribers[chat] = next;
  await noteChange(next).catch(() => undefined);
  await Promise.all([api("answerCallbackQuery", { callback_query_id: id, text: "Guardado." }), persistStoreAsync(store)]);
  const edited = await api("editMessageText", { chat_id: chat, message_id: message, text: ptTelegram(alertsText(next)), parse_mode: "MarkdownV2", reply_markup: alertsButtons(next) });
  return edited?.ok === true;
}
export const prefsOf = (store: Pick<TelegramStore, "subscribers">, chat: string): TelegramSubscriberPrefs =>
  store.subscribers[chat] ?? { chatId: chat, active: true, preMatch: true, live: true, minEv: 0.02, leagues: [], updatedAt: new Date(0).toISOString() };

export const UPDATES = ["message", "channel_post", "callback_query"];
/** O bot já ligado não recebia os toques nos botões: completa o pedido sem mexer no resto. */
export async function ensureButtons(): Promise<boolean> {
  const secret = (process.env.TELEGRAM_WEBHOOK_SECRET ?? "").trim(), base = isValidPublicHttpUrl(process.env.APP_PUBLIC_URL), own = base ? `${base}/api/telegram/webhook` : "";
  if (!secret || !own.startsWith("https://")) return false;
  const info = (await api("getWebhookInfo", {}))?.result as { url?: string; allowed_updates?: string[] } | undefined;
  if (info?.url !== own || info.allowed_updates?.includes("callback_query")) return false;
  return (await api("setWebhook", { url: own, secret_token: secret, allowed_updates: UPDATES }))?.ok === true;
}
