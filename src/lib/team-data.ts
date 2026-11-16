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
function athleteFrom(value: unknown): SquadPlayer | null {
  const row = object(value);
  if (!row) return null;
  const athlete = object(row.athlete) ?? row;
  const id = str(athlete.id);
  const name = firstString(athlete.fullName, athlete.displayName, athlete.name);
  if (!id || !name) return null;
  const position = object(athlete.position) ?? object(row.position);
  const nationality = object(athlete.citizenship) ?? object(athlete.birthPlace);
  const ageValue = Number(athlete.age);
  const headshot = object(athlete.headshot);
  return {
    id, name, position: firstString(position?.displayName, position?.name, position?.abbreviation, "Por indicar"),
    jersey: firstString(athlete.jersey, row.jersey, "—"),
    age: Number.isInteger(ageValue) && ageValue > 0 && ageValue < 60 ? ageValue : null,
    nationality: firstString(nationality?.name, athlete.nationality, athlete.citizenship, "—"),
    height: firstString(athlete.displayHeight, athlete.height, "—"),
    weight: firstString(athlete.displayWeight, athlete.weight, "—"),
    photo: firstString(headshot?.href, athlete.headshot) || null
  };
}
export async function fetchTeamSquad(leagueId: string, teamId: string): Promise<TeamDataResult<SquadPlayer>> {
  if (!/^[a-z0-9.]+$/i.test(leagueId) || !/^\\d+$/.test(teamId)) throw new TypeError("Equipa ou competição inválida.");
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
