/** O minuto de cada canto e de cada remate, tirado do relato do jogo. Serve para as apostas de cantos e remates ao vivo. */
export type Pace = {
  at: number; liga: string; casa: string; fora: string;
  /** Cada número é o minuto vezes dois, mais um se foi da equipa de fora. `null` quando o relato não bate certo com os totais do jogo. */
  cantos: number[] | null; remates: number[] | null; alvo: number[] | null;
};
export type PaceStat = "cantos" | "remates" | "alvo";
export type PaceFile = Record<string, Pace>;
type Play = { id?: string; type?: { type?: string }; period?: { number?: number }; clock?: { value?: number }; team?: { displayName?: string } };
type Raw = { commentary?: Array<{ play?: Play }>; boxscore?: { teams?: Array<{ homeAway?: string; statistics?: Array<{ name?: string; displayValue?: string }> }> } } | null;

const SHOT = /^(shot|attempt|goal|penalty)/, OWN = /own/, ON = /on-target|^goal|saved|scored/;
/** Minuto como aparece no marcador: os descontos contam no 45 e no 90. */
export function minuteOf(value: number, period: number): number {
  const m = Math.floor(value / 60) + 1;
  return period <= 1 ? Math.min(45, Math.max(1, m)) : Math.min(90, Math.max(46, m));
}
const NAME: Record<PaceStat, string> = { cantos: "wonCorners", remates: "totalShots", alvo: "shotsOnTarget" };
export function readPace(raw: unknown, game: { casa: string; fora: string; liga: string }, at: number): Pace | null {
  const data = raw as Raw, plays = new Map<string, Play>();
  for (const { play } of data?.commentary ?? []) if (play?.id && play.type?.type) plays.set(play.id, play);
  if (plays.size < 20) return null;
  const out: Record<PaceStat, number[]> = { cantos: [], remates: [], alvo: [] };
  for (const { type, period, clock, team } of plays.values()) {
    const kind = type!.type!, side = team?.displayName === game.casa ? 0 : team?.displayName === game.fora ? 1 : null;
    if (side === null || typeof clock?.value !== "number" || !(period?.number === 1 || period?.number === 2)) continue;
    const mark = minuteOf(clock.value, period.number) * 2 + side;
    if (kind === "corner-awarded") out.cantos.push(mark);
    else if (SHOT.test(kind) && !OWN.test(kind)) { out.remates.push(mark); if (ON.test(kind) && !/off-target|missed/.test(kind)) out.alvo.push(mark); }
  }
  const official = (stat: PaceStat, side: "home" | "away") => Number(data?.boxscore?.teams?.find((t) => t.homeAway === side)?.statistics?.find((s) => s.name === NAME[stat])?.displayValue ?? NaN);
  // Um relato incompleto ensinava o ritmo errado: só se aceita o que bate certo com os totais, com folga de um.
  const right = (stat: PaceStat) => { const seen = [0, 1].map((side) => out[stat].filter((v) => v % 2 === side).length); return Math.abs(seen[0] - official(stat, "home")) <= 1 && Math.abs(seen[1] - official(stat, "away")) <= 1 ? out[stat].sort((a, b) => a - b) : null; };
  const pace = { cantos: right("cantos"), remates: right("remates"), alvo: right("alvo") };
  return pace.cantos || pace.remates || pace.alvo ? { at, liga: game.liga, casa: game.casa, fora: game.fora, ...pace } : null;
}
/** Os nomes dos lances que vieram, para se perceber no registo o que não bateu certo. */
export const playKinds = (raw: unknown): string => [...new Set(((raw as Raw)?.commentary ?? []).map((c) => c.play?.type?.type ?? "-"))].join(",").slice(0, 400);
