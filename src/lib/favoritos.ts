/** Equipas que o utilizador segue. Ficam neste dispositivo, uma lista por acesso. */
import { useSyncExternalStore } from "react";
import type { MatchView, TeamIdentity } from "./football.ts";
import { nameSlug } from "./slug.ts";

export const FAVORITES_KEY = "marb0ro-bets:favoritos:v1";
const MAX = 40;
export type Favorite = { name: string; slug: string; country: string; id?: string; /** Um jogo só, e não uma equipa. */ match?: { id: string; kickoff: string } };

const SHORT = new Set(["fc", "cf", "sc", "cp", "ac", "afc", "cd", "clube", "club", "de", "do", "da"]);
const slugOf = (name: string) => {
  const slug = nameSlug(name);
  return slug.split("-").filter((word) => !SHORT.has(word)).join("-") || slug;
};
const countryOf = (leagueId: string) => leagueId.split(".")[0];
/** Provas entre países: o nome chega para reconhecer o clube. */
const isInternational = (country: string) => ["uefa", "fifa", "conmebol", "concacaf", "caf", "afc", "club", "global"].includes(country);

export const favoriteFrom = (name: string, leagueId: string, team?: TeamIdentity | null): Favorite =>
  ({ name, slug: slugOf(name), country: countryOf(leagueId), ...(team?.id ? { id: team.id } : {}) });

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
