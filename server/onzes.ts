/** O onze oficial, que a ESPN publica cerca de uma hora antes, entra na previsão assim que aparece. */
import { lineupSide } from "../src/lib/baixas.ts";
import { fetchSoccerSummaryRaw } from "../src/lib/espn-cache.ts";
import { applyHistoricalStrengthToMatch, type MatchView } from "../src/lib/football.ts";
import { loadAbsenceWeight, loadProfiles } from "./dados.ts";
import { DAY, sharedStore, type Store } from "./memoria.ts";

const WINDOW = 80 * 60_000, PER_CALL = 12, AGAIN = 4 * 60_000;
type Kept = { em: number; casa: string[]; fora: string[] };
type Roster = { homeAway?: string; team?: { id?: string }; roster?: Array<{ starter?: boolean; athlete?: { id?: string } }> };
/** Os dois onzes, ou `null` enquanto não estão completos. */
export function readLineups(raw: Record<string, unknown>, homeId: string, awayId: string): [string[], string[]] | null {
  const of = (id: string) => ((Array.isArray(raw.rosters) ? raw.rosters : []) as Roster[]).find((r) => String(r.team?.id) === id)?.roster?.flatMap((p) => (p.starter && p.athlete?.id ? [String(p.athlete.id)] : [])) ?? [];
  const home = of(homeId), away = of(awayId);
  return home.length === 11 && away.length === 11 ? [home, away] : null;
}
type Tools = { now?: number; store?: Store; summary?: (league: string, id: string) => Promise<Record<string, unknown>>; profiles?: typeof loadProfiles; weight?: typeof loadAbsenceWeight };
export async function withLineups(matches: MatchView[], tools: Tools = {}): Promise<MatchView[]> {
  const now = tools.now ?? Date.now(), near = matches.filter((m) => { const left = Date.parse(m.kickoff) - now; return m.phase === "pre" && m.homeTeam?.id && m.awayTeam?.id && left > -10 * 60_000 && left < WINDOW; });
  if (!near.length) return matches;
  const store = tools.store ?? sharedStore("onzes-v1"), summary = tools.summary ?? ((league, id) => fetchSoccerSummaryRaw(league, id, "pre"));
  const profiles = await (tools.profiles ?? loadProfiles)(near.flatMap((m) => [m.homeTeam!.id, m.awayTeam!.id]));
  // Sem onzes anteriores para comparar não há nada a corrigir: poupa-se o pedido.
  const useful = near.filter((m) => (profiles[m.homeTeam!.id]?.onzes ?? 0) >= 3 || (profiles[m.awayTeam!.id]?.onzes ?? 0) >= 3);
  const kept = new Map(await Promise.all(useful.map(async (m) => [m.id, await store.get<Kept>(m.id).catch(() => null)] as const)));
  const missing = useful.filter((m) => { const k = kept.get(m.id); return !k || (!k.casa.length && now - k.em > AGAIN); }).sort((a, b) => a.kickoff.localeCompare(b.kickoff)).slice(0, PER_CALL);
  await Promise.all(missing.map(async (m) => {
    try {
      const found = readLineups(await summary(m.leagueId, m.id), m.homeTeam!.id, m.awayTeam!.id), next: Kept = { em: now, casa: found?.[0] ?? [], fora: found?.[1] ?? [] };
      kept.set(m.id, next);
      await store.set(m.id, next, DAY / 4).catch(() => undefined);
    } catch { /* tenta na volta seguinte */ }
  }));
  if (![...kept.values()].some((k) => k?.casa.length)) return matches;
  const peso = await (tools.weight ?? loadAbsenceWeight)().catch(() => null), empty = { lista: [], ataque: 0, defesa: 0 };
  return matches.map((m) => {
    const k = kept.get(m.id);
    if (!k?.casa.length) return m;
    const casa = lineupSide(profiles[m.homeTeam!.id], new Set(k.casa)), fora = lineupSide(profiles[m.awayTeam!.id], new Set(k.fora));
    if (!casa && !fora) return m;
    const next: MatchView = { ...m, baixas: { casa: casa ?? empty, fora: fora ?? empty, ...(peso ? { peso } : {}), onze: true } };
    return m.season || m.clubElo ? applyHistoricalStrengthToMatch(next, []) : next;
  });
}
