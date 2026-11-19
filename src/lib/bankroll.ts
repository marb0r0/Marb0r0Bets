/** Gestão de banca rígida para modo tipster */

import { TIPSTER_STRICT, type TipsterConfig } from "./tipster-engine.ts";

export const BANKROLL_KEY = "marb0ro-bets:bankroll:v1";
export const BANKROLL_BETS_KEY = "marb0ro-bets:bankroll-bets:v1";

export type BankrollSnapshot = {
  bankroll: number;
  dailyStaked: number;
  dailyDate: string;
  openExposure: number;
  updatedAt: string;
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
};

export interface SimpleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const todayKey = () => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

export function defaultBankroll(amount = 1000): BankrollSnapshot {
  return {
    bankroll: amount,
    dailyStaked: 0,
    dailyDate: todayKey(),
    openExposure: 0,
    updatedAt: new Date().toISOString(),
  };
}

export function loadBankroll(storage: SimpleStorage): BankrollSnapshot {
  try {
    const raw = storage.getItem(BANKROLL_KEY);
    if (!raw) return defaultBankroll();
    const parsed = JSON.parse(raw) as Partial<BankrollSnapshot>;
    const bankroll = Number(parsed.bankroll);
    if (!Number.isFinite(bankroll) || bankroll <= 0) return defaultBankroll();
    const dailyDate = typeof parsed.dailyDate === "string" ? parsed.dailyDate : todayKey();
    let dailyStaked = Number(parsed.dailyStaked) || 0;
    if (dailyDate !== todayKey()) dailyStaked = 0;
    const openExposure = Math.max(0, Number(parsed.openExposure) || 0);
    return {
      bankroll,
      dailyStaked,
      dailyDate: todayKey(),
      openExposure,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return defaultBankroll();
  }
}

export function saveBankroll(storage: SimpleStorage, snap: BankrollSnapshot): BankrollSnapshot {
  const normalized: BankrollSnapshot = {
    bankroll: Math.max(0, snap.bankroll),
    dailyStaked: snap.dailyDate === todayKey() ? Math.max(0, snap.dailyStaked) : 0,
    dailyDate: todayKey(),
    openExposure: Math.max(0, snap.openExposure),
    updatedAt: new Date().toISOString(),
  };
  storage.setItem(BANKROLL_KEY, JSON.stringify(normalized));
  return normalized;
}

export function setBankrollAmount(storage: SimpleStorage, amount: number): BankrollSnapshot {
  if (!Number.isFinite(amount) || amount <= 0) throw new TypeError("Banca inválida.");
  const current = loadBankroll(storage);
  return saveBankroll(storage, { ...current, bankroll: amount });
}

export function registerStake(storage: SimpleStorage, stake: number): BankrollSnapshot {
  if (!Number.isFinite(stake) || stake <= 0) throw new TypeError("Stake inválida.");
  const current = loadBankroll(storage);
  return saveBankroll(storage, {
    ...current,
    dailyStaked: (current.dailyDate === todayKey() ? current.dailyStaked : 0) + stake,
    openExposure: current.openExposure + stake,
  });
}

export function releaseStake(storage: SimpleStorage, stake: number, pnl: number): BankrollSnapshot {
  const current = loadBankroll(storage);
  return saveBankroll(storage, {
    ...current,
    bankroll: current.bankroll + pnl,
    openExposure: Math.max(0, current.openExposure - Math.max(0, stake)),
  });
}

export function loadBankrollBets(storage: SimpleStorage): BankrollBet[] {
  try {
    const parsed = JSON.parse(storage.getItem(BANKROLL_BETS_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (b) => b && typeof b.id === "string" && Number.isFinite(Number(b.stake))
    ) as BankrollBet[];
  } catch {
    return [];
  }
}

function saveBankrollBets(storage: SimpleStorage, bets: BankrollBet[]): BankrollBet[] {
  const next = bets.slice(-2000);
  storage.setItem(BANKROLL_BETS_KEY, JSON.stringify(next));
  return next;
}

export type PlaceTipStakeInput = {
  tipId?: string;
  matchId: string;
  match: string;
  market: string;
  selection: string;
  odds: number;
  /** Fração da banca 0–1 (ex. 0.012 = 1.2%) */
  stakePct: number;
  grade?: string;
};

export type PlaceTipStakeResult =
  | { ok: true; stake: number; snap: BankrollSnapshot; bet: BankrollBet; message: string }
  | { ok: false; message: string };

/**
 * 1 clique a partir do scanner: calcula stake em €, regista exposição e regista a bet aberta.
 */
export function placeTipStake(
  storage: SimpleStorage,
  input: PlaceTipStakeInput,
  config: TipsterConfig = TIPSTER_STRICT
): PlaceTipStakeResult {
  const snap = loadBankroll(storage);
  const status = getExposureStatus(storage, config);
  if (!status.canBet) {
    return { ok: false, message: status.message };
  }
  const pct = Math.max(0, Math.min(0.05, input.stakePct || 0));
  if (pct <= 0) return { ok: false, message: "Stake % inválida." };
  let stake = +(snap.bankroll * pct).toFixed(2);
  if (stake < 0.5) stake = Math.min(status.dailyRemaining, Math.max(0.5, snap.bankroll * 0.002));
  if (stake > status.dailyRemaining) {
    return {
      ok: false,
      message: `Stake ${stake.toFixed(2)}€ excede restante diário ${status.dailyRemaining.toFixed(2)}€.`,
    };
  }
  if (stake > status.exposureRemaining) {
    return {
      ok: false,
      message: `Stake ${stake.toFixed(2)}€ excede exposição restante ${status.exposureRemaining.toFixed(2)}€.`,
    };
  }

  const id = input.tipId || `bet:${input.matchId}:${input.market}:${Date.now()}`;
  const existing = loadBankrollBets(storage);
  if (existing.some((b) => b.id === id || (b.tipId && b.tipId === input.tipId && b.status === "open"))) {
    return { ok: false, message: "Já existe stake aberta para esta tip." };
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
  };

  const nextSnap = registerStake(storage, stake);
  saveBankrollBets(storage, [...existing, bet]);
  return {
    ok: true,
    stake,
    snap: nextSnap,
    bet,
    message: `Stake ${stake.toFixed(2)}€ (${(pct * 100).toFixed(2)}%) registada · exposição ${nextSnap.openExposure.toFixed(2)}€.`,
  };
}

export function settleBankrollBet(
  storage: SimpleStorage,
  betId: string,
  outcome: "won" | "lost" | "void"
): BankrollSnapshot {
  const bets = loadBankrollBets(storage);
  let pnl = 0;
  let stake = 0;
  const next = bets.map((b) => {
    if (b.id !== betId || b.status !== "open") return b;
    stake = b.stake;
    if (outcome === "won") pnl = b.stake * (b.odds - 1);
    else if (outcome === "lost") pnl = -b.stake;
    else pnl = 0;
    return { ...b, status: outcome, pnl };
  });
  saveBankrollBets(storage, next);
  return releaseStake(storage, stake, pnl);
}

export type ExposureStatus = {
  bankroll: number;
  dailyStaked: number;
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
  const dailyStaked = snap.dailyDate === todayKey() ? snap.dailyStaked : 0;
  const dailyRemaining = Math.max(0, maxDaily - dailyStaked);
  const exposureRemaining = Math.max(0, maxDaily - snap.openExposure);
  const canBet = dailyRemaining >= snap.bankroll * 0.002 && exposureRemaining >= snap.bankroll * 0.002;
  return {
    bankroll: snap.bankroll,
    dailyStaked,
    openExposure: snap.openExposure,
    dailyRemaining,
    exposureRemaining,
    dailyUsedPct: maxDaily > 0 ? dailyStaked / maxDaily : 0,
    canBet,
    message: canBet
      ? `Disponível hoje: ${dailyRemaining.toFixed(2)} € (${(config.maxDailyExposurePct * 100).toFixed(0)}% máx.)`
      : "Exposição diária esgotada — proteger banca.",
  };
}
