/** Gestão de banca rígida para modo tipster (+ sync com bet-ledger) */

import { TIPSTER_STRICT, type TipsterConfig } from "./tipster-engine.ts";
import { pauseForDrawdown } from "./tipster-rules.ts";
import { limitBlock } from "./limites.ts";
import { recordBet, settleBet, attachClosingOdds } from "./bet-ledger.ts";

const euroPt = (value: number) => `${value.toFixed(2).replace(".", ",")} €`;

export const BANKROLL_KEY = "marb0ro-bets:bankroll:v1";
export const BANKROLL_BETS_KEY = "marb0ro-bets:bankroll-bets:v1";
export const BANKROLL_SETTLEMENT_JOURNAL_KEY = "marb0ro-bets:bankroll-settlement-journal:v1";
export const BANKROLL_PLACEMENT_JOURNAL_KEY = "marb0ro-bets:bankroll-placement-journal:v1";

export type BankrollSnapshot = {
  bankroll: number;
  peakBankroll: number;
  dailyStaked: number;
  dailyDate: string;
  weeklyStaked?: number;
  weeklyWeek?: string;
  openExposure: number;
  updatedAt: string;
  /** Idempotency marker for the single pending settlement journal. */
  lastSettlementId?: string;
  /** Idempotency marker for the single pending stake-placement journal. */
  lastPlacementId?: string;
  /** Server-side atomic placement marker preserved across local saves. */
  serverAtomicPlacementId?: string;
  /** Server-side atomic settlement marker preserved across local saves. */
  serverAtomicSettlementId?: string;
};

export type BankrollBet = {
  id: string;
  tipId?: string;
  matchId: string;
  match: string;
  market: string;
  selection: string;
  odds: number;
  stake: number;
  stakePct: number;
  grade?: string;
  placedAt: string;
  status: "open" | "won" | "lost" | "void";
  pnl?: number;
  league?: string;
  probability?: number;
  kickoff?: string;
};

export interface SimpleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const weekKey = () => {
  const now = new Date();
  const target = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const dayNr = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - dayNr + 3);
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const diff = (target.getTime() - firstThursday.getTime()) / 86_400_000;
  const weekNum = 1 + Math.round(diff / 7);
  return `${target.getUTCFullYear()}-W${String(weekNum).padStart(2, "0")}`;
};

export function defaultBankroll(amount = 1000): BankrollSnapshot {
  return {
    bankroll: amount,
    peakBankroll: amount,
    dailyStaked: 0,
    dailyDate: todayKey(),
    weeklyStaked: 0,
    weeklyWeek: weekKey(),
    openExposure: 0,
    updatedAt: new Date().toISOString(),
  };
}

type PlacementJournal = { bet: BankrollBet };

type SettlementJournal = {
  betId: string;
  outcome: "won" | "lost" | "void";
  stake: number;
  pnl: number;
  closingOdds?: number;
};

