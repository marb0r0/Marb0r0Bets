import type { MatchView } from "./football.ts";

/** Estado ao vivo de um jogo, vindo da SportScore (gratuita, com ligação visível para a fonte). */
export const LIVE_SOURCE = { name: "SportScore", url: "https://sportscore.com/" };

export type LiveState = {
  /** Número do jogo na fonte, para pedir o detalhe. */
  fonte: string;
  fase: "pre" | "in" | "post";
  detalhe: string;
  golos: [number, number] | null;
  /** Hora de início segundo a fonte ao vivo, que corrige horários errados. */
  inicio: string;
};
/** Resultados já fechados, guardados até a fonte principal os publicar. */
export type FinalsFile = {
  em: string; credito: string;
  /** Nome de cada campeonato na fonte ao vivo, aprendido com os jogos já encontrados. */
  ligas: Record<string, string>;
  jogos: Record<string, { inicio: string; golos: [number, number]; fonte: string }>;
};

export const WAITING = "À espera do resultado";
/** Janela em que um jogo sem resultado pode estar a decorrer. */
export const LIVE_WINDOW_MS = 4 * 3_600_000;

type Followed = { phase: "pre" | "in" | "post"; kickoff: string; homeScore: number | null; detail: string };
/** Jogos a seguir de perto: a decorrer, a começar, ou acabados sem resultado. */
export function needsLive(match: Followed, now: number): boolean {
  if (match.phase === "in") return true;
  const since = now - Date.parse(match.kickoff);
  if (match.phase === "pre") return since > -60_000 && since < LIVE_WINDOW_MS;
  return match.homeScore === null && match.detail === WAITING;
}

/** Jogos em que a ESPN não chega: campeonato em falha, hora passada sem começar, ou parado há horas. */
export function needsLiveCover(match: Followed, now: number, failing: boolean): boolean {
  const since = now - Date.parse(match.kickoff);
  if (!(since > 0) || since > 2 * 86_400_000) return false;
  if (match.phase === "in") return failing || since > 3 * 3_600_000;
  if (match.phase === "pre") return failing || since > 12 * 60_000;
  return match.homeScore === null && match.detail === "Sem resultado";
}
/** Passa um jogo do quadro para o estado atual, guardando o ponto de partida da previsão ao vivo. */
export function applyLive(match: MatchView, state: LiveState): MatchView {
  const started = state.fase === "in";
  return {
    ...match, phase: state.fase, detail: state.detalhe, aoVivo: state.fonte,
    homeScore: state.golos?.[0] ?? null, awayScore: state.golos?.[1] ?? null,
    ...(started && match.phase === "pre" ? { odds: null, marketTotal: null, consensus: null, preMatch: match.preMatch ?? (match.odds ? { odds: match.odds, total: match.marketTotal ?? null } : null) } : {}),
  };
}

/** Um jogo que chegou igual ao que já cá estava fica o mesmo objeto: o cartão dele não se volta a desenhar. */
export function keepSame(incoming: MatchView[], current: MatchView[]): MatchView[] {
  const known = new Map(current.map((m) => [m.id, m]));
  const next = incoming.map((m) => {
    const old = known.get(m.id);
    if (!old || old === m) return m;
    if (old.phase !== m.phase || old.detail !== m.detail || old.homeScore !== m.homeScore || old.awayScore !== m.awayScore) return m;
    return JSON.stringify(old) === JSON.stringify(m) ? old : m;
  });
  return next.length === current.length && next.every((m, i) => m === current[i]) ? current : next;
}

/**
 * O quadro completo chega com atraso (há cópias pelo caminho). Um jogo atualizado depois de ele ser feito
 * fica com o estado mais novo, para o resultado nunca andar para trás nem repetir o aviso de golo.
 */
export function keepFresher(incoming: MatchView[], current: MatchView[], updatedAt: Readonly<Record<string, number>>, boardAt: number): MatchView[] {
  if (!Number.isFinite(boardAt)) return incoming;
  const known = new Map(current.map((m) => [m.id, m]));
  return incoming.map((m) => {
    const old = known.get(m.id);
    return old && (updatedAt[m.id] ?? 0) > boardAt ? old : m;
  });
}
