/** Mensagens escritas pelo administrador: aparecem na página Ao vivo e seguem para o Telegram. */
import { cleanMessage, type OwnerMessage } from "../src/lib/mensagens.ts";
import { DAY, sharedStore, type Store } from "./memoria.ts";
import { sendText, type Bot } from "./telegram-cartoes.ts";
import { cardStore, readTargets, type Target } from "./telegram-inscritos.ts";

const KEEP = 10 * DAY, MOST = 60;
/** `chats`: a mensagem em cada conversa, para a poder apagar. Nunca sai do servidor. */
type Saved = OwnerMessage & { chats?: Record<string, number | null> };
type Options = { store?: Store; now?: number; send?: Bot; targets?: () => Promise<Target[] | null>; /** Conversa de onde foi escrita: não a recebe outra vez. */ from?: string; push?: (texto: string, id: string) => Promise<unknown> };
// Fica fora da memória da conversa: a volta que segue os jogos grava-a inteira e apagava uma mensagem acabada de chegar.
const ownStore = (): Store => sharedStore("mensagens-v1");
const readAll = async (store: Store): Promise<Saved[]> => { const list = await store.get<Saved[]>("lista"); return Array.isArray(list) ? list : []; };
const people = async (): Promise<Target[] | null> => readTargets(cardStore(), async () => (await import("./handlers/telegram.ts")).liveTargets());

export const readMessages = async (store: Store = ownStore()): Promise<OwnerMessage[]> => (await readAll(store).catch(() => [])).map(({ id, em, texto }) => ({ id, em, texto }));

/** `null` quando o texto não serve ou não se conseguiu guardar. Repetir o mesmo `id` não envia outra vez. */
export async function postMessage(raw: { id?: unknown; texto?: unknown }, options: Options = {}): Promise<{ mensagem: OwnerMessage; telegram: number } | null> {
  const store = options.store ?? ownStore(), texto = cleanMessage(raw.texto), id = typeof raw.id === "string" && /^[\w-]{8,60}$/.test(raw.id) ? raw.id : null;
  if (!texto || !id) return null;
  const before = await readAll(store), known = before.find((m) => m.id === id);
  if (known) return { mensagem: { id, em: known.em, texto: known.texto }, telegram: Object.keys(known.chats ?? {}).length };
  const mensagem: OwnerMessage = { id, em: new Date(options.now ?? Date.now()).toISOString(), texto };
  await store.set("lista", [...before, mensagem].slice(-MOST), KEEP);
  if (!(await readAll(store)).some((m) => m.id === id)) return null;
  await (options.push ?? (async (text, key) => (await import("./avisos.ts")).pushOwnerMessage(text, key, { now: options.now })))(texto, id).catch(() => 0);
  const targets = ((await (options.targets ?? people)().catch(() => null)) ?? []).filter((t) => t.chatId !== options.from), chats: Record<string, number | null> = {};
  for (const { chatId } of targets) { const reply = await sendText(chatId, `💬 ${texto}`, options.send); if (reply.ok) chats[chatId] = reply.id; }
  await store.set("lista", (await readAll(store)).map((m) => (m.id === id ? { ...m, chats } : m)), KEEP);
  return { mensagem, telegram: Object.keys(chats).length };
}
/** Apaga na app e, enquanto o Telegram deixar, em cada conversa. */
export async function removeMessage(id: string, options: Pick<Options, "store" | "send"> = {}): Promise<boolean> {
  const store = options.store ?? ownStore(), list = await readAll(store), own = list.find((m) => m.id === id);
  if (!own) return false;
  await store.set("lista", list.filter((m) => m.id !== id), KEEP);
  for (const [chat, message] of Object.entries(own.chats ?? {})) if (message !== null) await sendText(chat, null, options.send, message);
  return true;
}