function readSettlementJournal(storage: SimpleStorage): SettlementJournal | null {
  try {
    const raw = storage.getItem(BANKROLL_SETTLEMENT_JOURNAL_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<SettlementJournal>;
    if (
      typeof value.betId !== "string" || !value.betId.trim() ||
      !["won", "lost", "void"].includes(value.outcome ?? "") ||
      !Number.isFinite(value.stake) || (value.stake ?? 0) <= 0 ||
      !Number.isFinite(value.pnl)
    ) return null;
    return value as SettlementJournal;
  } catch {
    return null;
  }
}

/**
 * Complete an interrupted stake placement. The journal is durable before
 * either the bet list or bankroll exposure changes; lastPlacementId prevents
 * replay from reserving the same stake twice.
 */
function recoverPendingPlacement(storage: SimpleStorage): void {
  let journal: PlacementJournal | null = null;
  try {
    const raw = storage.getItem(BANKROLL_PLACEMENT_JOURNAL_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<PlacementJournal>;
    const bet = parsed.bet as BankrollBet | undefined;
    if (
      !bet || typeof bet.id !== "string" || !bet.id.trim() ||
      !Number.isFinite(bet.stake) || bet.stake <= 0 ||
      !Number.isFinite(bet.odds) || bet.odds <= 1 ||
      bet.status !== "open"
    ) return;
    journal = { bet };
  } catch {
    return;
  }
  try {
    const parsedBets = JSON.parse(storage.getItem(BANKROLL_BETS_KEY) ?? "[]");
    if (!Array.isArray(parsedBets)) return;
    const existing = parsedBets.find((item) => item && item.id === journal!.bet.id);
    if (existing) {
      if (existing.status !== "open" || existing.stake !== journal.bet.stake) return;
    } else {
      const nextBets = [...parsedBets, journal.bet].slice(-2000);
      storage.setItem(BANKROLL_BETS_KEY, JSON.stringify(nextBets));
    }
    const persistedBets = JSON.parse(storage.getItem(BANKROLL_BETS_KEY) ?? "[]");
    if (!Array.isArray(persistedBets) || !persistedBets.some((item) =>
      item && item.id === journal!.bet.id && item.status === "open" && item.stake === journal!.bet.stake
    )) return;

    let rawSnapshot: Partial<BankrollSnapshot> | null = null;
    const raw = storage.getItem(BANKROLL_KEY);
    rawSnapshot = raw ? JSON.parse(raw) as Partial<BankrollSnapshot> : null;
    const bankroll = Number(rawSnapshot?.bankroll);
    const current = rawSnapshot && Number.isFinite(bankroll) && bankroll > 0
      ? {
          ...defaultBankroll(bankroll),
          ...rawSnapshot,
          peakBankroll: Math.max(bankroll, Number(rawSnapshot.peakBankroll) || bankroll),
          openExposure: Math.max(0, Number(rawSnapshot.openExposure) || 0),
        } as BankrollSnapshot
      : defaultBankroll();

    if (current.lastPlacementId !== journal.bet.id) {
      const next = saveBankroll(storage, {
        ...current,
        dailyStaked: (current.dailyDate === todayKey() ? current.dailyStaked : 0) + journal.bet.stake,
        weeklyStaked: (current.weeklyWeek === weekKey() ? (current.weeklyStaked ?? 0) : 0) + journal.bet.stake,
        openExposure: current.openExposure + journal.bet.stake,
        lastPlacementId: journal.bet.id,
      });
      const persistedRaw = storage.getItem(BANKROLL_KEY);
      const persisted = persistedRaw ? JSON.parse(persistedRaw) as Partial<BankrollSnapshot> : null;
      if (
        !persisted ||
        persisted.lastPlacementId !== journal.bet.id ||
        persisted.openExposure !== next.openExposure
      ) return;
    }

    syncLedgerPlace(
      storage,
      journal.bet,
      journal.bet.league ?? "—",
      journal.bet.probability ?? 0.55,
      journal.bet.kickoff ?? journal.bet.placedAt
    );
    storage.setItem(BANKROLL_PLACEMENT_JOURNAL_KEY, "");
    if (storage.getItem(BANKROLL_PLACEMENT_JOURNAL_KEY) !== "") return;
  } catch {
    // Keep the journal so a later read can retry recovery.
  }
}

/**
 * Complete an interrupted settlement. The journal is written before either
 * record changes; lastSettlementId makes replay safe if the app stops after
 * the bankroll write but before clearing the journal.
 */
function recoverPendingSettlement(storage: SimpleStorage): void {
  const journal = readSettlementJournal(storage);
  if (!journal) return;
  try {
    const parsedBets = JSON.parse(storage.getItem(BANKROLL_BETS_KEY) ?? "[]");
    if (!Array.isArray(parsedBets)) return;
    const index = parsedBets.findIndex((bet) => bet && bet.id === journal.betId);
    if (index < 0) return;
    const currentBet = parsedBets[index] as BankrollBet;
    if (currentBet.status === "open") {
      parsedBets[index] = { ...currentBet, status: journal.outcome, pnl: journal.pnl };
      storage.setItem(BANKROLL_BETS_KEY, JSON.stringify(parsedBets.slice(-2000)));
    } else if (currentBet.status !== journal.outcome || currentBet.pnl !== journal.pnl) {
      return;
    }

    let rawSnapshot: Partial<BankrollSnapshot> | null = null;
    try {
      const raw = storage.getItem(BANKROLL_KEY);
      rawSnapshot = raw ? JSON.parse(raw) as Partial<BankrollSnapshot> : null;
    } catch {
      return;
    }
    const current = rawSnapshot && Number.isFinite(rawSnapshot.bankroll) && (rawSnapshot.bankroll ?? 0) > 0
      ? {
          ...defaultBankroll(rawSnapshot.bankroll as number),
          ...rawSnapshot,
          peakBankroll: Math.max(rawSnapshot.bankroll as number, Number(rawSnapshot.peakBankroll) || (rawSnapshot.bankroll as number)),
          openExposure: Math.max(0, Number(rawSnapshot.openExposure) || 0),
        } as BankrollSnapshot
      : defaultBankroll();

    if (current.lastSettlementId !== journal.betId) {
      const nextBankroll = current.bankroll + journal.pnl;
      const next = saveBankroll(storage, {
        ...current,
        bankroll: nextBankroll,
        peakBankroll: Math.max(current.peakBankroll, nextBankroll),
        openExposure: Math.max(0, current.openExposure - journal.stake),
        lastSettlementId: journal.betId,
      });
      const persistedRaw = storage.getItem(BANKROLL_KEY);
      const persisted = persistedRaw ? JSON.parse(persistedRaw) as Partial<BankrollSnapshot> : null;
      if (!persisted || persisted.lastSettlementId !== journal.betId || persisted.bankroll !== next.bankroll) return;
    }

    // The ledger is secondary, but replay it before clearing the journal so
    // recovery also repairs the analytics record after an interrupted settle.
    syncLedgerSettle(storage, journal.betId, journal.outcome, journal.closingOdds);
    storage.setItem(BANKROLL_SETTLEMENT_JOURNAL_KEY, "");
    if (storage.getItem(BANKROLL_SETTLEMENT_JOURNAL_KEY) !== "") return;
    try {
      const snapshot = loadBankroll(storage);
      if (computeDrawdownPct(snapshot) >= 0.08) pauseForDrawdown(storage, computeDrawdownPct(snapshot));
    } catch {
      /* drawdown pause is best-effort */
    }
  } catch {
    // Keep the journal so a later read can retry recovery.
  }
}

export function loadBankroll(storage: SimpleStorage): BankrollSnapshot {
  recoverPendingPlacement(storage);
  recoverPendingSettlement(storage);
  try {
    const raw = storage.getItem(BANKROLL_KEY);
    if (!raw) return defaultBankroll();
    const parsed = JSON.parse(raw) as Partial<BankrollSnapshot>;
    const bankroll = Number(parsed.bankroll);
    if (!Number.isFinite(bankroll) || bankroll <= 0) return defaultBankroll();
    const dailyDate = typeof parsed.dailyDate === "string" ? parsed.dailyDate : todayKey();
    let dailyStaked = Math.max(0, Number(parsed.dailyStaked) || 0);
    if (dailyDate !== todayKey()) dailyStaked = 0;
    const weeklyWeek = typeof parsed.weeklyWeek === "string" ? parsed.weeklyWeek : weekKey();
    let weeklyStaked = Math.max(0, Number(parsed.weeklyStaked) || 0);
    if (weeklyWeek !== weekKey()) weeklyStaked = 0;
    const openExposure = Math.max(0, Number(parsed.openExposure) || 0);
    const peakBankroll = Math.max(bankroll, Number(parsed.peakBankroll) || bankroll);
    return {
      bankroll,
      peakBankroll,
      dailyStaked,
      dailyDate: todayKey(),
      weeklyStaked,
      weeklyWeek: weekKey(),
      openExposure,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
      lastSettlementId: typeof parsed.lastSettlementId === "string" ? parsed.lastSettlementId : undefined,
      lastPlacementId: typeof parsed.lastPlacementId === "string" ? parsed.lastPlacementId : undefined,
      serverAtomicPlacementId: typeof parsed.serverAtomicPlacementId === "string" ? parsed.serverAtomicPlacementId : undefined,
      serverAtomicSettlementId: typeof parsed.serverAtomicSettlementId === "string" ? parsed.serverAtomicSettlementId : undefined,
    };
  } catch {
    return defaultBankroll();
  }
}

export function saveBankroll(
  storage: SimpleStorage,
  snap: BankrollSnapshot,
  options?: { preserveUpdatedAt?: boolean }
): BankrollSnapshot {
  const bankroll = Math.max(0, snap.bankroll);
  const peakBankroll = Math.max(bankroll, Number(snap.peakBankroll) || bankroll);
  const updatedAt =
    options?.preserveUpdatedAt && typeof snap.updatedAt === "string" && snap.updatedAt.trim().length > 0
      ? snap.updatedAt
      : new Date().toISOString();
  const normalized: BankrollSnapshot = {
    bankroll,
    peakBankroll,
    dailyStaked: snap.dailyDate === todayKey() ? Math.max(0, snap.dailyStaked) : 0,
    dailyDate: todayKey(),
    weeklyStaked: snap.weeklyWeek === weekKey() ? Math.max(0, snap.weeklyStaked ?? 0) : 0,
    weeklyWeek: weekKey(),
    openExposure: Math.max(0, snap.openExposure),
    updatedAt,
    lastSettlementId: snap.lastSettlementId,
    lastPlacementId: snap.lastPlacementId,
    serverAtomicPlacementId: snap.serverAtomicPlacementId,
    serverAtomicSettlementId: snap.serverAtomicSettlementId,
  };
  try {
    storage.setItem(BANKROLL_KEY, JSON.stringify(normalized));
  } catch {
    // storage unavailable
  }
  return normalized;
}

export function setBankrollAmount(storage: SimpleStorage, amount: number): BankrollSnapshot {
  if (!Number.isFinite(amount) || amount <= 0) throw new TypeError("Banca inválida.");
  const current = loadBankroll(storage);
  return saveBankroll(storage, {
    ...current,
    bankroll: amount,
    peakBankroll: Math.max(current.peakBankroll, amount),
  });
}

export function registerStake(storage: SimpleStorage, stake: number): BankrollSnapshot {
  if (!Number.isFinite(stake) || stake <= 0) throw new TypeError("Stake inválida.");
  const current = loadBankroll(storage);
  return saveBankroll(storage, {
    ...current,
    dailyStaked: (current.dailyDate === todayKey() ? current.dailyStaked : 0) + stake,
    weeklyStaked: (current.weeklyWeek === weekKey() ? (current.weeklyStaked ?? 0) : 0) + stake,
    openExposure: current.openExposure + stake,
  });
}

export function computeDrawdownPct(snap: BankrollSnapshot): number {
  if (!snap.peakBankroll || snap.peakBankroll <= 0) return 0;
  return Math.max(0, (snap.peakBankroll - snap.bankroll) / snap.peakBankroll);
}

export function releaseStake(storage: SimpleStorage, stake: number, pnl: number): BankrollSnapshot {
  const current = loadBankroll(storage);
  const nextBankroll = current.bankroll + pnl;
  const next = saveBankroll(storage, {
    ...current,
    bankroll: nextBankroll,
    peakBankroll: Math.max(current.peakBankroll, nextBankroll),
    openExposure: Math.max(0, current.openExposure - Math.max(0, stake)),
  });
  try {
    const dd = computeDrawdownPct(next);
    if (dd >= 0.08) pauseForDrawdown(storage, dd);
  } catch {
    /* storage */
  }
  return next;
}

export function loadBankrollBets(storage: SimpleStorage): BankrollBet[] {
  recoverPendingPlacement(storage);
  recoverPendingSettlement(storage);
  try {
    const parsed = JSON.parse(storage.getItem(BANKROLL_BETS_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((b): b is BankrollBet =>
      !!b &&
      typeof b === "object" &&
      typeof b.id === "string" &&
      b.id.trim().length > 0 &&
      Number.isFinite(b.stake) &&
      b.stake > 0 &&
      Number.isFinite(b.odds) &&
      b.odds > 1 &&
      ["open", "won", "lost", "void"].includes(b.status)
    ) as BankrollBet[];
  } catch {
    return [];
  }
}

export function saveBankrollBets(storage: SimpleStorage, bets: BankrollBet[]): BankrollBet[] {
  const next = bets.slice(-2000);
  try {
    storage.setItem(BANKROLL_BETS_KEY, JSON.stringify(next));
  } catch {
    // storage unavailable
  }
  return next;
}

function syncLedgerPlace(
  storage: SimpleStorage,
  bet: BankrollBet,
  league: string,
  probability: number,
  kickoff: string
): void {
  try {
    recordBet(storage, {
      id: bet.id,
      matchId: bet.matchId,
      match: bet.match,
      league: league || "—",
      market: bet.market,
      selection: bet.selection,
      capturedAt: bet.placedAt,
      kickoff: kickoff || bet.placedAt,
      probability: Number.isFinite(probability) ? Math.max(0.01, Math.min(0.99, probability)) : 0.55,
      odds: bet.odds,
      stake: bet.stake,
      grade: bet.grade === "A+" || bet.grade === "A" || bet.grade === "B" || bet.grade === "C" ? bet.grade : undefined,
    });
  } catch {
    /* ledger opcional */
  }
}

function syncLedgerSettle(
  storage: SimpleStorage,
  betId: string,
  outcome: "won" | "lost" | "void",
  closingOdds?: number
): void {
  try {
    if (closingOdds && closingOdds > 1) {
      try {
        attachClosingOdds(storage, betId, closingOdds);
      } catch {
        /* */
      }
    }
    settleBet(storage, betId, outcome);
  } catch {
    /* já liquidado ou ausente */
  }
}

export type PlaceTipStakeInput = {
  tipId?: string;
  matchId: string;
  match: string;
  market: string;
  selection: string;
  odds: number;
  stakePct: number;
  grade?: string;
  league?: string;
  probability?: number;
  kickoff?: string;
};

export type PlaceTipStakeResult =
  | { ok: true; stake: number; snap: BankrollSnapshot; bet: BankrollBet; message: string }
  | { ok: false; message: string };

export function placeTipStake(
  storage: SimpleStorage,
  input: PlaceTipStakeInput,
  config: TipsterConfig = TIPSTER_STRICT
): PlaceTipStakeResult {
  if (!Number.isFinite(input.odds) || input.odds <= 1) {
    return { ok: false, message: "Odd inválida para registo." };
  }
  const snap = loadBankroll(storage);
  const status = getExposureStatus(storage, config);
  if (!status.canBet) return { ok: false, message: status.message };
  if (!Number.isFinite(input.stakePct) || input.stakePct <= 0) {
    return { ok: false, message: "Stake % inválida." };
  }
  if (input.stakePct > config.maxStakePct) {
    return {
      ok: false,
      message: `Stake excede o teto por aposta de ${(config.maxStakePct * 100).toFixed(2)}% da banca.`,
    };
  }
  const pct = input.stakePct;
  let stake = +(snap.bankroll * pct).toFixed(2);
  if (stake < 0.5) stake = Math.min(status.dailyRemaining, Math.max(0.5, snap.bankroll * 0.002));
  if (stake > status.dailyRemaining) {
    return { ok: false, message: `Stake ${euroPt(stake)} excede restante diário ${euroPt(status.dailyRemaining)}.` };
  }
  if (stake > status.weeklyRemaining) {
    return { ok: false, message: `Stake ${euroPt(stake)} excede restante semanal ${euroPt(status.weeklyRemaining)}.` };
  }
  if (stake > status.exposureRemaining) {
    return { ok: false, message: `Stake ${euroPt(stake)} excede exposição restante ${euroPt(status.exposureRemaining)}.` };
  }
  const id = input.tipId || `bet:${input.matchId}:${input.market}:${Date.now()}`;
  const existing = loadBankrollBets(storage);
  if (existing.some((b) => b.id === id || (b.tipId && b.tipId === input.tipId && b.status === "open"))) {
    return { ok: false, message: "Esta aposta já está registada." };
  }
  const bet: BankrollBet = {
    id,
    tipId: input.tipId,
    matchId: input.matchId,
    match: input.match,
    market: input.market,
    selection: input.selection,
    odds: input.odds,
    stake,
    stakePct: pct,
    grade: input.grade,
    placedAt: new Date().toISOString(),
    status: "open",
    league: input.league,
    probability: input.probability,
    kickoff: input.kickoff,
  };
  // Persist the intent first. Recovery then writes the bet and reserves
  // exposure idempotently; failures never produce a false success response.
  try {
    storage.setItem(BANKROLL_PLACEMENT_JOURNAL_KEY, JSON.stringify({ bet } satisfies PlacementJournal));
    const persisted = storage.getItem(BANKROLL_PLACEMENT_JOURNAL_KEY);
    if (!persisted) return { ok: false, message: "Não foi possível guardar o registo da stake." };
    const parsed = JSON.parse(persisted) as PlacementJournal;
    if (parsed.bet?.id !== bet.id) return { ok: false, message: "Não foi possível confirmar o registo da stake." };
  } catch {
    return { ok: false, message: "Não foi possível guardar o registo da stake." };
  }

  recoverPendingPlacement(storage);
  const persistedBet = loadBankrollBets(storage).find((item) => item.id === bet.id && item.status === "open");
  const nextSnap = loadBankroll(storage);
  if (!persistedBet || nextSnap.lastPlacementId !== bet.id || storage.getItem(BANKROLL_PLACEMENT_JOURNAL_KEY) !== "") {
    return { ok: false, message: "Stake pendente de recuperação; não foi confirmada como registada." };
  }
  return {
    ok: true,
    stake,
    snap: nextSnap,
    bet: persistedBet,
    message: `Stake ${euroPt(stake)} (${(pct * 100).toFixed(2)}%) registada · exposição ${euroPt(nextSnap.openExposure)}.`,
  };
}

export function settleBankrollBet(
  storage: SimpleStorage,
  betId: string,
  outcome: "won" | "lost" | "void",
  closingOdds?: number
): BankrollSnapshot {
  recoverPendingSettlement(storage);
  const bets = loadBankrollBets(storage);
  const bet = bets.find((item) => item.id === betId && item.status === "open");
  if (!bet) return loadBankroll(storage);
  const pnl = outcome === "won" ? bet.stake * (bet.odds - 1) : outcome === "lost" ? -bet.stake : 0;
  const journal: SettlementJournal = { betId, outcome, stake: bet.stake, pnl, closingOdds };

  // Journal first: any interruption from this point is recoverable on the next read.
  try {
    storage.setItem(BANKROLL_SETTLEMENT_JOURNAL_KEY, JSON.stringify(journal));
    const persisted = readSettlementJournal(storage);
    if (!persisted || persisted.betId !== betId || persisted.outcome !== outcome) return loadBankroll(storage);
  } catch {
    return loadBankroll(storage);
  }

  recoverPendingSettlement(storage);
  const snap = loadBankroll(storage);
  return snap;
}

export function settleBankrollBetByTipId(
  storage: SimpleStorage,
  tipId: string,
  outcome: "won" | "lost" | "void",
  closingOdds?: number
): BankrollSnapshot | null {
  const bets = loadBankrollBets(storage);
  const open = bets.find((b) => b.status === "open" && (b.tipId === tipId || b.id === tipId));
  if (!open) return null;
  return settleBankrollBet(storage, open.id, outcome, closingOdds);
}

export type ExposureStatus = {
  bankroll: number;
  peakBankroll: number;
  drawdownPct: number;
  dailyStaked: number;
  weeklyStaked: number;
  weeklyLimit: number;
  weeklyRemaining: number;
  weeklyUsedPct: number;
  openExposure: number;
  dailyRemaining: number;
  exposureRemaining: number;
  dailyUsedPct: number;
  canBet: boolean;
  message: string;
};

export function getExposureStatus(
  storage: SimpleStorage,
  config: TipsterConfig = TIPSTER_STRICT
): ExposureStatus {
  const snap = loadBankroll(storage);
  const maxDaily = snap.bankroll * config.maxDailyExposurePct;
  const weeklyLimit = maxDaily * 4;
  const dailyStaked = snap.dailyDate === todayKey() ? snap.dailyStaked : 0;
  const weeklyStaked = snap.weeklyWeek === weekKey() ? (snap.weeklyStaked ?? 0) : 0;
  const dailyRemaining = Math.max(0, maxDaily - dailyStaked);
  const weeklyRemaining = Math.max(0, weeklyLimit - weeklyStaked);
  const exposureRemaining = Math.max(0, maxDaily - snap.openExposure);
  const minUnit = snap.bankroll * 0.002;
  const ownLimit = limitBlock(storage);
  const canBet =
    !ownLimit &&
    dailyRemaining >= minUnit &&
    weeklyRemaining >= minUnit &&
    exposureRemaining >= minUnit;
  const drawdownPct = computeDrawdownPct(snap);
  return {
    bankroll: snap.bankroll,
    peakBankroll: snap.peakBankroll,
    drawdownPct,
    dailyStaked,
    weeklyStaked,
    weeklyLimit,
    weeklyRemaining,
    weeklyUsedPct: weeklyLimit > 0 ? weeklyStaked / weeklyLimit : 0,
    openExposure: snap.openExposure,
    dailyRemaining,
    exposureRemaining,
    dailyUsedPct: maxDaily > 0 ? dailyStaked / maxDaily : 0,
    canBet,
    message: ownLimit ?? (canBet
      ? `Disponível hoje: ${euroPt(dailyRemaining)} · Semana: ${euroPt(weeklyRemaining)} · DD ${(drawdownPct * 100).toFixed(1)}%`
      : weeklyRemaining < minUnit
        ? "Stop-Loss semanal atingido — proteger banca até próxima semana."
        : "Exposição diária esgotada — proteger banca."),
  };
}

/** Pure calculation of 1u over closed/settled bankroll without mutating storage. */
export function computeSettledUnitPreview(
  snap: BankrollSnapshot,
  unitPct = 0.01
): {
  closedBankroll: number;
  openExposure: number;
  unitEuro: number;
  unitPct: number;
} {
  const closedBankroll = Math.max(0, Number((snap.bankroll - snap.openExposure).toFixed(2)));
  const safePct = Math.max(0.002, Math.min(0.03, unitPct));
  const unitEuro = Number((closedBankroll * safePct).toFixed(2));
  return {
    closedBankroll,
    openExposure: snap.openExposure,
    unitEuro,
    unitPct: safePct,
  };
}

/** #60 Rebalances base unit size strictly from closed/settled bankroll (excluding open exposure & intraday peaks). */
export function rebalanceSettledUnit(
  storage: SimpleStorage,
  unitPct = 0.01
): {
  closedBankroll: number;
  openExposure: number;
  unitEuro: number;
  unitPct: number;
  rebalancedAt: string;
} {
  const snap = loadBankroll(storage);
  const preview = computeSettledUnitPreview(snap, unitPct);
  const updated = saveBankroll(storage, {
    ...snap,
    peakBankroll: Math.max(snap.bankroll, preview.closedBankroll),
  });
  return {
    ...preview,
    openExposure: updated.openExposure,
    rebalancedAt: updated.updatedAt,
  };
}
