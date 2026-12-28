/** Percentagem para mostrar. Enquanto o jogo não acaba nada é certo: nunca 0% nem 100%. */
export const percentText = (p: number): string => (p >= 0.995 ? ">99%" : p < 0.005 ? "<1%" : `${Math.round(p * 100)}%`);
/** Adiado, cancelado ou abandonado: não é um jogo terminado. */
export const calledOff = (detail: string | null | undefined): boolean => /postp|cancel|canc\b|cancelad|aband|adiad|suspens/i.test(detail ?? "");
/** Mercados que quase ninguém procura e que não medimos: só servem quando não há mais nada para dizer. */
export const sideMarket = (o: { category?: string; market?: string }): boolean => /cant|cart|remate|jogador/i.test(`${o.category ?? ""} ${o.market ?? ""}`);

/** A hora passou há mais de 15 minutos e ninguém deu o jogo como começado: não é um "próximo jogo". */
export const overdue = (game: { phase: string; kickoff: string }, now: number): boolean => game.phase === "pre" && now - Date.parse(game.kickoff) > 15 * 60_000;
