/** O relógio da conversa das apostas ao vivo. Avança quando alguém tem a app aberta ou quando passa o relógio dos avisos. */
import { advance, EMPTY_FEED, isTip, makeTip, mergeTips, tipKey, type Feed } from "../src/lib/conversa.ts";
import { MARKET_TITLES } from "../src/lib/bet-tiers.ts";
import { dayOf } from "../src/lib/day-picks.ts";
import { footballDateKey, type Board, type MatchView } from "../src/lib/football.ts";
import { loadLiveTips, loadPublicPicks } from "./dados.ts";
import { DAY, sharedStore, type Store } from "./memoria.ts";

const EVERY = 45_000, KEEP = 10 * DAY, HOUR = 3_600_000;
export const conversaStore = (): Store => sharedStore("conversa-v1");
type Options = { now?: number; store?: Store; board?: (date: string) => Promise<Board | null> };
/** Só se carrega quando é preciso: o quadro puxa metade do servidor. */
const liveBoard = async (date: string) => (await import("./handlers/football-board.ts")).currentBoard(date);

/** Se a memória se perder, recomeça do que a recolha já guardou. */
async function readFeed(store: Store): Promise<Feed> {
  const kept = await store.get<Feed>("conversa");
  if (kept && Array.isArray(kept.apostas)) return kept;
  const saved = await loadLiveTips().catch(() => null);
  return { ...EMPTY_FEED, apostas: (saved?.apostas ?? []).filter(isTip) };
}

let running: Promise<Feed> | null = null;
export function conversaTurn(options: Options = {}): Promise<Feed> {
  running ??= turn(options).finally(() => { running = null; });
  return running;
}
async function turn(options: Options): Promise<Feed> {
  const now = options.now ?? Date.now(), store = options.store ?? conversaStore(), board = options.board ?? liveBoard;
  const feed = await readFeed(store), last = (await store.get<number>("volta").catch(() => null)) ?? 0;
  if (now - last < EVERY) return feed;
  // Marca já a volta: dois servidores ao mesmo tempo não enviam a dobrar.
  await store.set("volta", now, DAY);
  const today = footballDateKey(0), open = feed.apostas.filter((t) => t.won === undefined && !t.nula);
  const days = [...new Set([today, ...open.map((t) => dayOf(t.kickoff).replace(/-/g, "")).filter((d) => d < today)])].slice(0, 3);
  const boards = await Promise.all(days.map((d) => board(d).catch(() => null)));
  if (boards.every((b) => !b)) return feed;
  const byId = new Map<string, MatchView>();
  for (const b of boards) for (const m of b?.matches ?? []) if (!byId.has(m.id) || byId.get(m.id)!.phase === "pre") byId.set(m.id, m);
  const picks = await loadPublicPicks().catch(() => null), paused = process.env.RECOMMENDATIONS_PAUSED === "1";
  const next = advance(feed, { matches: [...byId.values()], picks: picks?.escolhas ?? [], now, paused });
  // Uma aposta do bot pode ter entrado enquanto se liam os jogos.
  const latest = await store.get<Feed>("conversa").catch(() => null), known = new Set(next.apostas.map(tipKey));
  const late = (latest?.apostas ?? []).filter((t) => !known.has(tipKey(t)) && now - Date.parse(t.em) < HOUR);
  const saved = late.length ? { ...next, apostas: mergeTips(next.apostas, late) } : next;
  await store.set("conversa", saved, KEEP);
  return saved;
}

/** As jogadas ao vivo que o bot envia entram na mesma conversa e contam nos mesmos resultados. */
export async function noteBotTip(match: MatchView, market: string, probability: number, reason: string, options: { now?: number; store?: Store } = {}): Promise<boolean> {
  const now = options.now ?? Date.now(), store = options.store ?? conversaStore();
  if (match.phase !== "in" || !Object.hasOwn(MARKET_TITLES, market) || !(probability > 0 && probability < 1)) return false;
  const feed = await readFeed(store), tip = makeTip(match, market, probability, reason, now, true);
  if (feed.apostas.some((t) => tipKey(t) === tipKey(tip))) return false;
  await store.set("conversa", { ...feed, apostas: [...feed.apostas, tip] }, KEEP);
  return true;
}
