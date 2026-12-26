/**
 * Andebol e voleibol da API-Sports, com a chave que a app já tem para o futebol.
 * O plano gratuito dá 100 pedidos por dia a cada desporto: a resposta fica guardada e há um travão antes desse limite.
 */
import type { MultiSportEvent } from "../src/lib/multi-sport-types.ts";
import { averageOdds, fairOf, mainLine, readPrices, type PriceSport, type PriceTable, type RawBook } from "../src/lib/casas.ts";
import { DAY, sharedStore, type Store } from "./memoria.ts";

export type ApiSport = "handball" | "volleyball";
type Pair<T> = { home?: T; away?: T };
type Row = {
  id?: number; date?: string; status?: { short?: string; long?: string };
  country?: { name?: string }; league?: { id?: number; name?: string };
  teams?: Pair<{ id?: number; name?: string; logo?: string }>; scores?: Pair<number | null>; periods?: Record<string, Pair<number | null> | null>;
};
/** Os campeonatos que interessam cá; o resto do mundo enchia a página. */
const COUNTRY: Record<string, string> = { Portugal: "Portugal", Spain: "Espanha", France: "França", Germany: "Alemanha", Italy: "Itália", Poland: "Polónia", Turkey: "Turquia", Brazil: "Brasil", Denmark: "Dinamarca", Sweden: "Suécia", Norway: "Noruega", Hungary: "Hungria", Europe: "Europa", World: "Mundo" };
const OFF: Record<string, string> = { POST: "Adiado", CANC: "Cancelado", INTR: "Interrompido", ABD: "Interrompido" };
const LIVE: Record<string, string> = { "1H": "1.ª parte", HT: "Intervalo", "2H": "2.ª parte", ET: "Prolongamento", BT: "Intervalo", PT: "Penáltis", S1: "1.º set", S2: "2.º set", S3: "3.º set", S4: "4.º set", S5: "5.º set" };
const DONE = new Set(["FT", "AET", "AP", "AWD", "WO"]);
const logo = (url: string | undefined) => (/^https:\/\/media[\w-]*\.api-sports\.io\//.test(url ?? "") ? url! : null);
const team = (name: string) => name.replace(/&(?:apos|#0?39);/g, "'").replace(/&amp;/g, "&").replace(/ W$/, " (F)");
const league = (name: string) => name.replace(/\bWomen\b/, "feminino").replace(/\bMen\b/, "masculino");
const text = (v: number | null | undefined) => (typeof v === "number" ? String(v) : null);

export function readApiSports(rows: Row[], sport: ApiSport): MultiSportEvent[] {
  return rows.flatMap((row): MultiSportEvent[] => {
    const home = row.teams?.home, away = row.teams?.away, code = row.status?.short ?? "NS", country = COUNTRY[row.country?.name ?? ""], at = Date.parse(row.date ?? "");
    if (!row.id || !home?.name || !away?.name || !country || !Number.isFinite(at)) return [];
    const phase = OFF[code] || DONE.has(code) ? "post" : LIVE[code] ? "in" : "pre", known = phase !== "pre" && !OFF[code];
    const sets = known ? Object.values(row.periods ?? {}).filter((p): p is Pair<number> => typeof p?.home === "number" && typeof p?.away === "number") : [];
    return [{
      id: `as-${sport}-${row.id}`, sport, leagueKey: sport === "handball" ? "andebol" : /\bWomen\b/.test(row.league?.name ?? "") || / W$/.test(home.name) ? "voleibol-f" : "voleibol", competition: `${league(row.league?.name ?? "Campeonato")}, ${country}`, home: team(home.name), away: team(away.name), start: new Date(at).toISOString(), phase,
      detail: OFF[code] ?? LIVE[code] ?? (phase === "post" ? "FT" : ""), homeScore: known ? text(row.scores?.home) : null, awayScore: known ? text(row.scores?.away) : null,
      homeLogo: logo(home.logo), awayLogo: logo(away.logo), linescores: sets.length ? { home: sets.map((p) => String(p.home)), away: sets.map((p) => String(p.away)) } : null,
    }];
  });
}

type Saved = { em: number; events: MultiSportEvent[] };
export const MAX_DAY = 85;
const lisbon = (now: number) => new Date(now).toLocaleDateString("en-CA", { timeZone: "Europe/Lisbon" });
const BASE: Record<PriceSport, string> = { football: "https://v3.football.api-sports.io", handball: "https://v1.handball.api-sports.io", volleyball: "https://v1.volleyball.api-sports.io" };
export type ApiError = "sem_chave" | "fora_do_plano" | "limite" | "indisponivel";
export type Reach = { key: string; fetcher?: typeof fetch; now?: number; store?: Store };
const storeOf = (o: Reach) => o.store ?? sharedStore("api-sports-v4");
/** Um pedido, contado no dia. `cap` é até onde este tipo de pedido pode gastar a quota, para os mais importantes terem sempre lugar. */
export async function askApi<T>(sport: PriceSport, path: string, cap: number, options: Reach): Promise<{ rows: T[] } | { error: ApiError }> {
  if (!options.key) return { error: "sem_chave" };
  const store = storeOf(options), count = `n|${sport}|${new Date(options.now ?? Date.now()).toISOString().slice(0, 10)}`, used = (await store.get<number>(count).catch(() => null)) ?? 0;
  if (used >= cap) return { error: "limite" };
  await store.set(count, used + 1, 2 * DAY).catch(() => undefined);
  try {
    const response = await (options.fetcher ?? fetch)(`${BASE[sport]}/${path}`, { headers: { "x-apisports-key": options.key }, signal: AbortSignal.timeout(9_000) });
    const body = (await response.json()) as { errors?: unknown; response?: T[] }, errors = body.errors && typeof body.errors === "object" ? Object.values(body.errors) : [];
    if (!response.ok || errors.length || !Array.isArray(body.response)) return { error: /plan/i.test(errors.join(" ")) ? "fora_do_plano" : /limit/i.test(errors.join(" ")) ? "limite" : "indisponivel" };
    return { rows: body.response };
  } catch { return { error: "indisponivel" }; }
}

/** De quanto em quanto tempo vale a pena perguntar outra vez por este dia, em minutos. */
export function refreshEvery(saved: Saved, day: string, now: number): number {
  if (day !== lisbon(now)) return day < lisbon(now) && saved.events.every((e) => e.phase === "post") ? 24 * 60 : 6 * 60;
  const near = saved.events.some((e) => e.phase === "in" || (e.phase === "pre" && Date.parse(e.start) - now < 15 * 60_000 && now - Date.parse(e.start) < 6 * 3_600_000));
  return near ? 12 : 60;
}

const PRICE_CAP = 45, PRICES_AT_ONCE = 6, PRICE_AGE = 8 * 3_600_000, OWN = /, Portugal$/;
/** Os preços das casas de um jogo, guardados umas horas. */
export async function gamePrices(sport: PriceSport, id: string, cap: number, options: Reach): Promise<PriceTable | { error: ApiError }> {
  const store = storeOf(options), at = `casas|${sport}|${id}`, now = options.now ?? Date.now(), kept = await store.get<PriceTable>(at).catch(() => null);
  if (kept && now - Date.parse(kept.em) < PRICE_AGE / 2) return kept;
  const reply = await askApi<{ bookmakers?: RawBook[] }>(sport, `odds?${sport === "football" ? "fixture" : "game"}=${id}`, cap, options);
  if ("error" in reply) return kept ?? reply;
  const table = readPrices(sport, reply.rows[0]?.bookmakers ?? [], new Date(now).toISOString());
  await store.set(at, table, DAY).catch(() => undefined);
  return table;
}
/** Passa os preços a odds do quadro. No andebol o empate conta e fica à parte. */
export function boardOdds(sport: ApiSport, table: PriceTable): MultiSportEvent["odds"] {
  const three = sport === "handball" ? fairOf(table, ["1", "X", "2"]) : null, two = three ? null : fairOf(table, ["1", "2"]);
  if (!three && !two) return null;
  const home = averageOdds(table, "1"), away = averageOdds(table, "2");
  return { provider: `Média de ${table.casas.length} ${table.casas.length === 1 ? "casa" : "casas"}`, details: null, overUnder: mainLine(table), homeOdds: home, awayOdds: away, fairHome: (three ?? two)![0], fairAway: three ? three[2] : two![1], overround: null, ...(three ? { fairDraw: three[1] } : {}) };
}
async function addPrices(sport: ApiSport, events: MultiSportEvent[], options: Reach): Promise<MultiSportEvent[]> {
  const now = options.now ?? Date.now(), missing = events.filter((e) => e.phase === "pre" && !e.odds && Date.parse(e.start) > now && Date.parse(e.start) - now < 30 * 3_600_000)
    .sort((a, b) => Number(OWN.test(b.competition)) - Number(OWN.test(a.competition)) || a.start.localeCompare(b.start)).slice(0, PRICES_AT_ONCE);
  const found = new Map<string, NonNullable<MultiSportEvent["odds"]>>();
  // Um de cada vez, para a conta dos pedidos do dia ficar certa.
  for (const e of missing) {
    const table = await gamePrices(sport, e.id.split("-").pop()!, PRICE_CAP, options);
    if ("error" in table) break;
    const odds = boardOdds(sport, table);
    if (odds) found.set(e.id, odds);
  }
  return found.size ? events.map((e) => (found.has(e.id) ? { ...e, odds: found.get(e.id)! } : e)) : events;
}

export type ApiSportsDay = { events: MultiSportEvent[]; em: number } | { error: ApiError };
const KEEP_DAYS = 45;
export async function apiSportsDay(sport: ApiSport, day: string, key: string, options: Omit<Reach, "key"> = {}): Promise<ApiSportsDay> {
  if (!key) return { error: "sem_chave" };
  const reach = { ...options, key }, now = options.now ?? Date.now(), store = storeOf(reach), at = `${sport}|${day}`;
  // O plano gratuito só dá ontem, hoje e amanhã: fora disso vale o que ficou guardado.
  const outside = Math.abs(Date.parse(day) - Date.parse(lisbon(now))) > 86_400_000, saved = await store.get<Saved>(at).catch(() => null);
  if (outside) return saved ?? { error: "fora_do_plano" };
  if (saved && now - saved.em < refreshEvery(saved, day, now) * 60_000) return saved;
  const reply = await askApi<Row>(sport, `games?date=${day}&timezone=Europe/Lisbon`, MAX_DAY, reach);
  if ("error" in reply) return saved ?? reply;
  const known = new Map(saved?.events.map((e) => [e.id, e.odds]) ?? []);
  const events = await addPrices(sport, readApiSports(reply.rows, sport).map((e) => (known.get(e.id) ? { ...e, odds: known.get(e.id) } : e)), reach);
  const fresh: Saved = { em: now, events };
  await store.set(at, fresh, KEEP_DAYS * DAY).catch(() => undefined);
  return fresh;
}
/** Os jogos de uma equipa nos dias guardados e nos que aí vêm. */
export async function apiSportsTeam(sport: ApiSport, team: string, options: Reach): Promise<MultiSportEvent[]> {
  const now = options.now ?? Date.now(), store = storeOf(options), today = Date.parse(lisbon(now)), dayOf = (n: number) => new Date(today + n * 86_400_000).toISOString().slice(0, 10);
  const near = await Promise.all([-1, 0, 1].map((n) => apiSportsDay(sport, dayOf(n), options.key, options)));
  const old = await Promise.all(Array.from({ length: 34 }, (_, i) => store.get<Saved>(`${sport}|${dayOf(-2 - i)}`).catch(() => null)));
  const own = new RegExp(`/teams/${team}\\.png$`);
  return [...near.flatMap((d) => ("events" in d ? d.events : [])), ...old.flatMap((d) => d?.events ?? [])].filter((e) => own.test(e.homeLogo ?? "") || own.test(e.awayLogo ?? "")).sort((a, b) => a.start.localeCompare(b.start));
}
