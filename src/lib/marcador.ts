/** Avisos de golos e pontos: o que mudou no marcador, dito como se diz em cada desporto. */
import type { AnySport } from "./multi-sport-types.ts";
import { gameUrl } from "./partilha.ts";

export type ScoreSide = { name: string; logo: string | null; score: number };
export type ScoreAlert = { id: string; matchId: string; sport: AnySport; league: string; when: string; home: ScoreSide; away: ScoreSide; side: "home" | "away"; title: string; /** Quem marcou passou para a frente. */ lead: boolean; start?: string; /** O jogo acabou. */ fim?: true; /** Não é o marcador que mudou: é uma aposta que ficou decidida. */ aposta?: { titulo: string; ganha: boolean }; /** Expulsão: `side` é a equipa que ficou com menos um. */ vermelho?: true };
export type ScoreNow = Omit<ScoreAlert, "id" | "side" | "title" | "lead" | "fim" | "aposta" | "vermelho">;

const GOALS = new Set<AnySport>(["football", "hockey", "handball", "futsal", "lacrosse"]);
export const isGoalSport = (sport: AnySport): boolean => GOALS.has(sport);
/** Desportos em que se marca a toda a hora: aí só interessa quando muda quem vai à frente. */
const BUSY = new Set<AnySport>(["basketball", "handball", "lacrosse", "australian-football"]);
/** Nestes o marcador conta sets ganhos. */
const SETS = new Set<AnySport>(["tennis", "volleyball"]);
export const isBusySport = (sport: AnySport): boolean => BUSY.has(sport);
export const worthNotifying = (alert: Pick<ScoreAlert, "sport" | "lead">): boolean => !BUSY.has(alert.sport) || alert.lead;
export const scoreUrl = (alert: Pick<ScoreAlert, "sport" | "matchId" | "start">): string =>
  alert.sport === "football" ? gameUrl({ id: alert.matchId, kickoff: alert.start ?? "" }, "") : "/?pagina=modalidades";
/** "Golo", "Touchdown", "+3 pontos". */
export function scoreTitle(sport: AnySport, delta: number): string {
  if (SETS.has(sport)) return delta === 1 ? "Set ganho" : `${delta} sets ganhos`;
  if (sport === "cs2") return delta === 1 ? "Mapa ganho" : `${delta} mapas ganhos`;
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
/** O aviso em duas linhas, igual na app aberta e com ela fechada. */
export function scoreText(alert: ScoreAlert): { title: string; body: string } {
  const { home, away } = alert, team = alert[alert.side], title = `${home.name} ${home.score}–${away.score} ${away.name}`;
  if (alert.aposta) return { title: `${alert.aposta.ganha ? "✅ Aposta ganha" : "❌ Aposta perdida"}: ${alert.aposta.titulo}`, body: `${title}. ${alert.league}` };
  if (alert.vermelho) return { title, body: `🟥 Expulsão, ${team.name}${alert.when ? ` (${alert.when})` : ""}` };
  if (alert.fim) return { title, body: `Terminou. ${home.score === away.score ? "Empate" : `${team.name} venceu`}. ${alert.league}` };
  return { title, body: `${alert.lead && !isGoalSport(alert.sport) && !SETS.has(alert.sport) ? `${team.name} passou para a frente` : `${alert.title}, ${team.name}`}${alert.when ? ` (${alert.when})` : ""}` };
}
/** O marcador de um jogo ocupa um lugar; cada aposta decidida tem o seu. */
export const alertSlot = (a: Pick<ScoreAlert, "id" | "matchId" | "aposta" | "vermelho">): string => (a.aposta || a.vermelho ? a.id : a.matchId);
/** Num jogo de muitos pontos o aviso novo toma o lugar do anterior, em vez de encher o ecrã. */
export const addAlert = (list: ScoreAlert[], next: ScoreAlert): ScoreAlert[] => [...list.filter((a) => alertSlot(a) !== alertSlot(next)), next].slice(-3);
