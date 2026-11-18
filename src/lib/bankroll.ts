/** Gestão de banca rígida para modo tipster */

import { TIPSTER_STRICT, type TipsterConfig } from "./tipster-engine.ts";

export const BANKROLL_KEY = "marb0ro-bets:bankroll:v1";

export type BankrollSnapshot = {
  bankroll: number;
  /** Stake já comprometida hoje (data local YYYY-MM-DD) */
  dailyStaked: number;
  dailyDate: string;
  /** Exposição em apostas ainda pendentes */
  openExposure: number;
  updatedAt: string;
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
