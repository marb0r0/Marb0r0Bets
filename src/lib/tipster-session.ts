/** KPIs de sessão tipster */

import { loadDiscipline, isPaused } from "./tipster-rules.ts";
import { loadTipJournal, buildWeeklyReview } from "./tip-journal.ts";

export interface SimpleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type TipsterSessionKpis = {
  tipsToday: number;
  maxTipsPerDay: number;
  remainingSlots: number;
  paused: boolean;
  pauseReason: string | null;
  consecutiveLosses: number;
  weekHitRate: number | null;
  weekClv: number | null;
  weekSettled: number;
  pendingTips: number;
  consensusCoverage: number;
  consensusGames: number;
};

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function buildSessionKpis(
  storage: SimpleStorage,
  opts: {
    maxTipsPerDay?: number;
    consensusMap?: Record<string, number>;
    preMatchCount?: number;
  } = {}
): TipsterSessionKpis {
  const maxTips = opts.maxTipsPerDay ?? 3;
  const discipline = loadDiscipline(storage);
  const tipsToday = discipline.dailyTips[todayKey()] ?? 0;
  const journal = loadTipJournal(storage);
  const week = buildWeeklyReview(journal);
  const pendingTips = journal.filter((e) => e.outcome === "pending").length;
  const consensusGames = opts.consensusMap ? Object.keys(opts.consensusMap).length : 0;
  const pre = opts.preMatchCount ?? consensusGames;
  const consensusCoverage = pre > 0 ? consensusGames / pre : 0;

  return {
    tipsToday,
    maxTipsPerDay: maxTips,
    remainingSlots: Math.max(0, maxTips - tipsToday),
    paused: isPaused(discipline),
    pauseReason: discipline.pauseReason,
    consecutiveLosses: discipline.consecutiveLosses,
    weekHitRate: week.hitRate,
    weekClv: week.avgClv,
    weekSettled: week.settled,
    pendingTips,
    consensusCoverage,
    consensusGames,
  };
}

export function formatSessionLine(k: TipsterSessionKpis): string {
  const parts = [
    `${k.tipsToday} de ${k.maxTipsPerDay} apostas hoje`,
    k.paused ? "em pausa" : null,
    k.weekSettled > 0 && k.weekHitRate !== null
      ? `${(k.weekHitRate * 100).toFixed(0)}% certas nesta semana (${k.weekSettled} decididas)`
      : null,
  ].filter(Boolean);
  return parts.join(", ");
}
