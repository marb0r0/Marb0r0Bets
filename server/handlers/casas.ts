import type { OtherSport } from "../../src/lib/multi-sport-types.ts";
import { bestOfMine, fairChance, LICENSED, myBook, PRICE_SPORTS, priceKey, pricesFor, type BookPrice, type PriceSport, type PriceTable } from "../../src/lib/casas.ts";
import { allFootball, type SavedPick } from "../../src/lib/day-picks.ts";
import { loadPublicPicks, loadSportPicks } from "../dados.ts";
import { apiFootballKey } from "../env.ts";
import { askApi, gamePrices, type ApiError, type Reach } from "../api-sports.ts";
import { nameLikeness } from "../ao-vivo.ts";
import { requireSession, sessionRole } from "../auth.ts";
import { absencesOf } from "../baixas.ts";
import { applySecurityHeaders, checkRateLimit, getClientAddress, readQueryString, sendMethodNotAllowed, type ApiRequest, type ApiResponse } from "../http-utils.ts";
import { DAY, sharedStore, type Store } from "../memoria.ts";

type Fixture = { id?: number; date?: string | { timestamp?: number }; game?: { id?: number; date?: { timestamp?: number } }; fixture?: { id?: number; date?: string }; teams?: { home?: { name?: string; logo?: string }; away?: { name?: string; logo?: string } } };
type Slim = [id: number, at: number, home: string, away: string, homeLogo?: string, awayLogo?: string];
/** Quanto do dia pode ir para comparar casas: o resto fica para o bot, para as lesões e para os jogos do dia. */
const CAP: Record<PriceSport, number> = { football: 60, handball: 75, volleyball: 75, basketball: 90, hockey: 90, "american-football": 90, baseball: 90, rugby: 90 };
/** Cada desporto guarda o número e a hora do jogo num sítio diferente. */
const slimOf = (r: Fixture): Slim | null => {
  const id = r.fixture?.id ?? r.game?.id ?? r.id, raw = r.fixture?.date ?? r.game?.date ?? r.date, at = typeof raw === "string" ? Date.parse(raw) : Number(raw?.timestamp) * 1000, home = r.teams?.home?.name, away = r.teams?.away?.name;
  return id && home && away && Number.isFinite(at) ? [id, at, home, away, r.teams?.home?.logo ?? "", r.teams?.away?.logo ?? ""] : null;
};

/** Que jogo da lista é este, pelo nome das equipas e pela hora. */
function sameGame(list: readonly Slim[], home: string, away: string, at: number): Slim | null {
  let best: Slim | null = null, top = 0;
  for (const row of list) {
    if (!(Math.abs(row[1] - at) <= 90 * 60_000)) continue;
    const x = nameLikeness(home, row[2]), y = nameLikeness(away, row[3]), sure = Math.min(x, y) >= 0.5 || (Math.max(x, y) >= 0.9 && Math.min(x, y) >= 0.3);
    if (sure && x + y > top) { top = x + y; best = row; }
  }
  return best;
}
const CREST = /^https:\/\/media[\w-]*\.api-sports\.io\//;
/** Emblemas dos jogos do dia, da lista que já se lê para comparar as odds: não gasta pedidos. */
export async function dayCrests(day: string, store: Store = sharedStore("jogos-api-v2")): Promise<(home: string, away: string, at: number) => [string | null, string | null]> {
  const list = (await store.get<Slim[]>(day).catch(() => null)) ?? [];
  return (home, away, at) => { const row = sameGame(list, home, away, at), ok = (url?: string) => (url && CREST.test(url) ? url : null); return row ? [ok(row[4]), ok(row[5])] : [null, null]; };
}

