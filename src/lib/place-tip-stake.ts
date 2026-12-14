/**
 * Colocação de tip com gates de exposição global + portefólio correlacionado.
 * Preferir este entry-point em vez de placeTipStake cru.
 */
import {
  placeTipStake as placeTipStakeCore,
  loadBankroll,
  loadBankrollBets,
  type PlaceTipStakeInput,
  type PlaceTipStakeResult,
  type SimpleStorage,
} from "./bankroll.ts";
import type { TipsterConfig } from "./tipster-engine.ts";
import { TIPSTER_STRICT } from "./tipster-engine.ts";
import { evaluatePortfolioRisk } from "./portfolio-risk.ts";

export type { PlaceTipStakeInput, PlaceTipStakeResult };

export function placeTipStakeWithPortfolio(
  storage: SimpleStorage,
  input: PlaceTipStakeInput,
  config: TipsterConfig = TIPSTER_STRICT
): PlaceTipStakeResult {
  const snap = loadBankroll(storage);
  const openBets = loadBankrollBets(storage);
  const portfolio = evaluatePortfolioRisk({
    bankroll: snap.bankroll,
    desiredStakePct: input.stakePct,
    league: input.league,
    kickoff: input.kickoff,
    openBets,
    tipster: config,
  });
  if (!portfolio.allowed) {
    return {
      ok: false,
      message: portfolio.cautions[0] ?? "Bloqueado por limites de portefólio (liga/hora/correlação).",
    };
  }
  return placeTipStakeCore(
    storage,
    { ...input, stakePct: portfolio.adjustedStakePct },
    config
  );
}
