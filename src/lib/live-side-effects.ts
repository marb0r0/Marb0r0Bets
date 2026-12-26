/** Side-effects leves para o ciclo live / board refresh. */

import { captureClosingFromMatches } from "./closing-line.ts";
import { sendLocalNotification } from "./app-notifications.ts";
import { scoreText, scoreUrl, worthNotifying, type ScoreAlert } from "./marcador.ts";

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
  if (!storage || (!alert.fim && !alert.aposta && !worthNotifying(alert))) return false;
  try {
    return sendLocalNotification({
      ...scoreText(alert),
      tag: alert.aposta ? alert.id : `marcador-${alert.sport}-${alert.matchId}`,
      dedupKey: `marcador:${alert.id}`,
      icon: alert.aposta ? null : alert[alert.side].logo,
      url: alert.start ? scoreUrl(alert) : undefined,
      storage,
    });
  } catch {
    return false;
  }
}