/** O número do jogo na fonte das odds, pelo nome das equipas e pela hora. */
export const findFixture = async (home: string, away: string, at: number, reach: Reach, sport: PriceSport = "football"): Promise<number | null> => { const found = await lookFixture(home, away, at, reach, sport); return typeof found === "number" ? found : null; };
/** O mesmo, mas distingue "a fonte não tem este jogo" de "a fonte não respondeu". */
async function lookFixture(home: string, away: string, at: number, reach: Reach, sport: PriceSport): Promise<number | null | { error: ApiError }> {
  const store = reach.store ?? sharedStore("jogos-api-v2"), day = new Date(at).toISOString().slice(0, 10), kept = sport === "football" ? day : `${sport}|${day}`;
  let list = await store.get<Slim[]>(kept).catch(() => null);
  if (!list) {
    const reply = await askApi<Fixture>(sport, `${sport === "football" ? "fixtures" : "games"}?date=${day}`, CAP[sport], reach);
    if ("error" in reply) return reply;
    list = reply.rows.map(slimOf).filter((r): r is Slim => r !== null);
    await store.set(kept, list, DAY / 2).catch(() => undefined);
  }
  return sameGame(list, home, away, at)?.[0] ?? null;
}

/** Casa e odd do melhor preço para cada escolha publicada: `jogo|aposta`, e nas outras modalidades também o texto dela. */
export type BestPrices = Record<string, { casa: string; odd: number; licenca: boolean }>;
/** Parte dos pedidos gratuitos do dia, repartida pelas horas; as odds ao vivo têm sempre um pouco mais. */
const autoCap = (now: number) => Math.round(20 + 50 * (((now / 1000) % DAY) / DAY)), REST = 45 * 60_000, AUTO_AT_ONCE = 5, AUTO_AGE = 6 * 3_600_000, SOON = 20 * 3_600_000;
type AnyPick = SavedPick & { sport?: OtherSport };
const sportOf = (p: AnyPick): PriceSport | null => (!p.sport ? "football" : (PRICE_SPORTS as readonly string[]).includes(p.sport) ? (p.sport as PriceSport) : null);
const keyOf = (p: AnyPick) => (p.sport ? `${p.matchId}|${p.market}|${p.title}` : `${p.matchId}|${p.market}`);
async function publishedPicks(): Promise<AnyPick[]> {
  const [football, sports] = await Promise.all([loadPublicPicks().catch(() => null), loadSportPicks().catch(() => null)]);
  // As candidatas a aposta do dia vão à frente: sem o preço delas não há escolha.
  return [...allFootball({ futebol: football?.candidatas ?? [], destaques: allFootball({ futebol: football?.escolhas ?? [], destaques: football?.destaques ?? [] }) }), ...(sports?.escolhas ?? [])];
}
/** Última leitura antes do apito: serve de odd de fecho, também nos campeonatos em que mais ninguém a publica. */
const CLOSING = 45 * 60_000, KEEP_CLOSE = 36 * 3_600_000;
/** Por escolha, a hipótese que as casas davam perto do início, sem a margem. */
export type Closings = Record<string, { p: number; em: number }>;
type Saved = { /** Os preços só das casas do dono, para cada escolha. */ minhas?: Record<string, BookPrice[]>; /** Casas que a fonte trouxe, para conferir. */ vistas?: string[]; em: number; precos: BestPrices; lidos: Record<string, number>; fechos?: Closings; /** Desportos em que a fonte falhou, e quando. */ falhas?: Record<string, number> };
const priceStore = (reach: Reach) => reach.store ?? sharedStore("melhores-v3");
export const closings = async (reach: Reach): Promise<Closings> => (await priceStore(reach).get<Saved>("hoje").catch(() => null))?.fechos ?? {};
/** As escolhas de hoje já aparecem com o melhor preço. Cada jogo pede-se poucas vezes por dia, para caber no plano gratuito. */
export async function bestPrices(reach: Reach, picks?: AnyPick[], atOnce = AUTO_AT_ONCE): Promise<BestPrices> {
  const now = reach.now ?? Date.now(), store = priceStore(reach);
  const saved = (await store.get<Saved>("hoje").catch(() => null)) ?? { em: 0, precos: {}, lidos: {} };
  if (now - saved.em < 60_000) return saved.precos;
  const list = (picks ?? await publishedPicks()).filter((p) => p.won === undefined && sportOf(p) !== null && Date.parse(p.kickoff) > now && Date.parse(p.kickoff) - now < SOON);
  const games = new Map<string, AnyPick[]>();
  for (const p of list) games.set(p.matchId, [...(games.get(p.matchId) ?? []), p]);
  const open = new Set(list.map(keyOf)), next: Saved & { fechos: Closings } = {
    em: now, precos: Object.fromEntries(Object.entries(saved.precos).filter(([key]) => open.has(key))), lidos: Object.fromEntries(Object.entries(saved.lidos).filter(([id]) => games.has(id))),
    minhas: Object.fromEntries(Object.entries(saved.minhas ?? {}).filter(([key]) => open.has(key))), vistas: saved.vistas ?? [],
    falhas: Object.fromEntries(Object.entries(saved.falhas ?? {}).filter(([, at]) => now - at < REST)),
    fechos: Object.fromEntries(Object.entries(saved.fechos ?? {}).filter(([, f]) => now - f.em < KEEP_CLOSE)),
  };
  await store.set("hoje", next, 2 * DAY).catch(() => undefined);
  const first = new Set(list.filter((p) => "livro" in p).map((p) => p.matchId)), startOf = (own: AnyPick[]) => Date.parse(own[0].kickoff);
  const closes = ([id, own]: [string, AnyPick[]]) => startOf(own) - now <= CLOSING && (next.lidos[id] ?? 0) < startOf(own) - CLOSING, order = (g: [string, AnyPick[]]) => Number(closes(g)) * 2 + Number(first.has(g[0]));
  const due = [...games].filter((g) => closes(g) || now - (next.lidos[g[0]] ?? 0) > AUTO_AGE).sort((a, b) => order(b) - order(a) || a[1][0].kickoff.localeCompare(b[1][0].kickoff)).slice(0, atOnce);
  // Um de cada vez, para a conta dos pedidos do dia ficar certa.
  const spent = new Set<PriceSport>(Object.keys(next.falhas ?? {}) as PriceSport[]);
  for (const [id, own] of due) {
    const sport = sportOf(own[0])!;
    if (spent.has(sport)) continue;
    const [home, away] = own[0].match.split(" – "), fixture = /^as-(?:handball|volleyball)-(\d+)$/.exec(id)?.[1] ?? (await lookFixture(home, away ?? "", Date.parse(own[0].kickoff), { ...reach, store: undefined }, sport));
    // Sem resposta da fonte o jogo não fica dado como lido: tenta-se outra vez mais tarde.
    if (fixture && typeof fixture === "object") { spent.add(sport); next.falhas = { ...next.falhas, [sport]: now }; continue; }
    const table = fixture ? await gamePrices(sport, String(fixture), sport === "football" ? autoCap(now) : CAP[sport] - 10, { ...reach, store: undefined }, closes([id, own]) ? CLOSING / 3 : undefined) : null;
    // A quota de um desporto não trava os outros.
    if (table && "error" in table) { spent.add(sport); next.falhas = { ...next.falhas, [sport]: now }; continue; }
    next.lidos[id] = now;
    if (table) next.vistas = [...new Set([...(next.vistas ?? []), ...table.casas])].slice(-60);
    // Uma tabela guardada de manhã não é a odd de fecho, mesmo que seja a única que há.
    const last = startOf(own) - now <= CLOSING && Boolean(table) && now - Date.parse(table!.em) <= CLOSING / 3;
    for (const p of own) {
      const key = priceKey({ market: p.market, title: p.title }, home, away ?? ""), offers = table && key ? pricesFor(table, key) : [], best = offers.find((o) => o.licenca) ?? offers.find((o) => !myBook(o.casa));
      // Um preço muito acima da nossa conta é quase sempre outra linha ou um erro da casa.
      if (best && best.odd * p.probability <= 1.4) next.precos[keyOf(p)] = best; else if (table) delete next.precos[keyOf(p)];
      const mine = offers.filter((o) => myBook(o.casa) && o.odd * p.probability <= 1.4);
      if (mine.length) (next.minhas ??= {})[keyOf(p)] = mine; else if (table) delete next.minhas?.[keyOf(p)];
      const fair = last && table && key ? fairChance(table, key, sport === "football" || sport === "handball") : null;
      if (fair !== null && Math.abs(fair - p.probability) < 0.3) next.fechos[keyOf(p)] = { p: Number(fair.toFixed(4)), em: now };
    }
  }
  if (due.length) await store.set("hoje", next, 2 * DAY).catch(() => undefined);
  return next.precos;
}

