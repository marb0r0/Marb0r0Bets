/** Leitura de um mês de resultados de uma liga num só pedido à ESPN. */
import { unplayedLabel } from "./football.ts";
import type { HistoricalMatchResult } from "./team-strength.ts";

export type MonthGame = HistoricalMatchResult & {
  id: string; homeId: string; awayId: string;
  golos: Array<[number, 0 | 1]>; vermelhos: Array<[number, 0 | 1]>; amarelos: Array<[number, 0 | 1]>;
  /** A fonte publicou os lances deste jogo: sem isto, zero cartões pode ser falta de dados. */
  lances: boolean;
  prolongamento?: true; jogadas: boolean;
};
export type MonthResult = { jogos: MonthGame[]; anulados: string[] };

type Side = { homeAway?: string; score?: string; team?: { id?: string; displayName?: string }; statistics?: Array<{ name?: string; displayValue?: string }> };
type Detail = { clock?: { value?: number }; team?: { id?: string }; scoringPlay?: boolean; redCard?: boolean; yellowCard?: boolean; type?: { text?: string }; shootout?: boolean; ownGoal?: boolean };
type Event = {
  id?: string; date?: string;
  status?: { type?: { name?: string; state?: string; completed?: boolean; detail?: string } };
  competitions?: Array<{ competitors?: Side[]; details?: Detail[]; playByPlayAvailable?: boolean }>;
};

const count = (side: Side, name: string): number | undefined => {
  const value = side.statistics?.find((s) => s.name === name)?.displayValue;
  return value !== undefined && /^\d{1,3}$/.test(value) ? Number(value) : undefined;
};

export function parseMonth(payload: unknown, leagueId: string): MonthResult {
  const out: MonthResult = { jogos: [], anulados: [] };
  for (const event of (payload as { events?: Event[] } | null)?.events ?? []) {
    const comp = event.competitions?.[0], status = event.status?.type;
    if (!event.id || !event.date || !comp) continue;
    if (unplayedLabel(status)) { out.anulados.push(event.id); continue; }
    if (status?.state !== "post") continue;
    const home = comp.competitors?.find((c) => c.homeAway === "home"), away = comp.competitors?.find((c) => c.homeAway === "away");
    const hg = Number(home?.score), ag = Number(away?.score);
    if (!home?.team?.displayName || !away?.team?.displayName || !home.team.id || !away.team.id) continue;
    if (!home.score || !away.score || !Number.isInteger(hg) || !Number.isInteger(ag)) continue;
    const events = (pick: (d: Detail) => boolean) => (comp.details ?? [])
      .filter((d) => pick(d) && !d.shootout && typeof d.clock?.value === "number")
      .map((d): [number, 0 | 1] => [Math.min(90, Math.ceil(d.clock!.value! / 60)), d.team?.id === home.team!.id ? 0 : 1]);
    const pair = (key: string, name: string) => {
      const h = count(home, name), a = count(away, name);
      return h !== undefined && a !== undefined && h + a > 0 ? { [`home${key}`]: h, [`away${key}`]: a } : {};
    };
    out.jogos.push({
      id: event.id, leagueId, kickoff: event.date, home: home.team.displayName, away: away.team.displayName,
      homeId: home.team.id, awayId: away.team.id, homeGoals: hg, awayGoals: ag,
      ...pair("ShotsOnTarget", "shotsOnTarget"), ...pair("TotalShots", "totalShots"), ...pair("Corners", "wonCorners"),
      golos: events((d) => d.scoringPlay === true), vermelhos: events((d) => d.redCard === true), amarelos: events((d) => d.yellowCard === true || /^yellow card$/i.test(d.type?.text ?? "")), lances: (comp.details ?? []).some((d) => d.yellowCard === true || d.redCard === true),
      ...(/AET|PEN|EXTRA|SHOOTOUT/.test(status.name ?? "") ? { prolongamento: true as const } : {}),
      jogadas: comp.playByPlayAvailable === true,
    });
  }
  return out;
}

/** Forma compacta do histórico: uma linha por jogo. */
export type HistoryRow = [kickoff: string, home: string, away: string, hg: number, ag: number, hs: number | null, as: number | null, ht: number | null, at: number | null, hc: number | null, ac: number | null];
export const packHistory = (g: HistoricalMatchResult): HistoryRow => [
  g.kickoff, g.home, g.away, g.homeGoals, g.awayGoals,
  g.homeShotsOnTarget ?? null, g.awayShotsOnTarget ?? null, g.homeTotalShots ?? null, g.awayTotalShots ?? null, g.homeCorners ?? null, g.awayCorners ?? null,
];
/** Zero para os dois lados quer dizer que a fonte não publicou os números. */
const given = (x: number | null, y: number | null): boolean => x !== null && y !== null && x + y > 0;
export function unpackHistory(leagueId: string, rows: HistoryRow[]): HistoricalMatchResult[] {
  return rows.map(([kickoff, home, away, homeGoals, awayGoals, hs, as, ht, at, hc, ac]) => ({
    leagueId, kickoff, home, away, homeGoals, awayGoals,
    ...(given(hs, as) ? { homeShotsOnTarget: hs!, awayShotsOnTarget: as! } : {}),
    ...(given(ht, at) ? { homeTotalShots: ht!, awayTotalShots: at! } : {}),
    ...(given(hc, ac) ? { homeCorners: hc!, awayCorners: ac! } : {}),
  }));
}
