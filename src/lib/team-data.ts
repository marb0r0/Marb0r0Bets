import { normalizePlayerKey } from "./evolution-agents.ts";
import {
  fetchCachedEspnJson,
  fetchSoccerSummaryRaw,
  resetSharedEspnCacheForTests,
} from "./espn-cache.ts";

export { normalizePlayerKey };

export type CompetitionTeam = {
  id: string;
  name: string;
  abbreviation: string;
  logo: string | null;
  location: string;
};
export type SquadPlayer = {
  id: string;
  name: string;
  position: string;
  jersey: string;
  age: number | null;
  nationality: string;
  height: string;
  weight: string;
  photo: string | null;
};
export type PlayerStatistic = { /** Código da fonte e valor por arredondar. */ code?: string; raw?: number; category: string; name: string; value: string };
export type PlayerStatistics = { items: PlayerStatistic[]; source: string; warning: string | null };
export type TeamSeasonMetric = { name: string; category: string; average: number; unit: string; matches: number };
export type TeamSeasonStatistics = { items: TeamSeasonMetric[]; matchesSampled: number; season: number; source: string; warning: string | null };
export type CompetitionStanding = { zona?: Zone;
  teamId: string;
  teamName: string;
  logo: string | null;
  group: string;
  stats: Record<string, string>;
};
export type CompetitionStandings = {
  items: CompetitionStanding[];
  groups: string[];
  season: string | null;
  source: string;
  warning: string | null;
};
export type TeamDataResult<T> = { items: T[]; source: string; warning: string | null };
type Json = Record<string, unknown>;
const ESPN = "https://site.api.espn.com/apis/site/v2/sports/soccer";
const teamSeasonCache = new Map<string, { expires: number; value: TeamSeasonStatistics }>();
const teamSeasonInflight = new Map<string, Promise<TeamSeasonStatistics>>();

export function resetTeamDataCacheForTests(): void {
  teamSeasonCache.clear();
  teamSeasonInflight.clear();
  resetSharedEspnCacheForTests();
}

function object(value: unknown): Json | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Json : null;
}
function str(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}
function firstString(...values: unknown[]): string {
  return values.map(str).find(value => value.trim()) ?? "";
}
function unwrapTeam(value: unknown): Json | null {
  const row = object(value);
  return object(row?.team) ?? row;
}
function teamFrom(value: unknown): CompetitionTeam | null {
  const row = unwrapTeam(value);
  if (!row) return null;
  const id = str(row.id);
  const name = firstString(row.displayName, row.name, row.shortDisplayName);
  if (!id || !name) return null;
  return {
    id, name, abbreviation: firstString(row.abbreviation, row.shortDisplayName, name),
    logo: firstString(row.logos && Array.isArray(row.logos) ? object(row.logos[0])?.href : "", row.logo) || null,
    location: firstString(row.location, row.displayName, name)
  };
}
export async function fetchCompetitionTeams(leagueId: string): Promise<TeamDataResult<CompetitionTeam>> {
  if (!/^[a-z0-9.]+$/i.test(leagueId)) throw new TypeError("Identificador de competição inválido.");
  const payload = await fetchCachedEspnJson<Json>({
    cacheKey: `soccer:teams:${leagueId}`,
    ttlMs: 12 * 60 * 60_000,
    staleTtlMs: 72 * 60 * 60_000,
    persist: true,
    proxyPath: `/api/espn/soccer/teams?leagueId=${encodeURIComponent(leagueId)}`,
    directUrl: `${ESPN}/${leagueId}/teams?limit=1000`,
    timeoutMs: 12_000,
  });
  const sports = Array.isArray(payload.sports) ? payload.sports : [];
  const leagues = sports.flatMap(sport => {
    const row = object(sport);
    return Array.isArray(row?.leagues) ? row.leagues : [];
  });
  const nested = leagues.flatMap(league => {
    const row = object(league);
    return Array.isArray(row?.teams) ? row.teams : [];
  });
  const raw = Array.isArray(payload.teams) ? payload.teams : nested;
  const items = raw.map(teamFrom).filter((team): team is CompetitionTeam => Boolean(team));
  const unique = [...new Map(items.map(team => [team.id, team])).values()].sort((a,b) => a.name.localeCompare(b.name, "pt"));
  return { items: unique, source: "ESPN · equipas da competição", warning: unique.length ? null : "A ESPN não disponibilizou uma lista de equipas para esta competição." };
}

