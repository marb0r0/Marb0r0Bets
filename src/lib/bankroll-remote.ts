import { isAdmin } from "./role.ts";
import {
  BANKROLL_BETS_KEY,
  loadBankroll,
  loadBankrollBets,
  placeTipStake,
  saveBankroll,
  saveBankrollBets,
  settleBankrollBetByTipId,
  type BankrollBet,
  type BankrollSnapshot,
  type PlaceTipStakeInput,
  type SimpleStorage,
} from "./bankroll.ts";
import { loadBetLedger, recordBet, saveBetLedger } from "./bet-ledger.ts";
import { TIPSTER_STRICT, type TipsterConfig } from "./tipster-engine.ts";

export type ServerPlacementResult =
  | { ok: true; stake: number; snap: BankrollSnapshot; bet: BankrollBet; message: string }
  | { ok: false; message: string };

/** O servidor respondeu que não gravou nada por a base de dados estar indisponível (por exemplo, quota gratuita esgotada). */
const storageDown = (response: Response, data: { error?: unknown }) =>
  response.status === 503 && data?.error === "bankroll_storage_unavailable";

const SYNC_LATER = "Guardada neste dispositivo; junta-se à conta quando a base de dados voltar.";
/** Limite por jogo, igual ao do servidor: metade do que se pode apostar num dia. */
const EVENT_SHARE = 0.5;

function placeLocally(storage: SimpleStorage, input: PlaceTipStakeInput, config: TipsterConfig): ServerPlacementResult {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const open = loadBankrollBets(storage).filter((bet) => bet.status === "open" && bet.matchId === input.matchId);
  if (open.some((bet) => same(bet.market, input.market) && same(bet.selection, input.selection))) {
    return { ok: false, message: "Esta aposta já está registada." };
  }
  const bankroll = loadBankroll(storage).bankroll;
  const limit = bankroll * config.maxDailyExposurePct * EVENT_SHARE;
  if (open.reduce((sum, bet) => sum + bet.stake, 0) + bankroll * input.stakePct > limit + 0.01) {
    return { ok: false, message: `Já tens o máximo por jogo (${limit.toFixed(2)}€) neste encontro.` };
  }
  const placed = placeTipStake(storage, input, config);
  if (!isAdmin()) return placed;
  return placed.ok ? { ...placed, message: `${placed.stake.toFixed(2)}€ registados. ${SYNC_LATER}` } : placed;
}

function settleLocally(storage: SimpleStorage, betId: string, outcome: "won" | "lost" | "void", closingOdds?: number) {
  settleBankrollBetByTipId(storage, betId, outcome, closingOdds);
  const done = loadBankrollBets(storage).some((bet) => bet.id === betId && bet.status === outcome);
  return done ? { ok: true, hasBet: true } : { ok: false, hasBet: true, message: "Não foi possível guardar o resultado neste dispositivo." };
}

