/** Avisos de golos e pontos: o que mudou no marcador, dito como se diz em cada desporto. */
import type { AnySport } from "../components/SportIcon.tsx";
import { gameUrl } from "./partilha.ts";

export type ScoreSide = { name: string; logo: string | null; score: number };
export type ScoreAlert = { id: string; matchId: string; sport: AnySport; league: string; when: string; home: ScoreSide; away: ScoreSide; side: "home" | "away"; title: string; /** Quem marcou passou para a frente. */ lead: boolean; start?: string };
export type ScoreNow = Omit<ScoreAlert, "id" | "side" | "title" | "lead">;

const GOALS = new Set<AnySport>(["football", "hockey", "handball", "futsal", "lacrosse"]);
export const isGoalSport = (sport: AnySport): boolean => GOALS.has(sport);
/** Desportos em que se marca a toda a hora: aí só interessa quando muda quem vai à frente. */
const BUSY = new Set<AnySport>(["basketball", "volleyball", "tennis"]);
export const isBusySport = (sport: AnySport): boolean => BUSY.has(sport);
export const worthNotifying = (alert: Pick<ScoreAlert, "sport" | "lead">): boolean => !BUSY.has(alert.sport) || alert.lead;
export const scoreUrl = (alert: Pick<ScoreAlert, "sport" | "matchId" | "start">): string =>
  alert.sport === "football" ? gameUrl({ id: alert.matchId, kickoff: alert.start ?? "" }, "") : "/?pagina=modalidades";
/** "Golo", "Touchdown", "+3 pontos". */
export function scoreTitle(sport: AnySport, delta: number): string {
  if (GOALS.has(sport)) return delta === 1 ? "Golo" : `${delta} golos`;
  if (sport === "american-football") return delta >= 6 && delta <= 8 ? "Touchdown" : delta === 3 ? "Pontapé certeiro" : `+${delta} pontos`;
  if (sport === "rugby") return delta === 5 || delta === 7 ? "Ensaio" : delta === 3 ? "Penalidade" : `+${delta} pontos`;
  if (sport === "baseball") return delta === 1 ? "Corrida" : `${delta} corridas`;
  return delta === 1 ? "+1 ponto" : `+${delta} pontos`;
}
/** Compara dois marcadores do mesmo jogo. `null` se ninguém marcou ou se o resultado foi corrigido para trás. */
export function scoreAlert(before: { home: number; away: number }, now: ScoreNow): ScoreAlert | null {
  const home = now.home.score - before.home, away = now.away.score - before.away;
  if (home < 0 || away < 0 || (home === 0 && away === 0)) return null;
  // Quando marcam os dois entre leituras, conta-se quem marcou mais.
  const side = home >= away ? "home" : "away";
  const gap = side === "home" ? now.home.score - now.away.score : now.away.score - now.home.score, had = side === "home" ? before.home - before.away : before.away - before.home;
  return { ...now, lead: gap > 0 && had <= 0, id: `${now.sport}:${now.matchId}:${now.home.score}:${now.away.score}`, side, title: scoreTitle(now.sport, Math.max(home, away)) };
}
/** Num jogo de muitos pontos o aviso novo toma o lugar do anterior, em vez de encher o ecrã. */
export const addAlert = (list: ScoreAlert[], next: ScoreAlert): ScoreAlert[] => [...list.filter((a) => a.matchId !== next.matchId), next].slice(-3);
