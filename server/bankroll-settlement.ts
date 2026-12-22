import { asDict, dictList } from "./bankroll-placement.ts";

export class BankrollSettlementError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}
function text(value: unknown, max = 240): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
}

type Dict = Record<string, unknown>;
export type SettledSnapshot = Dict & { bankroll: number; peakBankroll: number; openExposure: number; lastSettlementId?: unknown; serverAtomicSettlementId?: unknown };
export type SettledState = Dict & { betLedger: Dict[]; tipJournal: Dict[]; bankrollBets: Dict[] };

export function applyBankrollSettlement(current: Dict, body: Dict): {
  payload: SettledState; bet: Dict; snap: SettledSnapshot; pnl: number; alreadySettled: boolean;
} {
  const input = asDict(body.input);
  if (!input
    || !text(input.betId) || !["won", "lost", "void"].includes(String(input.outcome))
    || (input.closingOdds !== undefined && (!finite(input.closingOdds) || input.closingOdds <= 1 || input.closingOdds > 1000))) {
    throw new BankrollSettlementError("invalid_input", "Dados da liquidação inválidos.");
  }

  const bets = dictList(current.bankrollBets);
  const index = bets.findIndex((bet) => bet?.id === input.betId);
  if (index < 0) throw new BankrollSettlementError("bet_not_found", "Aposta não encontrada.", 404);
  const bet = bets[index];
  if (bet.status !== "open") {
    if (bet.status === input.outcome) {
      return { payload: current as SettledState, bet, snap: current.bankroll as SettledSnapshot, pnl: Number(bet.pnl) || 0, alreadySettled: true };
    }
    throw new BankrollSettlementError("already_settled", "A aposta já foi liquidada com outro resultado.", 409);
  }
  if (!finite(bet.stake) || bet.stake <= 0 || !finite(bet.odds) || bet.odds <= 1) {
    throw new BankrollSettlementError("invalid_persisted_bet", "Aposta guardada inválida.", 409);
  }

  const outcome = input.outcome as "won" | "lost" | "void";
  const pnl = outcome === "won" ? Number((bet.stake * (bet.odds - 1)).toFixed(2))
    : outcome === "lost" ? -bet.stake : 0;
  const now = new Date().toISOString();
  const settledBet = { ...bet, status: outcome, pnl, settledAt: now,
    ...(finite(input.closingOdds) ? { closingOdds: input.closingOdds, clv: bet.odds / input.closingOdds - 1 } : {}) };
  const nextBets = bets.slice();
  nextBets[index] = settledBet;

  const source = asDict(current.bankroll) ?? {};
  const amount = Number(source.bankroll);
  if (!finite(amount) || amount <= 0) throw new BankrollSettlementError("invalid_bankroll", "Banca guardada inválida.", 409);
  const exposure = Math.max(0, Number(source.openExposure) || 0);
  const nextBankroll = Number((amount + pnl).toFixed(2));
  const snap = {
    ...source,
    bankroll: nextBankroll,
    peakBankroll: Math.max(nextBankroll, Number(source.peakBankroll) || amount),
    openExposure: Math.max(0, Number((exposure - bet.stake).toFixed(2))),
    updatedAt: now,
    lastSettlementId: bet.id,
    serverAtomicSettlementId: bet.id,
  };

  const ledger = dictList(current.betLedger);
  const nextLedger = ledger.map((row) => row?.id !== bet.id ? row : {
    ...row, status: outcome, settledAt: now,
    ...(finite(input.closingOdds) ? { closingOdds: input.closingOdds, clv: Number(row.odds) / input.closingOdds - 1 } : {}),
  });
  const journal = dictList(current.tipJournal);
  const nextJournal = journal.map((entry) => {
    if (entry?.id !== (bet.tipId || bet.id) || (entry.outcome && entry.outcome !== "pending")) return entry;
    return {
      ...entry, outcome,
      ...(finite(input.closingOdds) ? { closingOdds: input.closingOdds, clv: Number(entry.odds) / input.closingOdds - 1 } : {}),
      ...(text(input.errorTag, 80) ? { errorTag: input.errorTag } : {}),
      ...(text(input.postMortem, 500) ? { postMortem: input.postMortem } : {}),
    };
  });

  const payload = {
    ...current,
    bankroll: snap,
    bankrollBets: nextBets,
    betLedger: nextLedger,
    tipJournal: nextJournal,
    updatedAt: now,
  };
  return { payload, bet: settledBet, snap, pnl, alreadySettled: false };
}

