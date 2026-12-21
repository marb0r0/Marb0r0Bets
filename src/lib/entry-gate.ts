import { sampleShrinkFactor } from "./forecast-metrics.ts";

// Single unified entry gate for actionable recommendations + bankroll ledger reconciliation.
// Enforces: >=30 league games, edge >=3 pp, EV >=2%, odd >1.40, valid market binding.

export const ENTRY_GATE_DEFAULTS = {
  minLeagueMatches: 30,
  minEdge: 0.03,
  minEv: 0.02,
  minOdds: 1.4,
  maxDivergence: 0.2,
  quarterKellyCap: 0.02,
} as const;

export interface EntryGateInput {
  leagueMatches: number;
  modelProb: number;
  fairMarketProb: number;
  odds: number | null | undefined;
  marketMatchesSelection?: boolean;
  isLiveStale?: boolean;
  isMultiSportLocked?: boolean;
  observationMode?: boolean;
  quarterKellyFraction?: number;
  /** Menor número de jogos históricos entre as duas equipas; quando indicado, encolhe a stake. */
  minTeamMatches?: number;
}

export interface EntryGateDecision {
  allowed: boolean;
  vetoReasons: string[];
  edge: number | null;
  ev: number | null;
  recommendedStakePct: number;
}

export function evaluateUnifiedEntryGate(input: EntryGateInput): EntryGateDecision {
  const vetoReasons: string[] = [];

  if (input.isMultiSportLocked) {
    vetoReasons.push("Modalidade bloqueada até validação walk-forward com n≥100 e superioridade ao mercado.");
  }
  if (input.observationMode) {
    vetoReasons.push("Modo só observação ativo por amostra curta ou cobertura de CLV insuficiente.");
  }
  if (input.isLiveStale) {
    vetoReasons.push("Dados live atrasados ou inconsistentes; sinal suspenso.");
  }
  if (input.marketMatchesSelection === false) {
    vetoReasons.push("Odd não corresponde ao mercado selecionado.");
  }

  const validOdds = typeof input.odds === "number" && Number.isFinite(input.odds) && input.odds > 1;
  if (!validOdds) {
    vetoReasons.push("Odd atual indisponível ou inválida.");
    return { allowed: false, vetoReasons, edge: null, ev: null, recommendedStakePct: 0 };
  }
  if ((input.odds as number) <= ENTRY_GATE_DEFAULTS.minOdds) {
    vetoReasons.push(`Odd ${(input.odds as number).toFixed(2)} abaixo ou igual ao mínimo operacional (1,40).`);
  }

  if (!Number.isFinite(input.leagueMatches) || input.leagueMatches < ENTRY_GATE_DEFAULTS.minLeagueMatches) {
    vetoReasons.push(
      `Amostra da liga insuficiente (${input.leagueMatches}/${ENTRY_GATE_DEFAULTS.minLeagueMatches} jogos).`
    );
  }

  const validProbs =
    Number.isFinite(input.modelProb) &&
    Number.isFinite(input.fairMarketProb) &&
    input.modelProb > 0 &&
    input.modelProb < 1 &&
    input.fairMarketProb > 0 &&
    input.fairMarketProb < 1;

  if (!validProbs) {
    vetoReasons.push("Probabilidades do modelo ou do mercado inválidas.");
    return { allowed: false, vetoReasons, edge: null, ev: null, recommendedStakePct: 0 };
  }

  const edge = input.modelProb - input.fairMarketProb;
  const ev = input.modelProb * (input.odds as number) - 1;

  if (Math.abs(edge) >= ENTRY_GATE_DEFAULTS.maxDivergence) {
    vetoReasons.push(
      `Divergência extrema modelo vs mercado (${(Math.abs(edge) * 100).toFixed(1)} pp ≥ 20 pp).`
    );
  } else if (edge < ENTRY_GATE_DEFAULTS.minEdge) {
    vetoReasons.push(`Edge insuficiente (${(edge * 100).toFixed(1)} pp < 3,0 pp).`);
  }

  if (ev < ENTRY_GATE_DEFAULTS.minEv) {
    vetoReasons.push(`Valor esperado insuficiente (${(ev * 100).toFixed(1)}% < 2,0%).`);
  }

  const allowed = vetoReasons.length === 0;
  let recommendedStakePct = 0;
  if (allowed) {
    const b = (input.odds as number) - 1;
    const rawKelly = Math.max(0, (b * input.modelProb - (1 - input.modelProb)) / b);
    const quarterKelly = rawKelly * 0.25;
    const shrink = typeof input.minTeamMatches === "number" ? sampleShrinkFactor(input.minTeamMatches) : 1;
    recommendedStakePct = Number(
      (Math.min(ENTRY_GATE_DEFAULTS.quarterKellyCap, input.quarterKellyFraction ?? quarterKelly) * shrink).toFixed(4)
    );
  }

  return {
    allowed,
    vetoReasons,
    edge: Number(edge.toFixed(4)),
    ev: Number(ev.toFixed(4)),
    recommendedStakePct,
  };
}

export interface LedgerReconciliationResult {
  reconciled: boolean;
  initialBankroll: number;
  computedBalance: number;
  displayedBalance: number;
  discrepancy: number;
  alert: string | null;
}

/** Automatically reconciles displayed bankroll balance against settled ledger PnL. */
export function reconcileBankrollLedger(input: {
  initialBankroll: number;
  displayedBalance: number;
  settledBets: Array<{ status: string; pnl?: number | null }>;
  tolerance?: number;
}): LedgerReconciliationResult {
  const tolerance = input.tolerance ?? 0.02;
  const pnlSum = input.settledBets.reduce((sum, bet) => {
    if (bet.status === "won" || bet.status === "lost") {
      return sum + (Number.isFinite(bet.pnl) ? (bet.pnl as number) : 0);
    }
    return sum;
  }, 0);
  const computedBalance = Number((input.initialBankroll + pnlSum).toFixed(2));
  const displayedBalance = Number(input.displayedBalance.toFixed(2));
  const discrepancy = Number((displayedBalance - computedBalance).toFixed(2));
  const reconciled = Math.abs(discrepancy) <= tolerance;
  return {
    reconciled,
    initialBankroll: input.initialBankroll,
    computedBalance,
    displayedBalance,
    discrepancy,
    alert: reconciled
      ? null
      : `Divergência detetada entre saldo apresentado (${displayedBalance.toFixed(2)}€) e ledger (${computedBalance.toFixed(2)}€): Δ ${discrepancy > 0 ? "+" : ""}${discrepancy.toFixed(2)}€.`,
  };
}
