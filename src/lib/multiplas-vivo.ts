/** Acompanha cada perna das múltiplas com os jogos que o servidor já lê ao minuto. */
import { settlePick } from "./day-picks.ts";
import { settleSportPick, type SavedSportPick } from "./escolhas-modalidades.ts";
import type { MatchView } from "./football.ts";
import type { MultiSportEvent } from "./multi-sport-types.ts";
import { closeMulti, isOpenLeg, legKey, type Multi, type MultiLeg } from "./multiplas.ts";

const OFF = /postp|canc|aband|adiad|susp/i, EXTRA = /aet|pen|prolong/i;
export function followMultis(list: readonly Multi[], { matches, events = [], specials = [], now }: { matches: ReadonlyMap<string, MatchView>; events?: readonly MultiSportEvent[] | null; /** Cantos e jogadores já decididos. */ specials?: ReadonlyArray<{ matchId: string; market: string; title: string; won?: boolean; nula?: true; score?: string }>; now: number }): Multi[] {
  const special = new Map(specials.map((p) => [legKey(p), p])), byEvent = new Map((events ?? []).map((e) => [e.id, e]));
  const follow = (leg: MultiLeg): MultiLeg => {
    if (!isOpenLeg(leg)) return leg;
    const { ao: _ao, minuto: _minuto, ...rest } = leg, full = { ...rest, day: "", tier: "normais" as const, odds: 1 };
    const kept = (p: { won?: boolean; score?: string }): MultiLeg => ({ ...rest, ...(p.won === undefined ? {} : { won: p.won, score: p.score }) });
    if (leg.esp) { const p = special.get(legKey(leg)); return !p ? leg : p.nula ? { ...rest, nula: true } : p.won === undefined ? leg : { ...rest, won: p.won, ...(p.score ? { score: p.score } : {}) }; }
    if (leg.sport) {
      const e = byEvent.get(leg.matchId);
      if (!e) return leg;
      if (e.homeLogo || e.awayLogo) rest.logos = [e.homeLogo ?? null, e.awayLogo ?? null];
      const h = Number(e.homeScore), a = Number(e.awayScore);
      return { ...kept(settleSportPick({ ...full, sport: leg.sport, liga: "", selection: leg.selection ?? leg.title } as SavedSportPick, e)), ...(e.phase === "in" && Number.isFinite(h) && Number.isFinite(a) ? { ao: [h, a] as [number, number], minuto: e.detail } : {}) };
    }
    const m = matches.get(leg.matchId);
    if (!m) return leg;
    const logos: [string | null, string | null] = [m.homeTeam?.logo ?? null, m.awayTeam?.logo ?? null], done = kept(settlePick(full, m));
    if (m.phase === "post" && done.won === undefined && OFF.test(m.detail)) return { ...rest, logos, nula: true };
    if (m.phase === "post" && done.won === undefined && EXTRA.test(m.detail)) return { ...rest, logos, incerta: true };
    return { ...done, logos, ...(m.phase === "in" && m.homeScore !== null && m.awayScore !== null ? { ao: [m.homeScore, m.awayScore] as [number, number], minuto: m.detail } : {}) };
  };
  // Depois de perdida, os jogos que faltam continuam a receber o resultado.
  return list.map((m) => (m.pernas.some(isOpenLeg) ? closeMulti({ ...m, pernas: m.pernas.map(follow) }, now) : m));
}
