/** Contas simples das apostas que a pessoa registou. */
import type { BetRecord } from "./bet-ledger.ts";
import { dayOf } from "./day-picks.ts";

export const betTitle = (b: Pick<BetRecord, "market" | "selection">): string => b.selection || b.market;
export const profitOf = (b: Pick<BetRecord, "status" | "stake" | "odds">): number => (b.status === "won" ? b.stake * (b.odds - 1) : b.status === "lost" ? -b.stake : 0);
const decidedAt = (b: BetRecord) => b.settledAt ?? b.kickoff;

export type Summary = { ganhas: number; perdidas: number; apostado: number; lucro: number; acerto: number | null; retorno: number | null };
export function summarise(bets: readonly BetRecord[], days: number, now: number): Summary {
  const list = bets.filter((b) => (b.status === "won" || b.status === "lost") && (!days || Date.parse(decidedAt(b)) >= now - days * 86_400_000));
  const ganhas = list.filter((b) => b.status === "won").length, apostado = list.reduce((s, b) => s + b.stake, 0), lucro = list.reduce((s, b) => s + profitOf(b), 0);
  return { ganhas, perdidas: list.length - ganhas, apostado, lucro, acerto: list.length ? ganhas / list.length : null, retorno: apostado ? lucro / apostado : null };
}
/** O que se foi ganhando ou perdendo, um ponto por dia. */
export function curve(bets: readonly BetRecord[]): Array<{ dia: string; total: number }> {
  const days = new Map<string, number>();
  for (const b of bets) if (b.status === "won" || b.status === "lost") { const day = dayOf(decidedAt(b)); days.set(day, (days.get(day) ?? 0) + profitOf(b)); }
  let total = 0;
  return [...days].sort((a, b) => a[0].localeCompare(b[0])).map(([dia, value]) => ({ dia, total: Number((total += value).toFixed(2)) }));
}
export type Day = { dia: string; apostas: BetRecord[]; lucro: number };
export function byDay(bets: readonly BetRecord[]): Day[] {
  const days = new Map<string, BetRecord[]>();
  for (const b of bets) { const day = dayOf(b.kickoff); days.set(day, [...(days.get(day) ?? []), b]); }
  return [...days].sort((a, b) => b[0].localeCompare(a[0])).map(([dia, list]) => ({ dia, apostas: list.sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff)), lucro: list.reduce((s, b) => s + profitOf(b), 0) }));
}
