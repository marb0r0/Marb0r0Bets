/** Jogadores da NBA e da NHL durante o jogo: no fim de cada período, quanto falta a cada um. Só contas, sem rede. */
import { closed, ladder, note, PlayerModel, PLAYER_STATS, type BandId, type Cells, type PlayerFile, type Stat } from "./especiais.ts";
import type { QuarterGame } from "./ritmo-nba.ts";

export type LiveSport = "nba" | "nhl";
/** Fim do 1.º período, do 2.º e do 3.º. Na NHL o jogo tem três: só há duas pausas. */
export type Break = 0 | 1 | 2;
export const BREAKS: Record<LiveSport, readonly Break[]> = { nba: [0, 1, 2], nhl: [0, 1] };
/** Quanto pesa o que se esperava contra o que já fez hoje. */
export const HOLD: Record<LiveSport, readonly number[]> = { nba: [16, 5, 14, 9], nhl: [9] };
const START = 60, GAPS: Record<LiveSport, readonly [number, number]> = { nba: [10, 20], nhl: [2, 3] };
export const gapOf = (margin: number, sport: LiveSport = "nba"): 0 | 1 | 2 => (Math.abs(margin) < GAPS[sport][0] ? 0 : Math.abs(margin) < GAPS[sport][1] ? 1 : 2);
/** Parte do total já feita, peso do resultado desnivelado e folga, por número e por período. */
export type BreakModel = { /** Sem isto, é a NBA. */ desporto?: LiveSport; parte: Record<string, number>; folga: Record<string, number>; prova: Cells; jogos: number };
export const breakKey = (stat: number, at: Break, band: BandId, sport: LiveSport = "nba"): string => `${sport}v|${PLAYER_STATS[sport][stat].estat}|${at}|${band}`;
export function leftOver(stat: number, at: Break, mean: number, seen: number, margin: number, { parte, desporto = "nba" }: Pick<BreakModel, "parte" | "desporto">): number {
  const share = parte[`${stat}|${at}`] ?? (at + 1) / (desporto === "nba" ? 4 : 3), hold = HOLD[desporto][stat], pace = (hold + seen) / (hold + mean * share);
  return mean * (1 - share) * pace * (parte[`g|${stat}|${at}|${gapOf(margin, desporto)}`] ?? 1);
}
export type BreakBet = { stat: number; estat: Stat; meta: number; p: number; band: BandId; falta: number };
export function breakBets(stat: number, at: Break, mean: number, seen: number, margin: number, model: Pick<BreakModel, "parte" | "folga" | "desporto">): BreakBet[] {
  const list = PLAYER_STATS[model.desporto ?? "nba"];
  const falta = leftOver(stat, at, mean, seen, margin, model), more = list[stat].metas.filter((m) => m > seen).map((m) => m - seen);
  return ladder(falta, model.folga[`${stat}|${at}`] ?? 1.5, more).map((x) => ({ stat, estat: list[stat].estat, meta: seen + x.meta, p: x.p, band: x.band, falta }));
}
/** Pela ordem dos jogos: mede cada previsão antes de aprender com o jogo. */
export function learnBreaks(file: PlayerFile, quarters: Readonly<Record<string, QuarterGame>>, desporto: LiveSport = "nba"): BreakModel {
  const players = new PlayerModel(desporto), cells: Cells = {}, share = new Map<string, [number, number]>(), gap = new Map<string, [number, number]>();
  const add = (map: Map<string, [number, number]>, key: string, x: number, y: number) => { const own = map.get(key) ?? [0, 0]; map.set(key, [own[0] + x, own[1] + y]); };
  const now = (): Pick<BreakModel, "parte" | "folga" | "desporto"> => ({
    desporto,
    parte: Object.fromEntries([...share].map(([k, [x, y]]) => [k, Number((k.startsWith("g|") ? (x + 150) / (y + 150) : x / Math.max(1, y)).toFixed(4))])),
    folga: Object.fromEntries([...gap].map(([k, [x, y]]) => [k, Number(Math.max(1, (x + 1.5 * 100) / (y + 100)).toFixed(3))])),
  });
  let jogos = 0;
  for (const [id, game] of Object.entries(file).sort((a, b) => a[1].at - b[1].at || a[0].localeCompare(b[0]))) {
    const q = quarters[id];
    if (q) {
      const model = now(), ready = jogos >= START;
      for (const [i, side] of game.lados.entries()) for (const [pid, , , minutes, v] of side.j) {
        const own = q.j[pid];
        if (!own || !(minutes > 0) || !players.steady(pid)) continue;
        PLAYER_STATS[desporto].forEach((_, s) => {
          const mean = players.mean(pid, s, game.lados[1 - i].eq);
          if (mean === null) return;
          for (const at of BREAKS[desporto]) {
            const seen = own[at][s], margin = q.m[at][0] - q.m[at][1];
            if (ready) {
              for (const b of breakBets(s, at, mean, seen, margin, model)) note(cells, breakKey(s, at, b.band, desporto), b.p, v[s] >= b.meta);
              const said = leftOver(s, at, mean, seen, margin, model), plain = leftOver(s, at, mean, seen, margin, { desporto, parte: { [`${s}|${at}`]: model.parte[`${s}|${at}`] } });
              add(gap, `${s}|${at}`, (v[s] - seen - said) ** 2, said);
              add(share, `g|${s}|${at}|${gapOf(margin, desporto)}`, v[s] - seen, plain);
            }
            add(share, `${s}|${at}`, seen, v[s]);
          }
        });
      }
      jogos += 1;
    }
    players.learn(id, game);
  }
  return { ...now(), prova: closed(cells), jogos };
}