/** O que dá cada lugar da tabela, pela nota da fonte. */
export type Zone = "champions" | "europa" | "conference" | "subida" | "playoff" | "descida";
export function zoneOf(note: string): Zone | null {
  if (!note) return null;
  if (/relegation play|play-?off/i.test(note) && !/champions|europa|conference/i.test(note)) return "playoff";
  if (/relegat/i.test(note)) return "descida";
  if (/champions league/i.test(note)) return "champions";
  if (/europa league/i.test(note)) return "europa";
  if (/conference league/i.test(note)) return "conference";
  return /promot/i.test(note) ? "subida" : null;
}
export const ZONE_NAMES: Record<Zone, string> = { champions: "Liga dos Campeões", europa: "Liga Europa", conference: "Liga Conferência", subida: "Subida", playoff: "Play-off", descida: "Descida" };
function parseStandingEntries(value: unknown, group: string, output: CompetitionStanding[]): void {
  const row = object(value);
  if (!row) return;
  const standings = object(row.standings);
  const entries = Array.isArray(standings?.entries) ? standings.entries : [];
  for (const entryValue of entries) {
    const entry = object(entryValue);
    const team = object(entry?.team);
    const teamId = str(team?.id);
    const teamName = firstString(team?.displayName, team?.name);
    if (!teamId || !teamName) continue;
    const stats: Record<string,string> = {};
    const rawStats = Array.isArray(entry?.stats) ? entry.stats : [];
    for (const statValue of rawStats) {
      const stat = object(statValue);
      const key = firstString(stat?.name, stat?.abbreviation, stat?.displayName);
      const value = firstString(stat?.displayValue, stat?.value);
      if (key && value) stats[key] = value;
    }
    const logo = object(Array.isArray(team?.logos) ? team.logos[0] : null);
    const zona = zoneOf(firstString(object(entry?.note)?.description));
    output.push({teamId,teamName,logo:firstString(logo?.href,team?.logo)||null,group,stats,...(zona ? {zona} : {})});
  }
  const children = Array.isArray(row.children) ? row.children : [];
  for (const childValue of children) {
    const child = object(childValue);
    if (child) parseStandingEntries(child, firstString(child.name, child.abbreviation, group), output);
  }
}
export async function fetchCompetitionStandings(leagueId: string, season?: number): Promise<CompetitionStandings> {
  if (!/^[a-z0-9.]+$/i.test(leagueId)) throw new TypeError("Identificador de competição inválido.");
  if (season !== undefined && (!Number.isInteger(season) || season < 1900 || season > 2200)) throw new TypeError("Época inválida.");
  const query = season === undefined ? "" : "?season=" + season;
  const proxyQuery = `leagueId=${encodeURIComponent(leagueId)}${season !== undefined ? `&season=${season}` : ""}`;
  const payload = await fetchCachedEspnJson<Json>({
    cacheKey: `soccer:standings:${leagueId}:${season ?? "current"}`,
    ttlMs: 30 * 60_000,
    staleTtlMs: 24 * 60 * 60_000,
    persist: true,
    proxyPath: `/api/espn/soccer/standings?${proxyQuery}`,
    directUrl: `https://site.api.espn.com/apis/v2/sports/soccer/${leagueId}/standings${query}`,
    timeoutMs: 12_000,
  });
  const output: CompetitionStanding[] = [];
  parseStandingEntries(payload, firstString(object(payload.season)?.displayName), output);
  const unique = [...new Map(output.map(row => [row.group+"|"+row.teamId,row])).values()];
  const seasonName = firstString(object(payload.season)?.displayName) || null;
  return {
    items: unique,
    groups: [...new Set(unique.map(row => row.group).filter(Boolean))],
    season: seasonName,
    source: "ESPN · classificação oficial da competição",
    warning: unique.length ? null : "A ESPN não disponibilizou uma classificação para esta competição/época."
  };
}
function athleteFrom(value: unknown): SquadPlayer | null {
  const row = object(value);
  if (!row) return null;
  const athlete = object(row.athlete) ?? row;
  const id = str(athlete.id);
  const name = firstString(athlete.fullName, athlete.displayName, athlete.name);
  if (!id || !name) return null;
  const positionCandidates = [athlete.position, row.position, athlete.positionName, row.positionName, athlete.positionType, row.positionType];
  const positionText = positionCandidates.map(candidate => {
    const position = object(candidate);
    const type = object(position?.type);
    const nestedType = object(type?.type);
    return firstString(
      typeof candidate === "string" ? candidate : "",
      position?.displayName, position?.name, position?.abbreviation,
      type?.displayName, type?.name, type?.abbreviation,
      nestedType?.displayName, nestedType?.name, nestedType?.abbreviation,
      position?.description, position?.shortDisplayName
    );
  }).find(Boolean) || firstString(
    athlete.positionDisplayName, row.positionDisplayName, athlete.positionName, row.positionName
  );
  const nationality = object(athlete.citizenship) ?? object(athlete.birthPlace);
  const ageValue = Number(athlete.age);
  const headshot = object(athlete.headshot);
  return {
    id, name, position: positionText || "Por indicar",
    jersey: firstString(athlete.jersey, row.jersey, "—"),
    age: Number.isInteger(ageValue) && ageValue > 0 && ageValue < 60 ? ageValue : null,
    nationality: firstString(nationality?.name, athlete.nationality, athlete.citizenship, "—"),
    height: firstString(athlete.displayHeight, athlete.height, "—"),
    weight: firstString(athlete.displayWeight, athlete.weight, "—"),
    photo: firstString(headshot?.href, athlete.headshot) || null
  };
}
export async function fetchTeamSquad(leagueId: string, teamId: string): Promise<TeamDataResult<SquadPlayer>> {
  if (!/^[a-z0-9.]+$/i.test(leagueId) || !/^[0-9]+$/.test(teamId)) throw new TypeError("Equipa ou competição inválida.");
  const payload = await fetchCachedEspnJson<Json>({
    cacheKey: `soccer:roster:${leagueId}:${teamId}`,
    ttlMs: 6 * 60 * 60_000,
    staleTtlMs: 48 * 60 * 60_000,
    persist: true,
    proxyPath: `/api/espn/soccer/roster?leagueId=${encodeURIComponent(leagueId)}&teamId=${encodeURIComponent(teamId)}`,
    directUrl: `${ESPN}/${leagueId}/teams/${teamId}/roster`,
    timeoutMs: 12_000,
  });
  const athletes = Array.isArray(payload.athletes) ? payload.athletes : [];
  const groups = Array.isArray(payload.groups) ? payload.groups : [];
  const grouped = groups.flatMap(group => {
    const row = object(group);
    return Array.isArray(row?.athletes) ? row.athletes : [];
  });
  const items = [...athletes, ...grouped].map(athleteFrom).filter((player): player is SquadPlayer => Boolean(player));
  const uniqueByKey = new Map<string, SquadPlayer>();
  for (const player of items) {
    const key = normalizePlayerKey(player.name, player.id);
    const previous = uniqueByKey.get(key);
    if (!previous) {
      uniqueByKey.set(key, player);
      continue;
    }
    uniqueByKey.set(key, {
      id: player.id || previous.id,
      name: player.name || previous.name,
      position: player.position !== "Por indicar" ? player.position : previous.position,
      jersey: player.jersey !== "—" ? player.jersey : previous.jersey,
      age: player.age ?? previous.age,
      nationality: player.nationality !== "—" ? player.nationality : previous.nationality,
      height: player.height !== "—" ? player.height : previous.height,
      weight: player.weight !== "—" ? player.weight : previous.weight,
      photo: player.photo ?? previous.photo
    });
  }
  const unique = [...uniqueByKey.values()];
  return { items: unique, source: "ESPN · plantel registado", warning: unique.length ? null : "A ESPN não disponibilizou jogadores para este plantel." };
}

