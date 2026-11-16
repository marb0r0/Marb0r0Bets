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
export type PlayerStatistic = { category: string; name: string; value: string };
export type PlayerStatistics = { items: PlayerStatistic[]; source: string; warning: string | null };
export type CompetitionStanding = {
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
function object(value: unknown): Json | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Json : null;
}
function str(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}
function firstString(...values: unknown[]): string {
  return values.map(str).find(value => value.trim()) ?? "";
}
async function getJson(url: string): Promise<Json> {
  const response = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error("A ESPN respondeu com o estado " + response.status + ".");
  return await response.json() as Json;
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
  const payload = await getJson(`${ESPN}/${leagueId}/teams?limit=1000`);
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
    output.push({teamId,teamName,logo:firstString(logo?.href,team?.logo)||null,group,stats});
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
  const payload = await getJson(`https://site.api.espn.com/apis/v2/sports/soccer/${leagueId}/standings${query}`);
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
  const positionValue = athlete.position ?? row.position;
  const position = object(positionValue);
  const positionType = object(position?.type);
  const positionText = typeof positionValue === "string" ? positionValue : firstString(
    position?.displayName, position?.name, position?.abbreviation,
    positionType?.displayName, positionType?.name, positionType?.abbreviation,
    object(athlete.positionType)?.displayName, object(athlete.positionType)?.name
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
  const payload = await getJson(`${ESPN}/${leagueId}/teams/${teamId}/roster`);
  const athletes = Array.isArray(payload.athletes) ? payload.athletes : [];
  const groups = Array.isArray(payload.groups) ? payload.groups : [];
  const grouped = groups.flatMap(group => {
    const row = object(group);
    return Array.isArray(row?.athletes) ? row.athletes : [];
  });
  const items = [...athletes, ...grouped].map(athleteFrom).filter((player): player is SquadPlayer => Boolean(player));
  const unique = [...new Map(items.map(player => [player.id, player])).values()];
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
    if (name && value) output.push({ category: currentCategory, name, value });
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
  const payload = await getJson(url);
  const output: PlayerStatistic[] = [];
  collectPlayerStats(payload, "Geral", output);
  const unique = [...new Map(output.map(item => [item.category+"|"+item.name,item])).values()];
  return {
    items: unique,
    source: "ESPN · estatísticas individuais publicadas",
    warning: unique.length ? null : "A ESPN não disponibilizou estatísticas individuais para este jogador nesta competição."
  };
}
