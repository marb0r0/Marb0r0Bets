/**
 * Reserva para quando a ESPN não responde: football-data.org, plano gratuito.
 * Doze competições, resultados com algum atraso, sem odds nem estatísticas. Precisa de FOOTBALL_DATA_KEY.
 */
import { boardFromEvents, type Board, type EspnEvent } from "../src/lib/football.ts";

const LEAGUES: Record<string, string> = {
  PPL: "por.1", PL: "eng.1", ELC: "eng.2", PD: "esp.1", SA: "ita.1", BL1: "ger.1", FL1: "fra.1", DED: "ned.1",
  BSA: "bra.1", CL: "uefa.champions", EC: "uefa.euro", WC: "fifa.world",
};
export const BACKUP_SOURCE = "football-data.org (reserva)";

type Side = { id?: number; name?: string; shortName?: string; crest?: string };
type Match = {
  id?: number; utcDate?: string; status?: string; minute?: number | string | null;
  competition?: { code?: string }; homeTeam?: Side; awayTeam?: Side;
  score?: { fullTime?: { home?: number | null; away?: number | null } };
};

export function backupEvents(payload: unknown): Array<{ league: string; event: EspnEvent }> {
  const matches = (payload as { matches?: Match[] } | null)?.matches;
  return (Array.isArray(matches) ? matches : []).flatMap((m) => {
    const league = LEAGUES[m.competition?.code ?? ""];
    const home = m.homeTeam?.name, away = m.awayTeam?.name;
    if (!league || !home || !away || !m.id || !m.utcDate) return [];
    const live = m.status === "IN_PLAY" || m.status === "PAUSED";
    const done = m.status === "FINISHED" || m.status === "AWARDED";
    const off = m.status === "POSTPONED" || m.status === "CANCELLED" || m.status === "SUSPENDED";
    const detail = m.status === "PAUSED" ? "HT" : live && m.minute ? `${m.minute}'` : done ? "FT" : "";
    const score = (value: number | null | undefined) => (live || done) && typeof value === "number" ? String(value) : undefined;
    const goals = m.score?.fullTime;
    const event: EspnEvent = {
      id: `fd-${m.id}`, date: m.utcDate,
      status: { type: {
        name: off ? "STATUS_POSTPONED" : done ? "STATUS_FULL_TIME" : live ? "STATUS_IN_PROGRESS" : "STATUS_SCHEDULED",
        state: off || done ? "post" : live ? "in" : "pre", completed: done, shortDetail: detail, detail,
      } },
      competitions: [{ competitors: [
        { homeAway: "home", score: score(goals?.home), team: { displayName: home } },
        { homeAway: "away", score: score(goals?.away), team: { displayName: away } },
      ] }],
    };
    return [{ league, event }];
  });
}

let last: { date: string; at: number; board: Board } | null = null;
export function resetBackupForTests(): void { last = null; }

/** Jogos do dia (AAAAMMDD) ou `null` sem chave, sem resposta ou sem jogos. */
export async function loadBackupBoard(date: string, fetcher: typeof fetch = fetch): Promise<Board | null> {
  const key = process.env.FOOTBALL_DATA_KEY?.trim();
  if (!key || !/^\d{8}$/.test(date)) return null;
  // O plano gratuito permite 10 pedidos por minuto.
  if (last?.date === date && Date.now() - last.at < 60_000) return last.board;
  const day = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`;
  const next = new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  try {
    const response = await fetcher(`https://api.football-data.org/v4/matches?dateFrom=${day}&dateTo=${next}`, {
      headers: { "X-Auth-Token": key, Accept: "application/json" }, signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return null;
    const events = backupEvents(await response.json()).filter((e) => e.event.date?.startsWith(day));
    if (!events.length) return null;
    const board = boardFromEvents(events, BACKUP_SOURCE);
    last = { date, at: Date.now(), board };
    return board;
  } catch {
    return null;
  }
}