function collectPlayerStats(value: unknown, category: string, output: PlayerStatistic[]): void {
  const row = object(value);
  if (!row) return;
  const currentCategory = firstString(row.displayName, row.name, row.abbreviation, category, "Geral");
  const stats = Array.isArray(row.stats) ? row.stats : Array.isArray(row.statistics) ? row.statistics : [];
  for (const statValue of stats) {
    const stat = object(statValue);
    if (!stat) continue;
    const name = firstString(stat.displayName, stat.name, stat.abbreviation, stat.shortDisplayName);
    const value = firstString(stat.displayValue, stat.value, stat.formattedValue);
    if (name && value) output.push({ category: currentCategory, name, value, ...(typeof stat.name === "string" && stat.name ? { code: stat.name } : {}), ...(typeof stat.value === "number" && Number.isFinite(stat.value) ? { raw: stat.value } : {}) });
  }
  const categories = Array.isArray(row.categories) ? row.categories : [];
  for (const child of categories) collectPlayerStats(child, currentCategory, output);
  const splits = object(row.splits);
  if (splits) {
    const splitCategories = Array.isArray(splits.categories) ? splits.categories : [];
    for (const child of splitCategories) collectPlayerStats(child, currentCategory, output);
  }
}
export async function fetchPlayerStatistics(leagueId: string, athleteId: string): Promise<PlayerStatistics> {
  if (!/^[a-z0-9.]+$/i.test(leagueId) || !/^[0-9]+$/.test(athleteId)) {
    throw new TypeError("Identificador de jogador ou competição inválido.");
  }
  const url = `https://sports.core.api.espn.com/v2/sports/soccer/leagues/${leagueId}/athletes/${athleteId}/statistics`;
  const payload = await fetchCachedEspnJson<Json>({
    cacheKey: `soccer:player-stats:${leagueId}:${athleteId}`,
    ttlMs: 6 * 60 * 60_000,
    staleTtlMs: 48 * 60 * 60_000,
    persist: true,
    proxyPath: `/api/espn/soccer/player-stats?leagueId=${encodeURIComponent(leagueId)}&athleteId=${encodeURIComponent(athleteId)}`,
    directUrl: url,
    timeoutMs: 12_000,
  });
  const output: PlayerStatistic[] = [];
  collectPlayerStats(payload, "Geral", output);
  const unique = [...new Map(output.map(item => [item.category+"|"+item.name,item])).values()];
  return {
    items: unique,
    source: "ESPN · estatísticas individuais publicadas",
    warning: unique.length ? null : "A ESPN não disponibilizou estatísticas individuais para este jogador nesta competição."
  };
}

