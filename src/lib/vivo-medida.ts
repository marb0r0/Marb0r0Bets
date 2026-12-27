/** O que a medição das apostas ao vivo permite enviar em cada altura do jogo. */
export type MeasureCell = { n: number; previsto: number; certo: number };
/** Chaves: `altura|tipo` para a primeira escolha de cada momento, `tudo|altura|tipo` para todas as possíveis. */
export type LiveMeasure = { em: string; jogos: Record<string, number>; desportos: Record<string, Record<string, MeasureCell>> };

/**
 * Provas em que a ESPN dá o marcador ao segundo e os pontos por período: são as que se podem medir e, medidas, receber
 * apostas ao vivo. `periodos` são partes iguais do jogo; `sets` diz quantos é preciso ganhar.
 */
export type LiveLeague = { slug: string; sport: "basketball" | "hockey" | "american-football" | "lacrosse" | "australian-football" | "rugby" | "baseball" | "tennis" | "volleyball"; path: string; periodos: number; meses: number; sets?: 2 | 3; extra?: string };
export const LIVE_LEAGUES: readonly LiveLeague[] = [
  { slug: "nba", sport: "basketball", path: "basketball/nba", periodos: 4, meses: 30 },
  { slug: "wnba", sport: "basketball", path: "basketball/wnba", periodos: 4, meses: 30 },
  { slug: "nhl", sport: "hockey", path: "hockey/nhl", periodos: 3, meses: 30 },
  { slug: "nfl", sport: "american-football", path: "football/nfl", periodos: 4, meses: 40 },
  { slug: "nba-development", sport: "basketball", path: "basketball/nba-development", periodos: 4, meses: 30 },
  { slug: "college-football", sport: "american-football", path: "football/college-football", periodos: 4, meses: 28, extra: "groups=80" },
  { slug: "mens-college-hockey", sport: "hockey", path: "hockey/mens-college-hockey", periodos: 3, meses: 28 },
  { slug: "atp", sport: "tennis", path: "tennis/atp", periodos: 0, meses: 14, sets: 2 },
  { slug: "wta", sport: "tennis", path: "tennis/wta", periodos: 0, meses: 14, sets: 2 },
  { slug: "womens-college-volleyball", sport: "volleyball", path: "volleyball/womens-college-volleyball", periodos: 0, meses: 16, sets: 3 },
  { slug: "mens-college-volleyball", sport: "volleyball", path: "volleyball/mens-college-volleyball", periodos: 0, meses: 16, sets: 3 },
  { slug: "270559", sport: "rugby", path: "rugby/270559", periodos: 2, meses: 40 },
  { slug: "267979", sport: "rugby", path: "rugby/267979", periodos: 2, meses: 40 },
  { slug: "270557", sport: "rugby", path: "rugby/270557", periodos: 2, meses: 40 },
  { slug: "271937", sport: "rugby", path: "rugby/271937", periodos: 2, meses: 40 },
  { slug: "272073", sport: "rugby", path: "rugby/272073", periodos: 2, meses: 40 },
  { slug: "242041", sport: "rugby", path: "rugby/242041", periodos: 2, meses: 40 },
  { slug: "nll", sport: "lacrosse", path: "lacrosse/nll", periodos: 4, meses: 26 },
  { slug: "afl", sport: "australian-football", path: "australian-football/afl", periodos: 4, meses: 40 },
  { slug: "mlb", sport: "baseball", path: "baseball/mlb", periodos: 9, meses: 20 },
];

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
/** Já há jogos que cheguem para se saber quanto acerta esse tipo nessa altura. */
export const isMeasuredCell = (file: LiveMeasure | null, league: string, at: number, group: string): boolean => (cellOf(file, league, `tudo|${bucketOf(league, at)}|${group}`)?.n ?? 0) >= MIN_CASES;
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
