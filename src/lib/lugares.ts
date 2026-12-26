/** O lugar de cada equipa no seu campeonato, lido das tabelas oficiais: um lugar errado é pior do que nenhum. */
import type { MatchView } from "./football.ts";
import type { MultiSportEvent } from "./multi-sport-types.ts";

/** `grupo`: zona, série ou conferência, quando o campeonato se joga em grupos. */
export type Place = [lugar: number, equipas: number, liga: string, grupo?: string];
/** `lidas`: quando foi lida cada tabela. As chaves das equipas são o número da ESPN ou "campeonato|nome". */
export type PlacesFile = { em: string; equipas: Record<string, Place>; lidas: Record<string, string> };
/** Só campeonatos: numa taça mostra-se o lugar que a equipa tem no campeonato dela. */
export const isDomesticLeague = (id: string): boolean => /^[a-z]{3}\.\d/.test(id);
const own = (file: PlacesFile | null, key: string): Place | null => (file?.equipas && Object.prototype.hasOwnProperty.call(file.equipas, key) ? file.equipas[key] : null);
export type Pair = [Place | null, Place | null];
export const NO_PLACES: Pair = [null, null];
export function matchPlaces(file: PlacesFile | null, match: Pick<MatchView, "leagueId" | "home" | "away" | "homeTeam" | "awayTeam">): Pair {
  const of = (name: string, id?: string | null) => (id ? own(file, id) : null) ?? own(file, `${match.leagueId}|${name}`);
  return [of(match.home, match.homeTeam?.id), of(match.away, match.awayTeam?.id)];
}
export function eventPlaces(file: PlacesFile | null, event: Pick<MultiSportEvent, "leagueKey" | "espnSlug" | "home" | "away">): Pair {
  const league = event.leagueKey ?? event.espnSlug ?? "";
  return league ? [own(file, `${league}|${event.home}`), own(file, `${league}|${event.away}`)] : NO_PLACES;
}
export const placeText = ([lugar, equipas, , grupo]: Place): string => `${lugar}.º lugar em ${equipas}${grupo ? `, ${grupo}` : " no campeonato"}`;