function numberFromDisplay(value: unknown): { value: number; unit: string } | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const raw = String(value).trim().replace(/,/g, ".");
  const match = raw.match(/[-+]?[0-9]+(?:\.[0-9]+)?/);
  if (!match) return null;
  const number = Number(match[0]);
  if (!Number.isFinite(number)) return null;
  return { value: number, unit: raw.includes("%") ? "%" : "" };
}
function eventIsFinished(value: unknown): boolean {
  const row = object(value);
  const status = object(row?.status);
  const type = object(status?.type);
  const competitions = Array.isArray(row?.competitions) ? row.competitions : [];
  const competitionStatus = object(object(competitions[0])?.status);
  const competitionType = object(competitionStatus?.type);
  return type?.completed === true || type?.state === "post" ||
    competitionType?.completed === true || competitionType?.state === "post";
}
function eventId(value: unknown): string {
  const row = object(value);
  return str(row?.id);
}
async function fetchSummaryStatistics(leagueId: string, id: string, teamId: string): Promise<Array<{ name: string; category: string; value: number; unit: string }>> {
  const payload = await fetchSoccerSummaryRaw(leagueId, id, "post");
  const boxscore = object(payload.boxscore);
  const teams = Array.isArray(boxscore?.teams) ? boxscore.teams : [];
  const selected = teams.map(object).find(team => str(object(team?.team)?.id) === teamId);
  if (!selected) return [];
  const statistics = Array.isArray(selected.statistics) ? selected.statistics : [];
  return statistics.flatMap(raw => {
    const stat = object(raw);
    if (!stat) return [];
    const name = firstString(stat.displayName, stat.name, stat.abbreviation);
    const parsed = numberFromDisplay(stat.displayValue ?? stat.value);
    if (!name || !parsed) return [];
    const key = name.toLowerCase();
    let category = "Outras";
    if (key.includes("expected goal") || key.includes("xg")) category = "Golos esperados";
    else if (key.includes("shot") || key.includes("attempt")) category = "Remates";
    else if (key.includes("possession")) category = "Posse de bola";
    else if (key.includes("corner")) category = "Cantos";
    else if (key.includes("card") || key.includes("foul")) category = "Disciplina";
    else if (key.includes("save") || key.includes("tackle") || key.includes("clearance") || key.includes("block")) category = "Defesa";
    else if (key.includes("offside")) category = "Fora de jogo";
    return [{ name, category, value: parsed.value, unit: parsed.unit }];
  });
}
export async function fetchTeamSeasonStatistics(leagueId: string, teamId: string, season = new Date().getUTCFullYear(), limit = 10): Promise<TeamSeasonStatistics> {
  if (!/^[a-z0-9.]+$/i.test(leagueId) || !/^[0-9]+$/.test(teamId)) throw new TypeError("Equipa ou competição inválida.");
  if (!Number.isInteger(season) || season < 1900 || season > 2200 || !Number.isInteger(limit) || limit < 1 || limit > 20) {
    throw new TypeError("Época ou limite de jogos inválido.");
  }
  const seasonKey = `${leagueId}:${teamId}:${season}:${limit}`;
  const cachedSeason = teamSeasonCache.get(seasonKey);
  if (cachedSeason && cachedSeason.expires > Date.now()) {
    return cachedSeason.value;
  }
  const pendingSeason = teamSeasonInflight.get(seasonKey);
  if (pendingSeason) return pendingSeason;

  const task = (async (): Promise<TeamSeasonStatistics> => {
    const payload = await fetchCachedEspnJson<Json>({
      cacheKey: `soccer:schedule:${leagueId}:${teamId}:${season}`,
      ttlMs: 20 * 60_000,
      staleTtlMs: 12 * 60 * 60_000,
      persist: true,
      proxyPath: `/api/espn/soccer/schedule?leagueId=${encodeURIComponent(leagueId)}&teamId=${encodeURIComponent(teamId)}&season=${season}`,
      directUrl: `${ESPN}/${leagueId}/teams/${teamId}/schedule?season=${season}`,
      timeoutMs: 12_000,
    });
    const rawEvents = Array.isArray(payload.events) ? payload.events : [];
    const events = rawEvents.filter(eventIsFinished).filter(event => /^[0-9]+$/.test(eventId(event)))
      .sort((a,b) => str(object(b)?.date).localeCompare(str(object(a)?.date))).slice(0, limit);
    const totals = new Map<string,{name:string;category:string;sum:number;unit:string;matches:number}>();
    let matchesSampled = 0;
    let cursor = 0;
    const workers = Array.from({length:3}, async () => {
      while (cursor < events.length) {
        const event = events[cursor++];
        try {
          const stats = await fetchSummaryStatistics(leagueId,eventId(event),teamId);
          if (!stats.length) continue;
          matchesSampled++;
          for (const stat of stats) {
            const key = stat.name.toLowerCase();
            const current = totals.get(key) ?? {name:stat.name,category:stat.category,sum:0,unit:stat.unit,matches:0};
            if (current.unit !== stat.unit) continue;
            current.sum += stat.value;
            current.matches++;
            totals.set(key,current);
          }
        } catch { /* A partida sem resumo estatístico não entra na amostra. */ }
      }
    });
    await Promise.all(workers);
    const items = [...totals.values()].filter(item => item.matches > 0).map(item => ({
      name:item.name,category:item.category,average:Number((item.sum/item.matches).toFixed(2)),unit:item.unit,matches:item.matches
    })).sort((a,b)=>a.category.localeCompare(b.category)||a.name.localeCompare(b.name));
    const result: TeamSeasonStatistics = {
      items,matchesSampled,season,source:"ESPN · média por jogo concluído",
      warning:items.length ? null : "A ESPN não disponibilizou estatísticas de jogo para esta equipa nesta época."
    };
    if (matchesSampled > 0) {
      teamSeasonCache.set(seasonKey, { expires: Date.now() + 30 * 60_000, value: result });
    }
    return result;
  })().finally(() => {
    teamSeasonInflight.delete(seasonKey);
  });

  teamSeasonInflight.set(seasonKey, task);
  return task;
}

/** Colunas da classificação pela ordem habitual; o resto que a ESPN envia é interno e não se mostra. */
const STANDING_COLUMNS: ReadonlyArray<readonly [key: string, short: string, label: string]> = [
  ["rank", "#", "Posição"],
  ["gamesPlayed", "J", "Jogos"],
  ["wins", "V", "Vitórias"],
  ["ties", "E", "Empates"],
  ["losses", "D", "Derrotas"],
  ["pointsFor", "GM", "Golos marcados"],
  ["pointsAgainst", "GS", "Golos sofridos"],
  ["pointDifferential", "DG", "Diferença de golos"],
  ["points", "Pts", "Pontos"],
];

export type StandingColumn = { key: string; short: string; label: string };

export function standingColumns(rows: ReadonlyArray<{ stats: Record<string, string> }>): StandingColumn[] {
  const keys = new Set(rows.flatMap((row) => Object.keys(row.stats)));
  const known = STANDING_COLUMNS.filter(([key]) => keys.has(key)).map(([key, short, label]) => ({ key, short, label }));
  // Fontes com outros nomes continuam a aparecer, em vez de a tabela ficar vazia.
  return known.length ? known : [...keys].map((key) => ({ key, short: key, label: key }));
}
