/** Equipas que o utilizador segue. Ficam neste dispositivo, uma lista por acesso. */
import { useSyncExternalStore } from "react";
import type { MatchView, TeamIdentity } from "./football.ts";
import { nameSlug } from "./slug.ts";

export const FAVORITES_KEY = "marb0ro-bets:favoritos:v1";
const MAX = 40;
export type Favorite = { name: string; slug: string; country: string; id?: string; logo?: string; /** Um jogo só, e não uma equipa. */ match?: { id: string; kickoff: string } };

const SHORT = new Set(["fc", "cf", "sc", "cp", "ac", "afc", "cd", "clube", "club", "de", "do", "da"]);
const slugOf = (name: string) => {
  const slug = nameSlug(name);
  return slug.split("-").filter((word) => !SHORT.has(word)).join("-") || slug;
};
/** `m-nba` é o grupo de provas de outra modalidade e não um país. */
const countryOf = (leagueId: string) => leagueId.split(".")[0];
/** Provas entre países: o nome chega para reconhecer o clube. */
const isInternational = (country: string) => ["uefa", "fifa", "conmebol", "concacaf", "caf", "afc", "club", "global"].includes(country);

export const favoriteFrom = (name: string, leagueId: string, team?: TeamIdentity | null): Favorite =>
  ({ name, slug: slugOf(name), country: countryOf(leagueId), ...(team?.id ? { id: team.id } : {}), ...(team?.logo ? { logo: team.logo } : {}) });

export function isSameTeam(fav: Favorite, name: string, leagueId: string, team?: TeamIdentity | null): boolean {
  if (fav.match) return false;
  if (fav.id && team?.id) return fav.id === team.id;
  if (fav.slug !== slugOf(name)) return false;
  const country = countryOf(leagueId);
  return country === fav.country || isInternational(country) || isInternational(fav.country);
}

export const isFollowed = (list: readonly Favorite[], name: string, leagueId: string, team?: TeamIdentity | null): boolean =>
  list.some((fav) => isSameTeam(fav, name, leagueId, team));
export const isSavedMatch = (list: readonly Favorite[], id: string): boolean => list.some((fav) => fav.match?.id === id);
export const isFavoriteMatch = (list: readonly Favorite[], m: Pick<MatchView, "id" | "home" | "away" | "leagueId" | "homeTeam" | "awayTeam">): boolean =>
  isSavedMatch(list, m.id) || isFollowed(list, m.home, m.leagueId, m.homeTeam) || isFollowed(list, m.away, m.leagueId, m.awayTeam);

/** Equipa cujo escudo fica de fundo. Um jogo guardado não conta. */
export function crestTeam(list: readonly Favorite[], choice: string): Favorite | null {
  if (choice === "nenhum") return null;
  const teams = list.filter((f) => !f.match);
  return teams.find((f) => `${f.country}:${f.slug}` === choice) ?? teams[0] ?? null;
}
const SAFE_LOGO = /^(https:\/\/(?:[a-z0-9.-]*espncdn\.com|media\.api-sports\.io|img\.thesports\.com)\/|\/emblemas\/)[\w./%?=&-]+$/i;
/** Endereço do escudo: o guardado, o de um jogo à vista, ou o que o número da ESPN permite construir. */
export function crestUrl(fav: Favorite, matches: ReadonlyArray<Pick<MatchView, "home" | "away" | "leagueId" | "homeTeam" | "awayTeam">>): string | null {
  const seen = matches.flatMap((m) => [[m.home, m.leagueId, m.homeTeam] as const, [m.away, m.leagueId, m.awayTeam] as const]).find(([name, league, team]) => team?.logo && isSameTeam(fav, name, league, team))?.[2]?.logo;
  const url = seen ?? fav.logo ?? (fav.id && /^\d+$/.test(fav.id) ? `https://a.espncdn.com/i/teamlogos/soccer/500/${fav.id}.png` : null);
  return url && SAFE_LOGO.test(url) ? url : null;
}

export function parseFavorites(raw: string | null): Favorite[] {
  try {
    const rows: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(rows)
      ? rows.filter((f): f is Favorite => !!f && typeof f.name === "string" && typeof f.slug === "string" && !!f.slug && typeof f.country === "string").slice(0, MAX)
      : [];
  } catch {
    return [];
  }
}

const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cached: Favorite[] = [];
export function getFavorites(): Favorite[] {
  if (typeof window === "undefined") return cached;
  let raw: string | null = null;
  try { raw = window.localStorage.getItem(FAVORITES_KEY); } catch { /* sem armazenamento */ }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = parseFavorites(raw);
  }
  return cached;
}
function save(next: Favorite[]) {
  try { window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(next.slice(0, MAX))); } catch { /* sem espaço */ }
  listeners.forEach((notify) => notify());
}
export function toggleFavorite(name: string, leagueId: string, team?: TeamIdentity | null): void {
  const list = getFavorites();
  const kept = list.filter((fav) => !isSameTeam(fav, name, leagueId, team));
  save(kept.length < list.length ? kept : [...list, favoriteFrom(name, leagueId, team)]);
}
export function toggleSavedMatch(m: Pick<MatchView, "id" | "home" | "away" | "kickoff">, now = Date.now()): void {
  // Os jogos que já passaram saem da lista por si.
  const list = getFavorites().filter((fav) => !fav.match || Date.parse(fav.match.kickoff) > now - 2 * 86_400_000);
  save(isSavedMatch(list, m.id) ? list.filter((fav) => fav.match?.id !== m.id) : [...list, { name: `${m.home} – ${m.away}`, slug: `jogo:${m.id}`, country: "", match: { id: m.id, kickoff: m.kickoff } }]);
}
export const removeFavorite = (fav: Favorite): void => save(getFavorites().filter((f) => f !== fav));

function subscribe(notify: () => void) {
  listeners.add(notify);
  window.addEventListener("storage", notify);
  return () => { listeners.delete(notify); window.removeEventListener("storage", notify); };
}
const NONE: Favorite[] = [];
export const useFavorites = (): Favorite[] => useSyncExternalStore(subscribe, getFavorites, () => NONE);
