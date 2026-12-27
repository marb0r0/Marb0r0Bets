/**
 * O que os resultados reais das apostas já enviadas mandam corrigir. Serve para o ao vivo e para o antes do jogo.
 * Com poucas apostas a correção é pequena; só cresce se a falha se repetir. Nunca sobe uma percentagem.
 */
export type Settled = { probability: number; won?: boolean; market: string };
/** Até aqui, as apostas ao vivo passam por regras mais apertadas. */
export const TRIAL_CASES = 100;
const MAX_CUT = 0.12;

/** Quantos pontos tirar à hipótese: o que falhou a mais, encolhido por `weight` apostas imaginárias que acertaram o previsto. */
export function cutOf(rows: readonly Settled[], weight: number): number {
  const done = rows.filter((r) => r.won !== undefined);
  if (!done.length) return 0;
  const miss = done.reduce((sum, r) => sum + r.probability - (r.won ? 1 : 0), 0);
  return Math.min(MAX_CUT, Math.max(0, miss / (done.length + weight)));
}
export type Experience = { n: number; /** Ainda em prova: menos apostas e mais exigência. */ trial: boolean; /** Peso da casa nas contas ao vivo. */ casa?: number; cut: (group: string) => number };
/** `groupOf` junta apostas parecidas, para um tipo pagar pelas suas próprias falhas. */
export function experienceOf<T extends Settled>(rows: readonly T[], groupOf: (row: T) => string): Experience {
  const done = rows.filter((r) => r.won !== undefined), groups = new Map<string, T[]>();
  for (const row of done) groups.set(groupOf(row), [...(groups.get(groupOf(row)) ?? []), row]);
  const all = cutOf(done, 30);
  return { n: done.length, trial: done.length < TRIAL_CASES, casa: bookWeight(done), cut: (group) => Math.min(MAX_CUT, Math.max(all / 2, cutOf(groups.get(group) ?? [], 20))) };
}

const BOOK_CASES = 60;
/**
 * Quanto pesar a casa ao vivo, nos jogos em que se conhece o preço dela. Começa em zero: só passa a metade quando, nas
 * apostas já decididas, a média das duas contas tiver errado menos do que a nossa sozinha, e não por acaso.
 */
export function bookWeight(rows: ReadonlyArray<Settled & { mercado?: number; /** A nossa conta antes de a juntar à da casa. */ nossa?: number }>): number {
  const loss = (p: number, hit: boolean) => -Math.log(Math.min(0.99, Math.max(0.01, hit ? p : 1 - p)));
  const gains = rows.flatMap((r) => (r.won === undefined || !r.mercado ? [] : [loss(r.nossa ?? r.probability, r.won) - loss(((r.nossa ?? r.probability) + r.mercado) / 2, r.won)]));
  if (gains.length < BOOK_CASES) return 0;
  const mean = gains.reduce((s, g) => s + g, 0) / gains.length, error = Math.sqrt(gains.reduce((s, g) => s + (g - mean) ** 2, 0) / (gains.length - 1) / gains.length);
  return mean > 1.64 * error ? 0.5 : 0;
}

/** Tipos de aposta de antes do jogo que falharam tanto que já não parece azar: ficam de fora até o registo melhorar. */
export function suspended(rows: readonly Settled[]): Set<string> {
  const groups = new Map<string, Settled[]>();
  for (const row of rows) if (row.won !== undefined) groups.set(row.market, [...(groups.get(row.market) ?? []), row]);
  return new Set([...groups].flatMap(([market, list]) => {
    const miss = list.reduce((sum, r) => sum + r.probability - (r.won ? 1 : 0), 0), spread = Math.sqrt(list.reduce((sum, r) => sum + r.probability * (1 - r.probability), 0));
    return list.length >= 10 && miss > 1.6 * spread ? [market] : [];
  }));
}
/** Corte por tipo de aposta, para as escolhas de antes do jogo. */
export function marketCuts(rows: readonly Settled[]): Map<string, number> {
  const groups = new Map<string, Settled[]>();
  for (const row of rows) groups.set(row.market, [...(groups.get(row.market) ?? []), row]);
  return new Map([...groups].flatMap(([market, list]) => { const cut = cutOf(list, 20); return cut >= 0.01 ? [[market, cut] as const] : []; }));
}
