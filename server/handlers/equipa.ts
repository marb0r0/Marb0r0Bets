import { espnLeagueSlugs, COMPETITIONS } from "../../src/lib/football.ts";
import { SPORT_LEAGUES } from "../../src/lib/ligas-modalidades.ts";
import type { TeamGame } from "../../src/lib/equipa.ts";
import type { MultiSportEvent } from "../../src/lib/multi-sport-types.ts";
import { worldEvent } from "../../src/lib/basquete-mundo.ts";
import { apiSportsTeam } from "../api-sports.ts";
import { teamGames } from "../ao-vivo.ts";
import { readWorldGame } from "../basquete-mundo.ts";
import { apiFootballKey } from "../env.ts";
import { applySecurityHeaders, readQueryString, sendMethodNotAllowed, type ApiRequest, type ApiResponse } from "../http-utils.ts";
import { DAY, sharedStore } from "../memoria.ts";

type Side = { id?: string; homeAway?: string; winner?: boolean; score?: string | number | { value?: number; displayValue?: string }; team?: { id?: string; displayName?: string; logo?: string; logos?: Array<{ href?: string }> } };
type Raw = { id?: string; uid?: string; date?: string; timeValid?: boolean; league?: { name?: string; slug?: string }; status?: { type?: { state?: string; name?: string } }; competitions?: Array<{ competitors?: Side[]; status?: { type?: { state?: string; name?: string } } }> };
const NAMES = new Map(COMPETITIONS.map((c) => [c.id, c.name]));
const points = (s: Side["score"]): number | null => { const n = Number(typeof s === "object" && s ? s.value ?? s.displayValue : s ?? NaN); return Number.isFinite(n) ? n : null; };
const crest = (s: Side): string | null => { const url = s.team?.logo ?? s.team?.logos?.[0]?.href ?? ""; return /^https:\/\/[a-z0-9.-]*espncdn\.com\//i.test(url) ? url : null; };

export function readTeamGames(events: Raw[], team: { id: string; own?: string }, name: string, slugs: Map<string, string>): TeamGame[] {
  return events.flatMap((event): TeamGame[] => {
    const comp = event.competitions?.[0], type = comp?.status?.type ?? event.status?.type, home = comp?.competitors?.find((c) => c.homeAway === "home"), away = comp?.competitors?.find((c) => c.homeAway === "away");
    if (!event.id || !event.date || !home?.team?.displayName || !away?.team?.displayName || /postpon|cancel|abandon/i.test(type?.name ?? "")) return [];
    const slug = event.league?.slug ?? slugs.get(/~l:(\d+)/.exec(event.uid ?? "")?.[1] ?? "") ?? "", ids = [home, away].map((c) => String(c.team?.id ?? c.id ?? "")), at = ids.indexOf(team.own ?? team.id), done = type?.state === "post", scores = [points(home.score), points(away.score)];
    return [{
      id: String(event.id), inicio: event.date, prova: name || NAMES.get(slug) || event.league?.name || "", liga: slug, fase: done ? "post" : type?.state === "in" ? "in" : "pre",
      casa: home.team.displayName, fora: away.team.displayName, logoCasa: crest(home), logoFora: crest(away), pontos: type?.state !== "pre" && scores[0] !== null && scores[1] !== null ? [scores[0], scores[1]] : null, emCasa: at < 0 ? null : at === 0, ...(event.timeValid === false && type?.state === "pre" ? { semHora: true } : {}),
    }];
  });
}

const nearNow = (jogos: TeamGame[], now = Date.now()): TeamGame[] => [...jogos.filter((j) => j.fase === "post").slice(-10), ...jogos.filter((j) => j.fase !== "post" && Date.parse(j.inicio) > now - DAY * 1000).slice(0, 6)];
const fromEvent = (e: MultiSportEvent, own: boolean): TeamGame => ({
  id: e.id, inicio: e.start, prova: e.competition, liga: "", fase: e.phase, casa: e.home, fora: e.away, logoCasa: e.homeLogo ?? null, logoFora: e.awayLogo ?? null,
  pontos: e.phase !== "pre" && e.homeScore !== null && e.awayScore !== null ? [Number(e.homeScore), Number(e.awayScore)] : null, emCasa: own,
});

/** Jogos recentes e próximos de uma equipa. Futebol com todas as provas; nas outras modalidades, a prova dela. */
export default async function equipaHandler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");
  const prova = readQueryString(req, "prova"), equipa = readQueryString(req, "equipa").toLowerCase(), elsewhere = prova === "andebol" || prova === "voleibol" || prova === "mundo", league = prova === "futebol" || elsewhere ? null : SPORT_LEAGUES.find((l) => l.slug === prova);
  if ((prova !== "futebol" && !league && !elsewhere) || !(prova === "mundo" ? /^[a-z0-9-]{2,80}$/ : /^[a-z0-9]{1,12}$/).test(equipa)) { res.setHeader("Cache-Control", "no-store"); return res.status(400).json({ error: "invalid_parameters" }); }
  if (elsewhere) {
    const events = prova === "mundo" ? (await teamGames(equipa, "basketball")).flatMap((row) => { const game = readWorldGame(row); return game ? [{ event: worldEvent(game), own: row.home_slug === equipa }] : []; })
      : (await apiSportsTeam(prova === "andebol" ? "handball" : "volleyball", equipa, { key: apiFootballKey() })).map((event) => ({ event, own: (event.homeLogo ?? "").endsWith(`/teams/${equipa}.png`) }));
    const jogos = events.map(({ event, own }) => fromEvent(event, own)).sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio));
    res.setHeader("Cache-Control", `public, s-maxage=${jogos.length ? 900 : 120}, stale-while-revalidate=3600`);
    return res.status(200).json({ jogos: nearNow(jogos) });
  }
  const base = `https://site.api.espn.com/apis/site/v2/sports/${league ? `${league.espnSport}/${league.slug}` : "soccer/all"}/teams/${equipa}/schedule`, store = sharedStore("equipas-v1"), key = `${prova}|${equipa}`;
  const read = async (query: string): Promise<{ events: Raw[]; own?: string } | null> => {
    try {
      const response = await fetch(base + query, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
      if (!response.ok) return null;
      const body = (await response.json()) as { events?: Raw[]; team?: { id?: string } };
      return { events: Array.isArray(body.events) ? body.events : [], ...(body.team?.id ? { own: String(body.team.id) } : {}) };
    } catch { return null; }
  };
  const [past, next, slugs] = await Promise.all([read(""), league ? null : read("?fixture=true"), league ? new Map<string, string>() : espnLeagueSlugs().catch(() => new Map<string, string>())]);
  if (!past && !next) {
    const kept = await store.get<TeamGame[]>(key).catch(() => null);
    res.setHeader("Cache-Control", "no-store");
    return kept ? res.status(200).json({ jogos: kept }) : res.status(502).json({ error: "fonte_indisponivel", jogos: [] });
  }
  const own = past?.own ?? next?.own, all = new Map([...(past?.events ?? []), ...(next?.events ?? [])].map((e) => [e.id, e])), jogos = readTeamGames([...all.values()], { id: equipa, ...(own ? { own } : {}) }, league?.name ?? "", slugs).sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio));
  const list = nearNow(jogos);
  if (list.length) await store.set(key, list, 7 * DAY).catch(() => undefined);
  res.setHeader("Cache-Control", "public, s-maxage=900, stale-while-revalidate=3600");
  return res.status(200).json({ jogos: list });
}
