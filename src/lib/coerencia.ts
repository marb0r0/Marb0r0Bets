/** Duas apostas no mesmo jogo não se podem contradizer: tem de haver um resultado final em que acertem as duas. */
import { resolveBinaryMarketOutcome } from "./calibration.ts";

const MORE = 7;
/** Duas apostas com nomes diferentes que daqui para a frente ganham e perdem sempre juntas. */
export function sameBet(a: string, b: string, now: readonly [number, number] = [0, 0]): boolean {
  for (let h = now[0]; h <= now[0] + MORE; h++) for (let g = now[1]; g <= now[1] + MORE; g++) { const x = resolveBinaryMarketOutcome(a, h, g); if (x === null || x !== resolveBinaryMarketOutcome(b, h, g)) return false; }
  return true;
}
/** `now`: o marcador de agora; o resultado final só pode ser igual ou maior. */
export function canBoth(a: string, b: string, now: readonly [number, number] = [0, 0]): boolean {
  for (let h = now[0]; h <= now[0] + MORE; h++) for (let g = now[1]; g <= now[1] + MORE; g++) if (resolveBinaryMarketOutcome(a, h, g) !== false && resolveBinaryMarketOutcome(b, h, g) !== false) return true;
  return false;
}
