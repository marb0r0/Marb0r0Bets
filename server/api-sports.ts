/**
 * Andebol e voleibol da API-Sports, com a chave que a app já tem para o futebol.
 * O plano gratuito dá 100 pedidos por dia a cada desporto: a resposta fica guardada e há um travão antes desse limite.
 */
import type { MultiSportEvent } from "../src/lib/multi-sport-types.ts";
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
      id: `as-${sport}-${row.id}`, sport, competition: `${league(row.league?.name ?? "Campeonato")}, ${country}`, home: team(home.name), away: team(away.name), start: new Date(at).toISOString(), phase,
      detail: OFF[code] ?? LIVE[code] ?? (phase === "post" ? "FT" : ""), homeScore: known ? text(row.scores?.home) : null, awayScore: known ? text(row.scores?.away) : null,
      homeLogo: logo(home.logo), awayLogo: logo(away.logo), linescores: sets.length ? { home: sets.map((p) => String(p.home)), away: sets.map((p) => String(p.away)) } : null,
    }];
  });
}

type Saved = { em: number; events: MultiSportEvent[] };
export const MAX_DAY = 85;
const lisbon = (now: number) => new Date(now).toLocaleDateString("en-CA", { timeZone: "Europe/Lisbon" });
/** De quanto em quanto tempo vale a pena perguntar outra vez por este dia, em minutos. */
export function refreshEvery(saved: Saved, day: string, now: number): number {
  if (day !== lisbon(now)) return day < lisbon(now) && saved.events.every((e) => e.phase === "post") ? 24 * 60 : 6 * 60;
  const near = saved.events.some((e) => e.phase === "in" || (e.phase === "pre" && Date.parse(e.start) - now < 15 * 60_000 && now - Date.parse(e.start) < 6 * 3_600_000));
  return near ? 15 : 60;
}
export type ApiSportsDay = { events: MultiSportEvent[]; em: number } | { error: "sem_chave" | "fora_do_plano" | "limite" | "indisponivel" };
export async function apiSportsDay(sport: ApiSport, day: string, key: string, options: { fetcher?: typeof fetch; now?: number; store?: Store } = {}): Promise<ApiSportsDay> {
  if (!key) return { error: "sem_chave" };
  const now = options.now ?? Date.now(), store = options.store ?? sharedStore("api-sports-v3"), at = `${sport}|${day}`, count = `n|${sport}|${new Date(now).toISOString().slice(0, 10)}`;
  // O plano gratuito só dá ontem, hoje e amanhã: fora disso nem se gasta um pedido.
  if (Math.abs(Date.parse(day) - Date.parse(lisbon(now))) > 86_400_000) return { error: "fora_do_plano" };
  const [saved, used] = await Promise.all([store.get<Saved>(at).catch(() => null), store.get<number>(count).catch(() => null)]);
  if (saved && now - saved.em < refreshEvery(saved, day, now) * 60_000) return saved;
  if ((used ?? 0) >= MAX_DAY) return saved ?? { error: "limite" };
  await store.set(count, (used ?? 0) + 1, 2 * DAY).catch(() => undefined);
  try {
    const response = await (options.fetcher ?? fetch)(`https://v1.${sport}.api-sports.io/games?date=${day}&timezone=Europe/Lisbon`, { headers: { "x-apisports-key": key }, signal: AbortSignal.timeout(9_000) });
    const body = (await response.json()) as { errors?: unknown; response?: Row[] }, errors = body.errors && typeof body.errors === "object" ? Object.values(body.errors) : [];
    if (!response.ok || errors.length || !Array.isArray(body.response)) return saved ?? { error: /plan/i.test(errors.join(" ")) ? "fora_do_plano" : /limit/i.test(errors.join(" ")) ? "limite" : "indisponivel" };
    const fresh: Saved = { em: now, events: readApiSports(body.response, sport) };
    await store.set(at, fresh, 3 * DAY).catch(() => undefined);
    return fresh;
  } catch { return saved ?? { error: "indisponivel" }; }
}
