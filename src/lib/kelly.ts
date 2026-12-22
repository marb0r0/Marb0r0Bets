/**
 * Kelly com incerteza.
 *
 * O Kelly normal trata a probabilidade como certa e aposta demais quando ela é só uma estimativa.
 * Com erro-padrão s, a fração certa é multiplicada por v² / (v² + odd²·s²), em que v é o valor esperado
 * (Baker e McHale, 2013). Pouca amostra dá s grande e stake pequena; sem amostra não há stake.
 */
const SHARE = 0.25;
/** Erro que fica mesmo com muita amostra: a diferença típica entre a previsão e a odd de fecho. */
const FLOOR_ERROR = 0.015;
/** Quantos jogos de uma equipa valem o que o mercado já sabia antes deles. */
const PRIOR_MATCHES = 30;

export function probabilityError(probability: number, matches: number): number {
  if (!(matches > 0)) return Infinity;
  const p = Math.min(0.99, Math.max(0.01, probability));
  return Math.sqrt((p * (1 - p)) / (matches + PRIOR_MATCHES) / 2 + FLOOR_ERROR ** 2);
}

/** Quanto da stake sobra depois de contar com o erro da probabilidade (0 a 1). */
export function uncertaintyShrink(probability: number, odds: number, error: number): number {
  const value = probability * odds - 1;
  if (!(value > 0) || !Number.isFinite(error) || error < 0) return 0;
  return value ** 2 / (value ** 2 + (odds * error) ** 2);
}

export function quarterKelly(
  probability: number,
  odds: number,
  options: { matches?: number; error?: number; cap?: number } = {},
): number {
  if (!(probability > 0 && probability < 1) || !(odds > 1) || !Number.isFinite(odds)) return 0;
  const full = (probability * odds - 1) / (odds - 1);
  if (!(full > 0)) return 0;
  const error = options.error ?? probabilityError(probability, options.matches ?? 0);
  return Math.min(options.cap ?? 0.05, full * SHARE * uncertaintyShrink(probability, odds, error));
}

/** Jogos da equipa com menos histórico: é ela que limita a confiança. Sem essa conta, estima pela liga (20 equipas). */
export function teamSample(match: { historicalMatches: number; historicalHomeMatches?: number; historicalAwayMatches?: number }): number {
  const byLeague = Math.floor(Math.max(0, match.historicalMatches) / 10);
  return Math.min(match.historicalHomeMatches ?? byLeague, match.historicalAwayMatches ?? byLeague);
}
