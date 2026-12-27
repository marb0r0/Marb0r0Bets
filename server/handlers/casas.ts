import type { OtherSport } from "../../src/lib/multi-sport-types.ts";
import { PRICE_SPORTS, priceKey, pricesFor, type PriceSport } from "../../src/lib/casas.ts";
import { allFootball, type SavedPick } from "../../src/lib/day-picks.ts";
import { loadPublicPicks, loadSportPicks } from "../dados.ts";
import { apiFootballKey } from "../env.ts";
import { askApi, gamePrices, type Reach } from "../api-sports.ts";
import { nameLikeness } from "../ao-vivo.ts";
import { requireSession } from "../auth.ts";
import { absencesOf } from "../baixas.ts";
import { applySecurityHeaders, checkRateLimit, getClientAddress, readQueryString, sendMethodNotAllowed, type ApiRequest, type ApiResponse } from "../http-utils.ts";
import { DAY, sharedStore } from "../memoria.ts";

type Fixture = { id?: number; date?: string | { timestamp?: number }; game?: { id?: number; date?: { timestamp?: number } }; fixture?: { id?: number; date?: string }; teams?: { home?: { name?: string }; away?: { name?: string } } };
type Slim = [id: number, at: number, home: string, away: string];
/** Quanto do dia pode ir para comparar casas: o resto fica para o bot, para as lesões e para os jogos do dia. */
const CAP: Record<PriceSport, number> = { football: 60, handball: 75, volleyball: 75, basketball: 90, hockey: 90, "american-football": 90, baseball: 90, rugby: 90 };
/** Cada desporto guarda o número e a hora do jogo num sítio diferente. */
const slimOf = (r: Fixture): Slim | null => {
  const id = r.fixture?.id ?? r.game?.id ?? r.id, raw = r.fixture?.date ?? r.game?.date ?? r.date, at = typeof raw === "string" ? Date.parse(raw) : Number(raw?.timestamp) * 1000, home = r.teams?.home?.name, away = r.teams?.away?.name;
  return id && home && away && Number.isFinite(at) ? [id, at, home, away] : null;
};

/** O número do jogo na fonte das odds, pelo nome das equipas e pela hora. */
export async function findFixture(home: string, away: string, at: number, reach: Reach, sport: PriceSport = "football"): Promise<number | null> {
  const store = reach.store ?? sharedStore("jogos-api-v1"), day = new Date(at).toISOString().slice(0, 10), kept = sport === "football" ? day : `${sport}|${day}`;
  let list = await store.get<Slim[]>(kept).catch(() => null);
  if (!list) {
    const reply = await askApi<Fixture>(sport, `${sport === "football" ? "fixtures" : "games"}?date=${day}`, CAP[sport], reach);
    if ("error" in reply) return null;
    list = reply.rows.map(slimOf).filter((r): r is Slim => r !== null);
    await store.set(kept, list, DAY / 2).catch(() => undefined);
  }
  let best: number | null = null, top = 0;
  for (const [id, start, h, a] of list) {
    if (!(Math.abs(start - at) <= 90 * 60_000)) continue;
    const x = nameLikeness(home, h), y = nameLikeness(away, a), sure = Math.min(x, y) >= 0.5 || (Math.max(x, y) >= 0.9 && Math.min(x, y) >= 0.3);
    if (sure && x + y > top) { top = x + y; best = id; }
  }
  return best;
}

