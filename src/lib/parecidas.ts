/** Como têm corrido as apostas parecidas: do mesmo tipo e com uma percentagem próxima. */
import { betKind, type SavedPick } from "./day-picks.ts";

const NEAR = 0.08, MIN = 5;
export type Similar = { won: number; done: number; /** Quando ainda há poucas do mesmo tipo, contam as da mesma percentagem. */ tipo: string | null };
export function similarBets(picks: readonly (SavedPick & { sport?: string })[], bet: { market: string; probability: number; sport?: string }): Similar | null {
  const own = bet.sport ?? "football", close = picks.filter((p) => p.won !== undefined && Math.abs(p.probability - bet.probability) <= NEAR && ((p.sport ?? "football") === "football") === (own === "football"));
  const kind = betKind(bet.market), same = close.filter((p) => betKind(p.market) === kind), list = same.length >= MIN ? same : close;
  return list.length >= MIN ? { won: list.filter((p) => p.won).length, done: list.length, tipo: list === same ? kind : null } : null;
}
export const similarText = (s: Similar): string => (s.tipo ? `Parecidas: ${s.won} certas em ${s.done}` : `Com esta percentagem: ${s.won} certas em ${s.done}`);
