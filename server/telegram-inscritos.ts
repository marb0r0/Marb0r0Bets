/**
 * Quem recebe as apostas ao vivo e o que cada conversa escolheu. Fica também na memória do servidor, para uma inscrição
 * ou um /stop contarem mesmo com a base de dados parada. Nunca sai daqui para dados públicos.
 */
import type { LiveTip } from "../src/lib/conversa.ts";
import type { Multi } from "../src/lib/multiplas.ts";
import { showsOdd } from "../src/lib/odd-vivo.ts";
import { nameSlug } from "../src/lib/slug.ts";
import type { TelegramSubscriberPrefs } from "../src/lib/telegram-alerts.ts";
import { DAY, sharedStore, type Store } from "./memoria.ts";

const KEEP = 30 * DAY, CHAT = /^-?\d{4,20}$/;
export const cardStore = (): Store => sharedStore("telegram-cartoes-v1");
export type Target = Pick<TelegramSubscriberPrefs, "chatId" | "semDesportos" | "ligas" | "resumo" | "eventos" | "multiplas" | "equipas" | "odd">;
type Changes = Record<string, TelegramSubscriberPrefs>;
const slim = ({ chatId, semDesportos, ligas, resumo, eventos, multiplas, equipas, odd }: Target): Target => ({ chatId, ...(odd ? { odd } : {}), ...(semDesportos?.length ? { semDesportos } : {}), ...(ligas && ligas !== "todas" ? { ligas } : {}), ...(resumo === false ? { resumo } : {}), ...(eventos === false ? { eventos } : {}), ...(multiplas === false ? { multiplas } : {}), ...(equipas?.length ? { equipas } : {}) });

export const rememberTargets = (list: readonly Target[], store: Store = cardStore()): Promise<void> => store.set("inscritos", list.filter((t) => CHAT.test(t.chatId)).map(slim), KEEP);
export const readChanges = async (store: Store = cardStore()): Promise<Changes> => (await store.get<Changes>("mudancas").catch(() => null)) ?? {};
/** Guarda a última escolha de uma conversa até a base de dados ou a memória do bot a receberem. */
export async function noteChange(prefs: TelegramSubscriberPrefs, store: Store = cardStore()): Promise<void> {
  if (CHAT.test(prefs.chatId)) await store.set("mudancas", { ...(await readChanges(store)), [prefs.chatId]: prefs }, KEEP);
}
/** Junta as mudanças mais recentes às inscrições guardadas. */
export function withChanges(saved: Record<string, TelegramSubscriberPrefs>, changes: Changes): Record<string, TelegramSubscriberPrefs> {
  const out = { ...saved };
  for (const [id, prefs] of Object.entries(changes)) if (!(out[id]?.updatedAt >= prefs.updatedAt)) out[id] = prefs;
  return out;
}
/** A lista conhecida com as mudanças por cima. `null` quando ainda não se conhece lista nenhuma. */
export async function readTargets(store: Store = cardStore(), fallback?: () => Promise<{ lista: Target[]; certo: boolean } | null>): Promise<Target[] | null> {
  let list = await store.get<Target[]>("inscritos").catch(() => null);
  if (!list && fallback) {
    const found = await fallback().catch(() => null);
    // A lista incompleta não se guarda: a próxima passagem do bot traz a verdadeira.
    if (found?.certo) await rememberTargets(found.lista, store).catch(() => undefined);
    list = found?.lista ?? null;
  }
  const changes = Object.values(await readChanges(store));
  if (!list && !changes.length) return null;
  const by = new Map((list ?? []).map((t) => [t.chatId, t]));
  for (const c of changes) if (c.active && c.live) by.set(c.chatId, slim(c)); else by.delete(c.chatId);
  return [...by.values()];
}

const BIG = /^(por\.1|eng\.1|esp\.1|ita\.1|ger\.1|fra\.1|uefa\.|fifa\.)/, PORTUGAL = /^por\./;
const leagueOf = (tip: LiveTip) => tip.ligaId ?? (tip.matchId.startsWith("om-por-") ? "por.x" : "");
/** Não limitou o futebol, os campeonatos nem as equipas. */
export const acceptsAll = (target: Target): boolean => !target.equipas?.length && (!target.ligas || target.ligas === "todas") && !target.semDesportos?.includes("football");
/** Uma múltipla junta jogos de vários lados: só segue para quem não limitou desportos dela, campeonatos ou equipas. */
export const acceptsMulti = (target: Target, multi: Multi): boolean =>
  target.multiplas !== false && !target.equipas?.length && (!target.ligas || target.ligas === "todas") && !multi.pernas.some((l) => target.semDesportos?.includes(l.sport ?? "football"));
/** Os campeonatos só filtram o futebol: nas outras modalidades só há uma prova por desporto. */
export function accepts(target: Target, tip: LiveTip): boolean {
  if (target.semDesportos?.includes(tip.sport ?? "football")) return false;
  // Sem odd escolhida recebe tudo o que a página mostra.
  if (target.odd && !showsOdd(target.odd, tip)) return false;
  // Quem escolheu equipas recebe-as em qualquer campeonato, e mais nada.
  if (target.equipas?.length) { const sides = tip.match.split(" – ").map((n) => ` ${nameSlug(n).replace(/-/g, " ")} `); return target.equipas.some((name) => { const own = nameSlug(name).replace(/-/g, " "); return own.length >= 3 && sides.some((side) => side.includes(` ${own} `)); }); }
  if (tip.sport || !target.ligas || target.ligas === "todas") return true;
  return (target.ligas === "portugal" ? PORTUGAL : BIG).test(leagueOf(tip));
}