/** Só as casas do dono; as que não têm licença em Portugal não saem do servidor para mais ninguém. */
export function ownBooks(table: PriceTable, todas: boolean): PriceTable {
  const ok = table.casas.map((casa) => Boolean(myBook(casa)) && (todas || LICENSED.has(casa))), at = new Map<number, number>();
  const casas = table.casas.filter((_, i) => ok[i] && (at.set(i, at.size), true));
  return { em: table.em, casas, precos: Object.fromEntries(Object.entries(table.precos).flatMap(([key, list]) => { const own = list.flatMap(([i, odd]): Array<[number, number]> => (at.has(i) ? [[at.get(i)!, odd]] : [])); return own.length ? [[key, own]] : []; })) };
}
/** Quais das casas do dono a fonte trouxe nas últimas leituras. */
export const booksSeen = async (): Promise<string[]> => [...new Set(((await priceStore({ key: "" }).get<Saved>("hoje").catch(() => null))?.vistas ?? []).flatMap((casa) => myBook(casa) ?? []))].sort();
/** O mais alto das casas do dono em cada escolha. Só a conta dele vê as que não têm licença em Portugal. */
export async function myPrices(reach: Reach, todas: boolean): Promise<BestPrices> {
  await bestPrices(reach);
  const saved = await priceStore(reach).get<Saved>("hoje").catch(() => null);
  return Object.fromEntries(Object.entries(saved?.minhas ?? {}).flatMap(([key, offers]) => { const best = bestOfMine(offers, todas); return best ? [[key, best]] : []; }));
}
/** Compara o preço das casas num jogo. Só se pede quando alguém carrega no botão. */
export default async function casasHandler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");
  const reach = { key: apiFootballKey() }, faltas = readQueryString(req, "baixas");
  if (faltas) {
    // A recolha do dia lê aqui as ausências; são públicas e ficam guardadas três horas.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(faltas) || Math.abs(Date.parse(faltas) - Date.now()) > 2.5 * DAY * 1000) return res.status(400).json({ error: "invalid_parameters" });
    const day = await absencesOf(faltas, reach);
    if ("error" in day) return res.status(503).json({ motivo: day.error, faltas: [] });
    res.setHeader("Cache-Control", "public, s-maxage=1800, stale-while-revalidate=3600");
    return res.status(200).json(day);
  }
  if (readQueryString(req, "candidatas") === "1") {
    // Só o preço de escolhas que já são públicas: a recolha escolhe com eles a aposta do dia e guarda a odd real e a de fecho.
    const melhores = await bestPrices(reach);
    res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
    return res.status(200).json({ melhores, fechos: Object.fromEntries(Object.entries(await closings(reach)).map(([key, f]) => [key, f.p])) });
  }
  if (!requireSession(req, res, "user")) return;
  if (!checkRateLimit(`casas:${getClientAddress(req)}`, 30, 10 * 60_000).allowed) return res.status(429).json({ error: "too_many_requests" });
  if (readQueryString(req, "melhores") === "1") return res.status(200).json({ melhores: await myPrices(reach, sessionRole(req) === "admin") });
  const sport = (readQueryString(req, "desporto") || "football") as PriceSport, jogo = readQueryString(req, "jogo");
  if (!Object.hasOwn(CAP, sport)) return res.status(400).json({ error: "invalid_parameters" });
  let id = /^as-(?:handball|volleyball)-(\d+)$/.exec(jogo)?.[1] ?? "";
  if (!id) {
    const casa = readQueryString(req, "casa"), fora = readQueryString(req, "fora"), at = Date.parse(readQueryString(req, "inicio"));
    if (!casa || !fora || casa.length > 80 || fora.length > 80 || !(Math.abs(at - Date.now()) < 8 * DAY * 1000)) return res.status(400).json({ error: "invalid_parameters" });
    const found = await lookFixture(casa, fora, at, reach, sport);
    if (found && typeof found === "object") return res.status(200).json({ motivo: found.error });
    id = String(found ?? "");
    if (!id) return res.status(200).json({ motivo: "sem_jogo" });
  }
  if (!id) return res.status(400).json({ error: "invalid_parameters" });
  const table = await gamePrices(sport, id, CAP[sport], reach);
  return res.status(200).json("error" in table ? { motivo: table.error } : { precos: ownBooks(table, sessionRole(req) === "admin") });
}
