import type { PreMatchMarketOpportunity } from "./agent-engine.ts";

/** Nome da aposta como se lê num boletim, sem abreviaturas. */
export const readableBet = (selection: string): string =>
  selection
    .replace(/ @ [\d.,]+$/, "")
    .replace(/ \+(\d+[.,]5) rem\. enquadrados$/, ": mais de $1 remates à baliza")
    .replace(/ \+(\d+[.,]5) remates( totais)?$/, ": mais de $1 remates")
    .replace(/ \+(\d+[.,]5) cantos$/, ": mais de $1 cantos")
    .replace(/ \+(\d+[.,]5) (?:cartões|amarelos)$/, ": mais de $1 cartões")
    .replace(/ vence por 2\+ \(1 golo devolve\)$/, " vence por 2 ou mais (por 1, devolvem o dinheiro)")
    .replace(/ \+1\.0 \(derrota por 1 devolve\)$/, " não perde por 2 ou mais (por 1, devolvem o dinheiro)")
    .replace(/ \(Empate devolve\)$/, " vence (empate devolve o dinheiro)")
    .replace(/ \(Sem empate\)$/, "")
    .replace(/ marca ≥1 golo$/, " marca pelo menos 1 golo")
    .replace(/ marca 2\+ golos$/, " marca 2 ou mais golos")
    .replace(/ mantém baliza inviolada$/, " não sofre golos")
    .replace(/ ou Empate$/, " ou empate");

export type BestBet = { opportunity: PreMatchMarketOpportunity; title: string; minOdds: number; pays: boolean | null };

/** Melhores apostas do estudo, sem repetir a que o cartão já mostra em “Mais seguro”. */
export function bestBets(opportunities: PreMatchMarketOpportunity[], shownLabel: string | null | undefined): BestBet[] {
  const same = (value: string) => value.toLocaleLowerCase("pt").replace(/ no jogo$/, "");
  return opportunities.flatMap((opportunity) => {
    const title = readableBet(opportunity.selection);
    if (!(opportunity.probability > 0) || (shownLabel && same(title) === same(shownLabel))) return [];
    const minOdds = opportunity.fairOdds ?? 1 / opportunity.probability;
    return [{ opportunity, title, minOdds, pays: opportunity.bookOdds === null ? null : opportunity.bookOdds > minOdds }];
  });
}
