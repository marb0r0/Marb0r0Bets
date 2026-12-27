import { priceKey, pricesFor, type PriceSport } from "../../src/lib/casas.ts";
import { allFootball, type SavedPick } from "../../src/lib/day-picks.ts";
import { loadPublicPicks } from "../dados.ts";
import { apiFootballKey } from "../env.ts";
import { askApi, gamePrices, type Reach } from "../api-sports.ts";
import { nameLikeness } from "../ao-vivo.ts";
import { requireSession } from "../auth.ts";
import { absencesOf } from "../baixas.ts";
import { applySecurityHeaders, checkRateLimit, getClientAddress, readQueryString, sendMethodNotAllowed, type ApiRequest, type ApiResponse } from "../http-utils.ts";
import { DAY, sharedStore } from "../memoria.ts";

type Fixture = { fixture?: { id?: number; date?: string }; teams?: { home?: { name?: string }; away?: { name?: string } } };
type Slim = [id: number, at: number, home: string, away: string];
/** Quanto do dia pode ir para comparar casas: o resto fica para o bot, para as lesões e para os jogos do dia. */
const CAP = { football: 60, handball: 75, volleyball: 75 } as const;

/** O número do jogo na fonte das odds, pelo nome das equipas e pela hora. */
export async function findFixture(home: string, away: string, at: number, reach: Reach): Promise<number | null> {
  const store = reach.store ?? sharedStore("jogos-api-v1"), day = new Date(at).toISOString().slice(0, 10);
  let list = await store.get<Slim[]>(day).catch(() => null);
  if (!list) {
    const reply = await askApi<Fixture>("football", `fixtures?date=${day}`, CAP.football, reach);
    if ("error" in reply) return null;
    list = reply.rows.flatMap((r): Slim[] => (r.fixture?.id && r.teams?.home?.name && r.teams.away?.name ? [[r.fixture.id, Date.parse(r.fixture.date ?? ""), r.teams.home.name, r.teams.away.name]] : []));
    await store.set(day, list, DAY / 2).catch(() => undefined);
  }
  let best: number | null = null, top = 0;
  for (const [id, start, h, a] of list) {
    if (!(Math.abs(start - at) <= 90 * 60_000)) continue;
    const x = nameLikeness(home, h), y = nameLikeness(away, a), sure = Math.min(x, y) >= 0.5 || (Math.max(x, y) >= 0.9 && Math.min(x, y) >= 0.3);
    if (sure && x + y > top) { top = x + y; best = id; }
  }
  return best;
}

/** Casa e odd do melhor preço para cada escolha publicada: `jogo|aposta`. */
export type BestPrices = Record<string, { casa: string; odd: number; licenca: boolean }>;
const AUTO_CAP = 45, AUTO_AT_ONCE = 5, AUTO_AGE = 6 * 3_600_000, SOON = 20 * 3_600_000;
/** As escolhas de hoje já aparecem com o melhor preço. Cada jogo pede-se poucas vezes por dia, para caber no plano gratuito. */
export async function bestPrices(reach: Reach, picks?: SavedPick[]): Promise<BestPrices> {
  const now = reach.now ?? Date.now(), store = reach.store ?? sharedStore("melhores-v1");
  const saved = (await store.get<{ em: number; precos: BestPrices; lidos: Record<string, number> }>("hoje").catch(() => null)) ?? { em: 0, precos: {}, lidos: {} };
  if (now - saved.em < 60_000) return saved.precos;
  const list = (picks ?? allFootball({ futebol: (await loadPublicPicks().catch(() => null))?.escolhas ?? [] })).filter((p) => p.won === undefined && Date.parse(p.kickoff) > now && Date.parse(p.kickoff) - now < SOON);
  const games = new Map<string, SavedPick[]>();
  for (const p of list) games.set(p.matchId, [...(games.get(p.matchId) ?? []), p]);
  const open = new Set(list.map((p) => `${p.matchId}|${p.market}`)), next = { em: now, precos: Object.fromEntries(Object.entries(saved.precos).filter(([key]) => open.has(key))), lidos: Object.fromEntries(Object.entries(saved.lidos).filter(([id]) => games.has(id))) };
  await store.set("hoje", next, DAY).catch(() => undefined);
  const due = [...games].filter(([id]) => now - (next.lidos[id] ?? 0) > AUTO_AGE).sort((a, b) => a[1][0].kickoff.localeCompare(b[1][0].kickoff)).slice(0, AUTO_AT_ONCE);
  // Um de cada vez, para a conta dos pedidos do dia ficar certa.
  for (const [id, own] of due) {
    const [home, away] = own[0].match.split(" – "), fixture = await findFixture(home, away ?? "", Date.parse(own[0].kickoff), { ...reach, store: undefined });
    const table = fixture ? await gamePrices("football", String(fixture), AUTO_CAP, { ...reach, store: undefined }) : null;
    if (table && "error" in table) break;
    next.lidos[id] = now;
    for (const p of own) {
      const key = priceKey({ market: p.market, title: p.title }, home, away ?? ""), best = table && key ? pricesFor(table, key)[0] : undefined;
      if (best) next.precos[`${id}|${p.market}`] = best;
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
  if (sport === "football") {
    const casa = readQueryString(req, "casa"), fora = readQueryString(req, "fora"), at = Date.parse(readQueryString(req, "inicio"));
    if (!casa || !fora || casa.length > 80 || fora.length > 80 || !(Math.abs(at - Date.now()) < 8 * DAY * 1000)) return res.status(400).json({ error: "invalid_parameters" });
    id = String((await findFixture(casa, fora, at, reach)) ?? "");
    if (!id) return res.status(200).json({ motivo: "sem_jogo" });
  }
  if (!id) return res.status(400).json({ error: "invalid_parameters" });
  const table = await gamePrices(sport, id, CAP[sport], reach);
  return res.status(200).json("error" in table ? { motivo: table.error } : { precos: table });
}