export async function placeTipStakeOnServer(
  storage: SimpleStorage,
  input: PlaceTipStakeInput,
  config: TipsterConfig = TIPSTER_STRICT
): Promise<ServerPlacementResult> {
  if (!Number.isFinite(input.stakePct) || input.stakePct <= 0 || input.stakePct > config.maxStakePct) {
    return { ok: false, message: `Stake excede o teto por aposta de ${(config.maxStakePct * 100).toFixed(2)}% da banca.` };
  }
  if (!isAdmin()) return placeLocally(storage, input, config);
  try {
    const response = await fetch("/api/bankroll/place", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        input,
        initialBankroll: loadBankroll(storage),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (storageDown(response, data)) return placeLocally(storage, input, config);
    if (!response.ok || !data?.ok || !data.bet || !data.snap) {
      return { ok: false, message: typeof data.message === "string" ? data.message : "O servidor não confirmou o registo da stake." };
    }
    const bet = data.bet as BankrollBet;
    const snap = data.snap as BankrollSnapshot;
    saveBankroll(storage, snap);
    let currentBets: BankrollBet[] = [];
    try {
      const parsed = JSON.parse(storage.getItem(BANKROLL_BETS_KEY) ?? "[]");
      if (Array.isArray(parsed)) currentBets = parsed.filter((item) => item && typeof item.id === "string");
    } catch {
      currentBets = [];
    }
    saveBankrollBets(storage, [...currentBets.filter((item) => item.id !== bet.id), bet]);
    try {
      recordBet(storage, {
        id: bet.id,
        matchId: bet.matchId,
        match: bet.match,
        league: bet.league ?? "—",
        market: bet.market,
        selection: bet.selection,
        capturedAt: bet.placedAt,
        kickoff: bet.kickoff ?? bet.placedAt,
        probability: bet.probability ?? 0.55,
        odds: bet.odds,
        stake: bet.stake,
        grade: bet.grade === "A+" || bet.grade === "A" || bet.grade === "B" || bet.grade === "C" ? bet.grade : undefined,
      });
    } catch {
      // The authoritative bankroll placement is already committed on the server.
    }
    return {
      ok: true,
      stake: Number(data.stake),
      snap,
      bet,
      message: `Stake ${Number(data.stake).toFixed(2)}€ (${(bet.stakePct * 100).toFixed(2)}%) registada no servidor.`,
    };
  } catch {
    return { ok: false, message: "Sem ligação ao servidor: a stake não foi confirmada." };
  }
}

export async function settleTipBankrollOnServer(
  storage: SimpleStorage,
  tipId: string,
  outcome: "won" | "lost" | "void",
  options?: { closingOdds?: number; errorTag?: string; postMortem?: string },
): Promise<{ ok: boolean; hasBet: boolean; message?: string }> {
  let localBets: BankrollBet[] = [];
  try {
    const parsed = JSON.parse(storage.getItem(BANKROLL_BETS_KEY) ?? "[]");
    if (Array.isArray(parsed)) localBets = parsed.filter((bet) => bet && typeof bet.id === "string");
  } catch {
    localBets = [];
  }
  const open = localBets.find((bet) =>
    bet.status === "open" && (bet.tipId === tipId || bet.id === tipId)
  );
  if (!open) return { ok: true, hasBet: false };
  if (!isAdmin()) return settleLocally(storage, open.id, outcome, options?.closingOdds);
  try {
    const response = await fetch("/api/bankroll/settle", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        input: {
          betId: open.id,
          outcome,
          ...(options?.closingOdds && options.closingOdds > 1 ? { closingOdds: options.closingOdds } : {}),
          ...(options?.errorTag ? { errorTag: options.errorTag } : {}),
          ...(options?.postMortem ? { postMortem: options.postMortem } : {}),
        },
      }),
    });
    const data = await response.json().catch(() => ({}));
    // Uma aposta registada sem base de dados ainda pode não existir no servidor.
    if (storageDown(response, data) || (response.status === 404 && data?.error === "bet_not_found")) {
      return settleLocally(storage, open.id, outcome, options?.closingOdds);
    }
    if (!response.ok || !data?.ok || !data.bet || !data.snap) {
      return { ok: false, hasBet: true, message: typeof data.message === "string" ? data.message : "O servidor não confirmou a liquidação." };
    }
    saveBankroll(storage, data.snap as BankrollSnapshot);
    saveBankrollBets(storage, localBets.map((bet) => bet.id === open.id ? data.bet : bet));
    try {
      const records = loadBetLedger(storage);
      saveBetLedger(storage, records.map((record) => record.id !== open.id ? record : {
        ...record,
        status: outcome,
        settledAt: data.bet.settledAt,
        ...(data.bet.closingOdds ? { closingOdds: data.bet.closingOdds, clv: data.bet.clv } : {}),
      }));
    } catch {
      // Server workspace remains authoritative; local analytics can hydrate later.
    }
    return { ok: true, hasBet: true };
  } catch {
    return { ok: false, hasBet: true, message: "Sem ligação ao servidor: a liquidação não foi confirmada." };
  }
}
