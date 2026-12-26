/** Jogos da barra de destaques: futebol do quadro de hoje e as grandes ligas de outras modalidades. */
import { fetchCachedEspnJson } from "./espn-cache.ts";
import { addDays } from "./calendar-month.ts";
import { footballDateKey, type MatchView } from "./football.ts";
import { PRIORITY_LEAGUE_IDS } from "./priority-leagues.ts";

export type TickerSport = "football" | "basketball" | "hockey" | "american-football";
export type TickerSide = { name: string; logo: string | null; score: string | null; /** Nome por inteiro, o que se guarda ao seguir a equipa. */ full?: string };
export type TickerItem = {
  id: string; sport: TickerSport; league: string; start: string;
  phase: "pre" | "in" | "post";
  /** Hora, período ou "Fim". */
  label: string;
  home: TickerSide; away: TickerSide;
  /** Dia do quadro da ESPN em relação a hoje: jogos da madrugada pertencem à véspera. */
  day: number;
  featured: boolean;
};

const LEAGUES: Array<{ sport: TickerSport; espn: string; slug: string; name: string; period: string }> = [
  { sport: "basketball", espn: "basketball", slug: "nba", name: "NBA", period: "Q" },
  { sport: "hockey", espn: "hockey", slug: "nhl", name: "NHL", period: "P" },
  { sport: "american-football", espn: "football", slug: "nfl", name: "NFL", period: "Q" },
];

export const lisbonTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" });
const lisbonDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/Lisbon" }).replace(/-/g, "");

const liveFootball = (detail: string) => (/^(HT|half)/i.test(detail) ? "Intervalo" : /^\d/.test(detail) ? detail : "Em direto");

export function footballTicker(matches: MatchView[]): TickerItem[] {
  return matches.filter((m) => Number.isFinite(Date.parse(m.kickoff))).map((m) => ({
    id: m.id, sport: "football", league: m.league, start: m.kickoff, phase: m.phase, day: 0,
    label: m.phase === "in" ? liveFootball(m.detail) : m.phase === "post" ? (m.homeScore === null ? m.detail || "Adiado" : "Fim") : lisbonTime(m.kickoff),
    home: { name: m.home, logo: m.homeTeam?.logo ?? null, score: m.phase === "pre" || m.homeScore === null ? null : String(m.homeScore) },
    away: { name: m.away, logo: m.awayTeam?.logo ?? null, score: m.phase === "pre" || m.awayScore === null ? null : String(m.awayScore) },
    featured: PRIORITY_LEAGUE_IDS.includes(m.leagueId),
  }));
}

type RawSide = { homeAway?: string; score?: string; team?: { displayName?: string; shortDisplayName?: string; logo?: string } };
type RawStatus = { period?: number; type?: { state?: string; name?: string; completed?: boolean } };
type RawEvent = { id?: string; date?: string; status?: RawStatus; competitions?: Array<{ competitors?: RawSide[]; status?: RawStatus }> };

export function otherSportsTicker(payload: unknown, league: (typeof LEAGUES)[number], today: string, day: number): TickerItem[] {
  return ((payload as { events?: RawEvent[] } | null)?.events ?? []).flatMap((event): TickerItem[] => {
    const comp = event.competitions?.[0], status = event.status ?? comp?.status, state = status?.type?.state;
    const home = comp?.competitors?.find((c) => c.homeAway === "home"), away = comp?.competitors?.find((c) => c.homeAway === "away");
    // Só jogos que começam hoje em Portugal, porque o quadro americano junta dois dias, e os de ontem à noite que ainda decorrem.
    if (!event.id || !event.date || !home?.team || !away?.team || (lisbonDay(event.date) !== today && state !== "in")) return [];
    if (state === "post" && /postpon|cancel|suspend/i.test(status?.type?.name ?? "")) return [];
    const phase = state === "in" ? "in" : state === "post" ? "post" : "pre", period = status?.period ?? 0;
    const regular = league.period === "P" ? 3 : 4;
    const side = (s: RawSide): TickerSide => ({
      ...(s.team?.displayName ? { full: s.team.displayName } : {}),
      name: s.team?.shortDisplayName ?? s.team?.displayName ?? "",
      logo: /^https:\/\/[a-z0-9.-]*espncdn\.com\//i.test(s.team?.logo ?? "") ? s.team!.logo! : null,
      score: phase === "pre" || !s.score ? null : s.score,
    });
    return [{
      id: event.id, sport: league.sport, league: league.name, start: event.date, phase, day, featured: league.slug === "nba",
      label: phase === "pre" ? lisbonTime(event.date) : phase === "post" ? "Fim" : period > regular ? "Prol." : `${league.period}${Math.max(1, period)}`,
      home: side(home), away: side(away),
    }];
  });
}

export async function loadOtherSportsTicker(): Promise<TickerItem[]> {
  const today = footballDateKey(0);
  const jobs = LEAGUES.flatMap((league) => [-1, 0].map(async (day) => {
    const date = addDays(today, day);
    try {
      const payload = await fetchCachedEspnJson<unknown>({
        cacheKey: `ms:scoreboard:${league.espn}:${league.slug}:${date}`, ttlMs: 25_000, staleTtlMs: 6 * 3_600_000,
        proxyPath: `/api/espn/multi-sport/scoreboard?espnSport=${league.espn}&slug=${league.slug}&date=${date}`,
        directUrl: `https://site.api.espn.com/apis/site/v2/sports/${league.espn}/${league.slug}/scoreboard?dates=${date}`,
        timeoutMs: 8000,
      });
      return otherSportsTicker(payload, league, today, day);
    } catch { return []; }
  }));
  return (await Promise.all(jobs)).flat();
}

/** Em direto primeiro, depois os próximos por hora e no fim os terminados, do mais recente para o mais antigo. */
export function orderTicker(items: TickerItem[]): TickerItem[] {
  const rank = { in: 0, pre: 1, post: 2 };
  const unique = [...new Map(items.map((item) => [`${item.sport}:${item.id}`, item])).values()];
  return unique.sort((a, b) =>
    rank[a.phase] - rank[b.phase]
    || (a.phase === "post" ? Date.parse(b.start) - Date.parse(a.start) : Date.parse(a.start) - Date.parse(b.start))
    || Number(b.featured) - Number(a.featured));
}
