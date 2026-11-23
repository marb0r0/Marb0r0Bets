/** Side-effects extraídos do DecisionScanner (notificações + closing). */

import { notifyActionableTips, notifyStrongConsensus } from "./app-notifications";
import { captureClosingFromMatches } from "./closing-line";

export function runScannerClosingTick(
  storage: Storage | null | undefined,
  matches: Array<{
    id: string;
    phase?: string;
    kickoff?: string;
    odds?: { home: number; draw: number; away: number } | null;
  }>
): number {
  if (!storage || !matches?.length) return 0;
  try {
    return captureClosingFromMatches(storage, matches, { minutesBeforeKickoff: 20 });
  } catch {
    return 0;
  }
}

export function notifyScannerActionable(
  storage: Storage | null | undefined,
  tips: Array<{
    match: string;
    selection: string;
    grade: string;
    odds: number;
    matchId: string;
    market: string;
  }>
): number {
  if (!storage) return 0;
  try {
    return notifyActionableTips(tips, storage);
  } catch {
    return 0;
  }
}

export function notifyScannerStrongConsensus(
  storage: Storage | null | undefined,
  items: Array<{ match: string; selection: string; consensusPct: number; matchId: string }>
): number {
  if (!storage) return 0;
  try {
    return notifyStrongConsensus(
      items.filter((i) => i.consensusPct >= 0.75),
      storage
    );
  } catch {
    return 0;
  }
}
