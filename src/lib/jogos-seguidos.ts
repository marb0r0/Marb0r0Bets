/** Marcadores das outras modalidades que alguém segue e que a barra de cima não lê. */
import { addDays } from "./calendar-month";
import { watchEvent, type WatchGame, type Watcher } from "./avisos-regras";
import { footballDateKey } from "./football";
import { groupOfLeague, leaguesOnDay } from "./ligas-modalidades";
import type { OtherSport } from "./multi-sport-types";
import { pt } from "../pt/texto";

/** A barra de cima já lê estas três de meio em meio minuto. */
const BAR = new Set(["NBA", "NHL", "NFL"]);
const dash = (day: string) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`;
export type FollowedExtra = { id: string; sport: OtherSport };
/** Só pergunta pelas provas onde há alguém seguido. */
export function sourcesFor(day: string, watcher: Watcher, extra: FollowedExtra[]): string[] {
  const groups = new Set(watcher.favoritos.filter((f) => f.country.startsWith("m-")).map((f) => f.country.slice(2))), sports = new Set(extra.map((e) => e.sport)), off = new Set(watcher.prefs.semDesportos);
  return leaguesOnDay(day).filter((l) => !BAR.has(l.name) && !off.has(l.sport) && (sports.has(l.sport) || groups.has(groupOfLeague(l.slug)))).map((l) => l.name);
}
export async function loadFollowedGames(watcher: Watcher, extra: FollowedExtra[]): Promise<WatchGame[]> {
  const today = footballDateKey(0), hour = new Date().getHours(), days = (hour < 9 ? [addDays(today, -1), today] : [today]).map(dash);
  const world = extra.some((e) => e.id.startsWith("bm-")) || watcher.favoritos.some((f) => f.country === "m-mundo");
  const api = (["handball", "volleyball"] as const).filter((s) => !watcher.prefs.semDesportos.includes(s) && (extra.some((e) => e.id.startsWith(`as-${s}-`)) || watcher.favoritos.some((f) => f.country === `m-${s}`)));
  const jobs = days.map((day) => ({ day, names: [...sourcesFor(day, watcher, extra), ...api] as string[] })).filter((j) => j.names.length || world);
  if (!jobs.length) return [];
  const [{ API_SPORTS, loadMultiSportEventsForDateStr }, { WORLD_NAMES }] = await Promise.all([import("./multi-sport"), import("./basquete-mundo")]);
  const lists = await Promise.all(jobs.map(({ day, names }) => loadMultiSportEventsForDateStr(day, true, new Set([...names.map((n) => (n === "handball" || n === "volleyball" ? API_SPORTS[n] : n)), ...(world ? WORLD_NAMES : [])])).catch(() => [])));
  return [...new Map(lists.flat().map((e) => [e.id, watchEvent(e, e.phase === "in" ? pt(e.detail) : "")])).values()];
}