/** Casa e odd do melhor preço para cada escolha publicada: `jogo|aposta`, e nas outras modalidades também o texto dela. */
export type BestPrices = Record<string, { casa: string; odd: number; licenca: boolean }>;
const AUTO_CAP = 45, AUTO_AT_ONCE = 5, AUTO_AGE = 6 * 3_600_000, SOON = 20 * 3_600_000;
type AnyPick = SavedPick & { sport?: OtherSport };
const sportOf = (p: AnyPick): PriceSport | null => (!p.sport ? "football" : (PRICE_SPORTS as readonly string[]).includes(p.sport) ? (p.sport as PriceSport) : null);
const keyOf = (p: AnyPick) => (p.sport ? `${p.matchId}|${p.market}|${p.title}` : `${p.matchId}|${p.market}`);
async function publishedPicks(): Promise<AnyPick[]> {
  const [football, sports] = await Promise.all([loadPublicPicks().catch(() => null), loadSportPicks().catch(() => null)]);
  return [...allFootball({ futebol: football?.escolhas ?? [], destaques: football?.destaques ?? [] }), ...(sports?.escolhas ?? [])];
}
/** As escolhas de hoje já aparecem com o melhor preço. Cada jogo pede-se poucas vezes por dia, para caber no plano gratuito. */
export async function bestPrices(reach: Reach, picks?: AnyPick[]): Promise<BestPrices> {
  const now = reach.now ?? Date.now(), store = reach.store ?? sharedStore("melhores-v2");
  const saved = (await store.get<{ em: number; precos: BestPrices; lidos: Record<string, number> }>("hoje").catch(() => null)) ?? { em: 0, precos: {}, lidos: {} };
  if (now - saved.em < 60_000) return saved.precos;
  const list = (picks ?? await publishedPicks()).filter((p) => p.won === undefined && sportOf(p) !== null && Date.parse(p.kickoff) > now && Date.parse(p.kickoff) - now < SOON);
  const games = new Map<string, AnyPick[]>();
  for (const p of list) games.set(p.matchId, [...(games.get(p.matchId) ?? []), p]);
  const open = new Set(list.map(keyOf)), next = { em: now, precos: Object.fromEntries(Object.entries(saved.precos).filter(([key]) => open.has(key))), lidos: Object.fromEntries(Object.entries(saved.lidos).filter(([id]) => games.has(id))) };
  await store.set("hoje", next, DAY).catch(() => undefined);
  const due = [...games].filter(([id]) => now - (next.lidos[id] ?? 0) > AUTO_AGE).sort((a, b) => a[1][0].kickoff.localeCompare(b[1][0].kickoff)).slice(0, AUTO_AT_ONCE);
  // Um de cada vez, para a conta dos pedidos do dia ficar certa.
  const spent = new Set<PriceSport>();
  for (const [id, own] of due) {
    const sport = sportOf(own[0])!;
    if (spent.has(sport)) continue;
    const [home, away] = own[0].match.split(" – "), fixture = /^as-(?:handball|volleyball)-(\d+)$/.exec(id)?.[1] ?? (await findFixture(home, away ?? "", Date.parse(own[0].kickoff), { ...reach, store: undefined }, sport));
    const table = fixture ? await gamePrices(sport, String(fixture), sport === "football" ? AUTO_CAP : CAP[sport] - 10, { ...reach, store: undefined }) : null;
    // A quota de um desporto não trava os outros.
    if (table && "error" in table) { spent.add(sport); continue; }
    next.lidos[id] = now;
    for (const p of own) {
      const key = priceKey({ market: p.market, title: p.title }, home, away ?? ""), best = table && key ? pricesFor(table, key)[0] : undefined;
      // Um preço muito acima da nossa conta é quase sempre outra linha ou um erro da casa.
      if (best && best.odd * p.probability <= 1.4) next.precos[keyOf(p)] = best;
    }
  }
  if (due.length) await store.set("hoje", next, DAY).catch(() => undefined);
  return next.precos;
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
  if (!requireSession(req, res, "user")) return;
  if (!checkRateLimit(`casas:${getClientAddress(req)}`, 30, 10 * 60_000).allowed) return res.status(429).json({ error: "too_many_requests" });
  if (readQueryString(req, "melhores") === "1") return res.status(200).json({ melhores: await bestPrices(reach) });
  const sport = (readQueryString(req, "desporto") || "football") as PriceSport, jogo = readQueryString(req, "jogo");
  if (!Object.hasOwn(CAP, sport)) return res.status(400).json({ error: "invalid_parameters" });
  let id = /^as-(?:handball|volleyball)-(\d+)$/.exec(jogo)?.[1] ?? "";
  if (!id) {
    const casa = readQueryString(req, "casa"), fora = readQueryString(req, "fora"), at = Date.parse(readQueryString(req, "inicio"));
    if (!casa || !fora || casa.length > 80 || fora.length > 80 || !(Math.abs(at - Date.now()) < 8 * DAY * 1000)) return res.status(400).json({ error: "invalid_parameters" });
    id = String((await findFixture(casa, fora, at, reach, sport)) ?? "");
    if (!id) return res.status(200).json({ motivo: "sem_jogo" });
  }
  if (!id) return res.status(400).json({ error: "invalid_parameters" });
  const table = await gamePrices(sport, id, CAP[sport], reach);
  return res.status(200).json("error" in table ? { motivo: table.error } : { precos: table });
}
