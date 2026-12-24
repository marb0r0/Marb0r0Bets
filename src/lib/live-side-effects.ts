/** Side-effects leves para o ciclo live / board refresh. */

import { captureClosingFromMatches } from "./closing-line.ts";
import { getNotifyCategoryPrefs, sendLocalNotification } from "./app-notifications.ts";

export type LiveMatchLike = {
  id: string;
  phase?: string;
  kickoff?: string;
  odds?: { home: number; draw: number; away: number } | null;
  home?: string;
  away?: string;
};

/**
 * Grava closing odds para jogos a entrar em live ou perto do kickoff.
 * Seguro chamar em cada tick do board.
 */
export function runClosingCaptureTick(
  storage: Storage | null | undefined,
  matches: LiveMatchLike[],
  opts?: { minutesBeforeKickoff?: number }
): number {
  if (!storage || !matches?.length) return 0;
  try {
    return captureClosingFromMatches(storage, matches, opts);
  } catch {
    return 0;
  }
}

/**
 * Notifica golo se o utilizador tiver alertas ativos (dedup por score).
 */
export function notifyGoalEvent(
  storage: Storage | null | undefined,
  event: { matchId: string; match: string; team: string; score: string }
): boolean {
  if (!storage || !getNotifyCategoryPrefs(storage as Storage).live) return false;
  try {
    return sendLocalNotification({
      title: `Golo · ${event.team}`,
      body: `${event.match} · ${event.score}`,
      tag: `goal-${event.matchId}-${event.score}`,
      dedupKey: `goal:${event.matchId}:${event.score}`,
      storage,
    });
  } catch {
    return false;
  }
}
