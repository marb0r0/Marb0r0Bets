/** O que a medição das apostas ao vivo permite enviar em cada altura do jogo. */
export type MeasureCell = { n: number; previsto: number; certo: number };
/** Chaves: `altura|tipo` para a primeira escolha de cada momento, `tudo|altura|tipo` para todas as possíveis. */
export type LiveMeasure = { em: string; jogos: Record<string, number>; desportos: Record<string, Record<string, MeasureCell>> };

/** Altura do jogo: em minutos no futebol, em percentagem jogada nos outros. */
export function bucketOf(sport: string, at: number): string {
  const edges = sport === "football" ? [25, 40, 50, 60, 70] : [40, 60];
  return String(edges.filter((e) => at >= e).length);
}
export const BUCKET_NAMES: Record<string, readonly string[]> = {
  football: ["Até aos 25'", "25' a 40'", "Intervalo", "50' a 60'", "60' a 70'", "Depois dos 70'"],
  outras: ["Início", "A meio", "Perto do fim"],
};
const MIN_CASES = 150, MAX_GAP = 0.025;
const cellOf = (file: LiveMeasure | null, league: string, key: string): MeasureCell | undefined => {
  const own = file?.desportos && Object.prototype.hasOwnProperty.call(file.desportos, league) ? file.desportos[league] : undefined;
  return own && Object.prototype.hasOwnProperty.call(own, key) ? own[key] : undefined;
};
/**
 * Um tipo que prometeu mais do que cumpriu nessa altura do jogo não se envia. No futebol, sem medição vale o que já se
 * sabe do intervalo; nos outros desportos só se envia o que já foi medido.
 */
export function allowed(file: LiveMeasure | null, league: string, at: number, group: string): boolean {
  const key = `${bucketOf(league, at)}|${group}`, cell = cellOf(file, league, `tudo|${key}`), first = cellOf(file, league, key);
  if (!cell || cell.n < MIN_CASES) return league === "football";
  // Conta o tipo no geral e também só quando foi a primeira escolha, que é como se envia.
  return kept(cell) && (!first || (first.n < MIN_CASES ? !clearlyWorse(first) : kept(first)));
}
/** Com poucos casos só conta uma falha grande demais para ser azar. */
const clearlyWorse = (c: MeasureCell): boolean => c.n >= 40 && c.previsto - c.certo > 2.2 * Math.sqrt((c.previsto * (1 - c.previsto)) / c.n);
function kept(cell: MeasureCell): boolean {
  const noise = 1.3 * Math.sqrt((cell.previsto * (1 - cell.previsto)) / cell.n);
  return cell.previsto - cell.certo <= Math.max(MAX_GAP, Math.min(0.04, noise));
}
export const isMeasured = (file: LiveMeasure | null, league: string): boolean => Boolean(file?.desportos && Object.prototype.hasOwnProperty.call(file.desportos, league) && Object.values(file.desportos[league]).some((c) => c.n >= MIN_CASES));
/** Quanto esse tipo acertou acima do previsto nessa altura do jogo; zero sem casos que cheguem. */
export function edgeOf(file: LiveMeasure | null, league: string, at: number, group: string): number {
  const cell = cellOf(file, league, `tudo|${bucketOf(league, at)}|${group}`);
  return cell && cell.n >= MIN_CASES ? cell.certo - cell.previsto : 0;
}
