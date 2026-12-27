/**
 * Andebol e voleibol: a fonte gratuita só mostra ontem, hoje e amanhã, por isso guardam-se aqui os resultados à medida
 * que acontecem. A previsão própria só entra em uso quando `buildEloLeague` a provar em jogos que ela não conhecia.
 */
import { APP_URL } from "../src/lib/app-url.ts";
import { buildEloLeague, type EloFile, type EloGame } from "../src/lib/elo.ts";
import type { MultiSportEvent } from "../src/lib/multi-sport-types.ts";
import type { SportRow } from "./recolher-modalidades.ts";

const DAY = 86_400_000, GROUPS = ["andebol", "voleibol", "voleibol-f"] as const, KEEP_YEARS = 6;
/** As épocas começam em agosto. */
const seasonAt = (at: number) => String(new Date(at - 7 * 30.4 * DAY).getUTCFullYear());
export function hallRows(events: readonly MultiSportEvent[]): Map<string, SportRow[]> {
  const out = new Map<string, SportRow[]>();
  for (const e of events) {
    const at = Date.parse(e.start), hs = Number(e.homeScore), as = Number(e.awayScore);
    if (e.phase !== "post" || e.detail !== "FT" || e.homeScore === null || e.awayScore === null || !Number.isFinite(at) || !Number.isInteger(hs) || !Number.isInteger(as) || !GROUPS.includes(e.leagueKey as (typeof GROUPS)[number])) continue;
    const list = out.get(e.leagueKey!) ?? [];
    list.push([e.id, at, e.home, e.away, hs, as, seasonAt(at), 0]);
    out.set(e.leagueKey!, list);
  }
  return out;
}
type Tools = { read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; now: Date; log: (line: string) => void; fetcher?: typeof fetch };
export async function collectHalls({ read, write, now, log, fetcher = fetch }: Tools): Promise<MultiSportEvent[]> {
  const nowMs = now.getTime(), days = [1, 0, -1].map((n) => new Date(nowMs - n * DAY).toLocaleDateString("en-CA", { timeZone: "Europe/Lisbon" })), events: MultiSportEvent[] = [];
  for (const day of days) for (const sport of ["handball", "volleyball"]) {
    try {
      const response = await fetcher(`${APP_URL}/api/multi-sport?sport=${sport}&date=${day}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(50_000) });
      if (response.ok) events.push(...(((await response.json()) as { events?: MultiSportEvent[] }).events ?? []));
    } catch (error) { log(`${sport} de ${day}: ${error instanceof Error ? error.message : error}`); }
  }
  const elo = read<EloFile>("elo.json", { em: "", ligas: {} });
  let changed = false;
  for (const [group, fresh] of hallRows(events)) {
    const file = `modalidades/${group}.json`, saved = read<SportRow[]>(file, []), rows = new Map(saved.map((r) => [r[0], r]));
    for (const row of fresh) rows.set(row[0], row);
    if (rows.size === saved.length) continue;
    const list = [...rows.values()].filter((r) => nowMs - r[1] < KEEP_YEARS * 366 * DAY).sort((a, b) => a[1] - b[1]);
    write(file, list);
    elo.ligas[group] = buildEloLeague(group, list.map(([, at, home, away, homeScore, awayScore, season]): EloGame => ({ at, home, away, homeScore, awayScore, season })));
    changed = true;
    log(`${group}: ${list.length} resultados guardados${elo.ligas[group].teste?.provado ? ", previsão própria em uso" : ", ainda a juntar"}`);
  }
  if (changed) write("elo.json", { ...elo, em: now.toISOString() });
  return events;
}
