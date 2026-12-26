/** Página de uma equipa seguida: jogos, forma e como têm corrido as nossas apostas nos jogos dela. */
import type { ArchiveMonth } from "./arquivo.ts";
import type { SavedPick } from "./day-picks.ts";
import type { Favorite } from "./favoritos.ts";
import { SPORT_LEAGUES } from "./ligas-modalidades.ts";
import { nameSlug } from "./slug.ts";
import { timeoutSignal } from "./timeout-signal.ts";

export type TeamGame = { id: string; inicio: string; prova: string; liga: string; fase: "pre" | "in" | "post"; casa: string; fora: string; logoCasa: string | null; logoFora: string | null; pontos: [number, number] | null; /** `null` se a fonte não disser. */ emCasa: boolean | null; /** A hora ainda não está marcada. */ semHora?: boolean };

/** Onde se pedem os jogos desta equipa. Nas outras modalidades a referência vem no endereço do emblema. */
export function teamSource(fav: Favorite): { prova: string; equipa: string } | null {
  if (fav.match) return null;
  if (!fav.country.startsWith("m-")) return fav.id && /^\d+$/.test(fav.id) ? { prova: "futebol", equipa: fav.id } : null;
  const club = /\/(handball|volley)\/teams\/(\d+)\.png$/.exec(fav.logo ?? "");
  if (club) return { prova: club[1] === "handball" ? "andebol" : "voleibol", equipa: club[2] };
  // Quem começou a seguir antes de se guardar o nome da fonte ainda se reconhece pelo nome.
  if (fav.country === "m-mundo") return { prova: "mundo", equipa: fav.id || nameSlug(fav.name) };
  const seen = /\/teamlogos\/([a-z0-9-]+)\/500(?:-dark)?\/(?:scoreboard\/)?([a-z0-9]{1,12})\.png/i.exec(fav.logo ?? ""), group = fav.country.slice(2);
  if (!seen) return null;
  const own = SPORT_LEAGUES.filter((l) => l.grupo === group && l.sport !== "tennis" && l.sport !== "mma"), league = own.find((l) => l.slug === seen[1]) ?? own[0];
  return league ? { prova: league.slug, equipa: seen[2].toLowerCase() } : null;
}
const cache = new Map<string, { at: number; task: Promise<TeamGame[] | null> }>();
export function fetchTeamGames(fav: Favorite): Promise<TeamGame[] | null> {
  const source = teamSource(fav);
  if (!source) return Promise.resolve(null);
  const key = `${source.prova}|${source.equipa}`, known = cache.get(key);
  if (known && Date.now() - known.at < 5 * 60_000) return known.task;
  const task = fetch(`/api/equipa?${new URLSearchParams(source)}`, { signal: timeoutSignal(14_000) }).then(async (r) => (r.ok ? ((await r.json()) as { jogos?: TeamGame[] }).jogos ?? null : null)).catch(() => null).then((list) => { if (!list) cache.delete(key); return list; });
  cache.set(key, { at: Date.now(), task });
  return task;
}

export type Form = { resultado: "V" | "E" | "D"; jogo: TeamGame };
export const teamForm = (games: TeamGame[], count = 5): Form[] => games.filter((g) => g.fase === "post" && g.pontos && g.emCasa !== null).slice(-count).map((jogo) => {
  const gap = (jogo.pontos![0] - jogo.pontos![1]) * (jogo.emCasa ? 1 : -1);
  return { resultado: gap > 0 ? "V" : gap < 0 ? "D" : "E", jogo };
});

const sides = (match: string) => match.split(" – ").map(nameSlug);
/** As escolhas dos jogos desta equipa, das mais recentes para as mais antigas. */
export function teamPicks(fav: Favorite, months: ArchiveMonth[], games: TeamGame[]): SavedPick[] {
  const ids = new Set(games.map((g) => g.id)), own = nameSlug(fav.name), other = fav.country.startsWith("m-");
  const all = months.flatMap((m): SavedPick[] => (other ? m.modalidades : m.futebol));
  return [...new Map(all.filter((p) => ids.has(p.matchId) || sides(p.match).includes(own)).map((p) => [`${p.matchId}|${p.tier}|${p.market}`, p])).values()].sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff));
}
