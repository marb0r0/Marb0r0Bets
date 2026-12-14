/**
 * Side-effects de um tick do scanner / feed refresh.
 * Mantém closing coverage e CLV local em sincronia.
 */

import { runClosingCaptureTick, type MatchOddsLike } from "./closing-line.ts";
import { loadBankrollBets } from "./bankroll.ts";
import { loadTipJournal } from "./tip-journal.ts";
import { persistLocalClvToLedger } from "./bet-ledger-clv.ts";
import type { BetStorage } from "./bet-ledger.ts";

export type ScannerTickReport = {
  closingFromWindow: number;
  closingFromTips: number;
  closingAlreadyHad: number;
  closingMissingOdds: number;
  clvPersisted: number;
  openMatchIds: string[];
};

export interface SimpleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * Recolhe matchIds com tips/bets abertas para priorizar captura de closing.
 */
export function collectOpenMatchIds(storage: SimpleStorage): string[] {
  const ids = new Set<string>();
  try {
    for (const b of loadBankrollBets(storage)) {
      if (b.status === "open" && b.matchId) ids.add(b.matchId);
    }
  } catch {
    /* */
  }
  try {
    for (const t of loadTipJournal(storage)) {
      if ((!t.outcome || t.outcome === "pending") && t.matchId) ids.add(t.matchId);
    }
  } catch {
    /* */
  }
  return [...ids];
}

/**
 * Um tick: captura closing (janela + tips abertas) e persiste CLV no ledger.
 * Seguro para chamar em cada refresh do board.
 */
export function runScannerSideEffects(
  storage: SimpleStorage & BetStorage,
  matches: MatchOddsLike[],
  opts?: { minutesBeforeKickoff?: number; now?: number }
): ScannerTickReport {
  const openMatchIds = collectOpenMatchIds(storage);
  const closing = runClosingCaptureTick(storage, matches, openMatchIds, opts);
  let clvPersisted = 0;
  try {
    clvPersisted = persistLocalClvToLedger(storage);
  } catch {
    clvPersisted = 0;
  }
  return {
    closingFromWindow: closing.fromWindow,
    closingFromTips: closing.fromTips.captured,
    closingAlreadyHad: closing.fromTips.alreadyHad,
    closingMissingOdds: closing.fromTips.missingOdds,
    clvPersisted,
    openMatchIds,
  };
}
