import type { PriceSport } from "../../src/lib/casas.ts";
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
