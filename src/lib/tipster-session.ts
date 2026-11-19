/** KPIs de sessão tipster — leitura rápida no scanner / apostas */

import { loadDiscipline, isPaused, type DisciplineState } from "./tipster-rules.ts";
import { loadTipJournal, buildWeeklyReview, type TipJournalEntry } from "./tip-journal.ts";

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
    `Hoje ${k.tipsToday}/${k.maxTipsPerDay}`,
    k.paused ? "PAUSA" : `${k.remainingSlots} slots`,
    k.weekSettled > 0 && k.weekHitRate !== null
      ? `Semana ${(k.weekHitRate * 100).toFixed(0)}% (${k.weekSettled})`
      : null,
    k.weekClv !== null ? `CLV ${(k.weekClv * 100).toFixed(1)}%` : null,
    k.consensusGames > 0 ? `Consenso ${k.consensusGames}` : null,
  ].filter(Boolean);
  return parts.join(" · ");
}
