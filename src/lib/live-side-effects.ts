/** Side-effects leves para o ciclo live / board refresh. */

import { captureClosingFromMatches } from "./closing-line.ts";
import { getNotifyCategoryPrefs, sendLocalNotification } from "./app-notifications.ts";
import { isGoalSport, scoreUrl, worthNotifying, type ScoreAlert } from "./marcador.ts";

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

/** Aviso do telemóvel ou do computador quando muda o marcador. O mesmo jogo ocupa sempre o mesmo aviso. */
export function notifyScoreEvent(storage: Storage | null | undefined, alert: ScoreAlert): boolean {
  if (!storage || !worthNotifying(alert) || !getNotifyCategoryPrefs(storage).live) return false;
  const { home, away } = alert, team = alert[alert.side];
  try {
    return sendLocalNotification({
      title: `${home.name} ${home.score}–${away.score} ${away.name}`,
      body: `${alert.lead && !isGoalSport(alert.sport) ? `${team.name} passou para a frente` : `${alert.title}, ${team.name}`}${alert.when ? ` (${alert.when})` : ""}`,
      tag: `marcador-${alert.sport}-${alert.matchId}`,
      dedupKey: `marcador:${alert.id}`,
      icon: team.logo,
      url: alert.start ? scoreUrl(alert) : undefined,
      storage,
    });
  } catch {
    return false;
  }
}
