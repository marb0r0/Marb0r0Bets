/** Quanto pôr em cada aposta, a partir da banca de cada um. Fração fixa e pequena: perder várias seguidas não estraga a banca. */
import { BANKROLL_KEY, getExposureStatus, type SimpleStorage } from "./bankroll.ts";
import { TIPSTER_STRICT } from "./tipster-engine.ts";

export type Bank = { banca: number; /** O que ainda cabe hoje. */ hoje: number; /** Razão para não apostar mais agora. */ parar: string | null };
/** `null` enquanto a pessoa não disser quanto tem. */
export function readBank(storage: SimpleStorage): Bank | null {
  try { if (!storage.getItem(BANKROLL_KEY)) return null; } catch { return null; }
  const s = getExposureStatus(storage, TIPSTER_STRICT), hoje = Math.min(s.dailyRemaining, s.weeklyRemaining, s.exposureRemaining);
  return { banca: s.bankroll, hoje: Math.max(0, hoje), parar: s.canBet ? null : s.message };
}

/** As mais prováveis levam mais; as arriscadas falham muito e levam pouco. */
export const shareOf = (probability: number): number => (probability >= 0.8 ? 0.015 : probability >= 0.625 ? 0.01 : 0.005);
/** Para baixo, em passos que as casas aceitam. */
export const roundStake = (value: number): number => { const step = value >= 20 ? 1 : value >= 5 ? 0.5 : 0.1; return Number((Math.floor(value / step + 1e-9) * step).toFixed(2)); };

export type StakeAdvice = { valor: number; /** Porque não se aposta. */ nao: "preco" | "limite" | "pequena" | null };
/** `casa` diz que a odd é mesmo a de uma casa. Sem ela o valor serve para quando a odd chegar à mínima. */
/** A odd chega à mínima que se vê no ecrã? Comparam-se as duas às centésimas, para o texto nunca contradizer os números. */
export const reaches = (odd: number, minimum: number): boolean => Math.round(odd * 100) >= Math.round(minimum * 100);
/** Abaixo disto a casa fica com tanto que quase ninguém ganha a longo prazo; entre isto e o mínimo a perda é pequena. */
export const CLOSE_PRICE = 0.97;
export type PriceState = "boa" | "perto" | "fraca";
/** O que vale a melhor odd das casas para esta hipótese. */
export const priceState = (odd: number, probability: number): PriceState => (reaches(odd, 1 / probability) ? "boa" : odd * probability >= CLOSE_PRICE ? "perto" : "fraca");
export function stakeFor(bet: { probability: number; odds: number; casa: boolean }, bank: Bank): StakeAdvice {
  if (!(bet.probability > 0 && bet.probability < 1)) return { valor: 0, nao: "preco" };
  if (bank.parar) return { valor: 0, nao: "limite" };
  const wanted = roundStake(bank.banca * shareOf(bet.probability)), valor = Math.min(wanted, roundStake(bank.hoje));
  // A odd de agora não paga o risco: o valor só serve se ela subir até à mínima.
  return valor >= 0.1 ? { valor, nao: bet.casa && !reaches(bet.odds, 1 / bet.probability) ? "preco" : null } : { valor: 0, nao: wanted >= 0.1 ? "limite" : "pequena" };
}
export const euros = (value: number): string => `${value.toFixed(Number.isInteger(value) ? 0 : 2).replace(".", ",")} €`;

type SlipLeg = { matchId: string; odds: number; probability?: number; oddsSource?: "book" | "fair" };
/** O valor para o boletim inteiro. Várias escolhas juntas são uma aposta só, com a hipótese de acertar em todas. */
export function slipStake(legs: readonly SlipLeg[], bank: Bank | null): StakeAdvice | null {
  if (!bank || !legs.length || legs.some((l) => !(l.probability && l.probability > 0 && l.probability < 1))) return null;
  const probability = legs.reduce((p, l) => p * l.probability!, 1), odds = legs.reduce((o, l) => o * l.odds, 1);
  // As odds justas são arredondadas às centésimas: a diferença não é falta de valor.
  return stakeFor({ probability, odds, casa: legs.every((l) => l.oddsSource === "book") }, bank);
}
