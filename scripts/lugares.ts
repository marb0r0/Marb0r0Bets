/** Lugar de cada equipa no seu campeonato. Corre dentro de recolher.ts. */
import { isDomesticLeague, type Place, type PlacesFile } from "../src/lib/lugares.ts";
import { loadMultiSportStandings, MULTI_SPORT_STANDINGS_LEAGUES } from "../src/lib/multi-sport.ts";
import { fetchCompetitionStandings } from "../src/lib/team-data.ts";
import { pt } from "../src/pt/texto.ts";

const HOUR = 3_600_000, DAY = 24 * HOUR, GAME = 1.8 * HOUR;
type Tools = {
  read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; now: Date; log: (line: string) => void;
  leagues: string[];
  /** Jogos acabados nos últimos dias, para só reler as tabelas que mudaram. */
  ended: ReadonlyArray<{ leagueId: string; kickoff: string }>; pause: () => Promise<unknown>
};
export async function collectPlaces(tools: Tools): Promise<PlacesFile> {
  const { read, write, now, log } = tools, nowMs = now.getTime(), before = read<PlacesFile | null>("lugares.json", null);
  const file: PlacesFile = { em: now.toISOString(), equipas: { ...before?.equipas }, lidas: { ...before?.lidas } };
  const replace = (league: string, rows: Array<[key: string, place: Place]>) => {
    for (const [key, place] of Object.entries(file.equipas)) if (place[2] === league) delete file.equipas[key];
    for (const [key, place] of rows) file.equipas[key] = place;
    file.lidas[league] = now.toISOString();
  };
  const due = (league: string) => {
    const at = Date.parse(file.lidas[league] ?? "");
    return !(nowMs - at < DAY) || tools.ended.some((g) => g.leagueId === league && Date.parse(g.kickoff) + GAME > at);
  };
  let read2 = 0, failed = 0;
  for (const league of tools.leagues.filter((id) => isDomesticLeague(id) && due(id))) {
    try {
      const { items } = await fetchCompetitionStandings(league), groups = new Map<string, typeof items>(), seen = new Set<string>();
      for (const row of items) if (!seen.has(row.teamId)) { seen.add(row.teamId); groups.set(row.group, [...(groups.get(row.group) ?? []), row]); }
      const rows = [...groups].flatMap(([name, list]) => list.flatMap((row): Array<[string, Place]> => {
        const lugar = Number(row.stats.rank), played = Number(row.stats.gamesPlayed ?? 1);
        return Number.isInteger(lugar) && lugar > 0 && played > 0 ? [[row.teamId, [lugar, list.length, league, ...(groups.size > 1 && name ? [pt(name)] : [])] as Place]] : [];
      }));
      if (rows.length) { replace(league, rows); read2 += 1; } else file.lidas[league] = now.toISOString();
    } catch { failed += 1; }
    await tools.pause();
  }
  // O nome do grupo traduz-se ao mostrar: "National League" é também o nome da 5.ª divisão inglesa.
  for (const { sport, espnSport, slug } of MULTI_SPORT_STANDINGS_LEAGUES) {
    if (!due(slug) && nowMs - Date.parse(file.lidas[slug]) < 3 * HOUR) continue;
    const { groups } = await loadMultiSportStandings(sport, espnSport, slug);
    const rows = groups.flatMap((g) => g.entries.flatMap((e, i): Array<[string, Place]> => ((e.wins ?? 0) + (e.losses ?? 0) > 0 ? [[`${slug}|${e.team}`, [e.rank && e.rank <= g.entries.length ? e.rank : i + 1, g.entries.length, slug, ...(groups.length > 1 ? [g.name] : [])] as Place]] : [])));
    if (rows.length) replace(slug, rows); else failed += 1;
    await tools.pause();
  }
  write("lugares.json", file);
  log(`lugares: ${Object.keys(file.equipas).length} equipas; ${read2} tabelas lidas, ${failed} falhadas`);
  return file;
}
