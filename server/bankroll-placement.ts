import { randomUUID } from "node:crypto";
import { TIPSTER_STRICT } from "../src/lib/tipster-engine.ts";
import { mergeById } from "./workspace.ts";

export class BankrollPlacementError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function localDateAndWeek(timeZone: string) {
  let zone = "UTC";
  try {
    new Intl.DateTimeFormat("en", { timeZone }).format();
    zone = timeZone;
  } catch {
    // Fall back to UTC when the provided IANA timezone is unrecognized.
    zone = "UTC";
  }
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const date = `${get("year")}-${get("month")}-${get("day")}`;
  const target = new Date(`${date}T00:00:00.000Z`);
  const day = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round((target.getTime() - firstThursday.getTime()) / 604800000 / 1);
  return { date, week: `${target.getUTCFullYear()}-W${String(week).padStart(2, "0")}` };
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}
function text(value: unknown, max = 180): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
}

export function applyBankrollPlacement(current: Record<string, any>, body: Record<string, any>) {
  const input = body.input;
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new BankrollPlacementError("invalid_input", "Dados da aposta inválidos.");
  }
  if (!text(input.matchId, 240) || !text(input.match, 180) || !text(input.market, 120)
    || !text(input.selection, 180) || !finite(input.odds) || input.odds <= 1 || input.odds > 1000
    || !finite(input.stakePct) || input.stakePct <= 0 || input.stakePct > TIPSTER_STRICT.maxStakePct) {
    throw new BankrollPlacementError("invalid_input", "Dados da aposta ou percentagem de stake inválidos.");
  }
  const timeZone = text(body.timeZone, 80) ? body.timeZone : "UTC";
  const { date: today, week } = localDateAndWeek(timeZone);
  const initial = body.initialBankroll && typeof body.initialBankroll === "object"
    ? body.initialBankroll : {};
  const source = current.bankroll && typeof current.bankroll === "object"
    ? current.bankroll : initial;
  const amount = Number(source.bankroll);
  const bankroll = finite(amount) && amount > 0 ? amount : 1000;
  const dailyDate = today;
  const weeklyWeek = week;
  const dailyStaked = source.dailyDate === today ? Math.max(0, Number(source.dailyStaked) || 0) : 0;
  const weeklyStaked = source.weeklyWeek === week ? Math.max(0, Number(source.weeklyStaked) || 0) : 0;
  const openExposure = Math.max(0, Number(source.openExposure) || 0);
  const peakBankroll = Math.max(bankroll, Number(source.peakBankroll) || bankroll);
  const maxDaily = bankroll * TIPSTER_STRICT.maxDailyExposurePct;
  const maxPerEvent = maxDaily * 0.5;
  const dailyRemaining = Math.max(0, maxDaily - dailyStaked);
  const weeklyLimit = maxDaily * 4;
  const weeklyRemaining = Math.max(0, weeklyLimit - weeklyStaked);
  const exposureRemaining = Math.max(0, maxDaily - openExposure);
  const minUnit = bankroll * 0.002;
  if (dailyRemaining < minUnit || weeklyRemaining < minUnit || exposureRemaining < minUnit) {
    throw new BankrollPlacementError("exposure_limit", weeklyRemaining < minUnit
      ? "Stop-Loss semanal atingido — proteger banca até próxima semana."
      : "Exposição diária esgotada — proteger banca.", 409);
  }

  const bets = Array.isArray(current.bankrollBets) ? current.bankrollBets : [];
  const normalizedMatchId = input.matchId.trim();
  const normalizedMarket = input.market.trim().toLowerCase();
  const normalizedSelection = input.selection.trim().toLowerCase();
  const eventOpenExposure = bets
    .filter((bet: any) => bet?.status === "open" && String(bet?.matchId ?? "").trim() === normalizedMatchId)
    .reduce((sum: number, bet: any) => sum + (finite(bet?.stake) && bet.stake > 0 ? bet.stake : 0), 0);

  let stake = Number((bankroll * input.stakePct).toFixed(2));
  if (stake < 0.5) stake = Math.min(dailyRemaining, Math.max(0.5, bankroll * 0.002));
  if (stake > dailyRemaining) throw new BankrollPlacementError("daily_limit", `Stake ${stake.toFixed(2)}€ excede restante diário ${dailyRemaining.toFixed(2)}€.`, 409);
  if (stake > weeklyRemaining) throw new BankrollPlacementError("weekly_limit", `Stake ${stake.toFixed(2)}€ excede restante semanal ${weeklyRemaining.toFixed(2)}€.`, 409);
  if (stake > exposureRemaining) throw new BankrollPlacementError("exposure_limit", `Stake ${stake.toFixed(2)}€ excede exposição restante ${exposureRemaining.toFixed(2)}€.`, 409);
  if (eventOpenExposure + stake > maxPerEvent + 0.01) {
    throw new BankrollPlacementError(
      "event_exposure_limit",
      `Exposição correlacionada no mesmo jogo excede o teto de ${maxPerEvent.toFixed(2)}€ (já aberto: ${eventOpenExposure.toFixed(2)}€).`,
      409,
    );
  }

  const id = text(input.tipId, 240) ? input.tipId : `bet:${randomUUID()}`;
  const isDuplicate = bets.some(
    (bet: any) =>
      bet?.id === id ||
      (bet?.tipId && input.tipId && bet.tipId === input.tipId && bet.status === "open") ||
      (bet?.status === "open" &&
        String(bet?.matchId ?? "").trim() === normalizedMatchId &&
        String(bet?.market ?? "").trim().toLowerCase() === normalizedMarket &&
        String(bet?.selection ?? "").trim().toLowerCase() === normalizedSelection),
  );
  if (isDuplicate) {
    throw new BankrollPlacementError("duplicate_bet", "Já existe stake aberta para esta tip.", 409);
  }
  void dailyDate;
  void weeklyWeek;
  const placedAt = new Date().toISOString();
  const bet = {
    id, tipId: input.tipId, matchId: input.matchId.trim(), match: input.match.trim(),
    market: input.market.trim(), selection: input.selection.trim(), odds: input.odds,
    stake, stakePct: input.stakePct, grade: ["A+", "A", "B", "C"].includes(input.grade) ? input.grade : undefined,
    placedAt, status: "open", league: text(input.league, 120) ? input.league.trim() : "—",
    probability: finite(input.probability) ? Math.max(0, Math.min(1, input.probability)) : 0.55,
    kickoff: text(input.kickoff, 80) && Number.isFinite(Date.parse(input.kickoff)) ? input.kickoff : placedAt,
  };
  const snap = {
    bankroll, peakBankroll, dailyStaked: dailyStaked + stake, dailyDate: today,
    weeklyStaked: weeklyStaked + stake, weeklyWeek: week, openExposure: openExposure + stake,
    updatedAt: placedAt, lastSettlementId: source.lastSettlementId,
    lastPlacementId: id, serverAtomicPlacementId: id,
  };
  const ledger = Array.isArray(current.betLedger) ? current.betLedger : [];
  const betRecord = {
    id, matchId: bet.matchId, match: bet.match, league: bet.league, market: bet.market,
    selection: bet.selection, capturedAt: placedAt, kickoff: bet.kickoff,
    probability: bet.probability, odds: bet.odds, stake, status: "pending", grade: bet.grade,
  };
  const next = {
    ...current,
    bankroll: snap,
    bankrollBets: [...bets, bet].slice(-5000),
    betLedger: ledger.some((row: any) => row?.id === id) ? ledger : [...ledger, betRecord].slice(-20000),
    updatedAt: placedAt,
  };
  return { payload: next, bet, snap, stake };
}

/** Prevent generic browser workspace sync from reverting server-committed bankroll mutations. */
export function preserveCommittedBankroll(
  current: Record<string, any>,
  next: Record<string, any>,
): Record<string, any> {
  const snapshot = current.bankroll;
  if (
    snapshot &&
    typeof snapshot === "object" &&
    (typeof snapshot.serverAtomicPlacementId === "string" ||
      typeof snapshot.serverAtomicSettlementId === "string")
  ) {
    const incoming = next.bankroll;
    const incomingObj = incoming && typeof incoming === "object" ? incoming : null;
    const placementMatch =
      typeof snapshot.serverAtomicPlacementId !== "string" ||
      incomingObj?.serverAtomicPlacementId === snapshot.serverAtomicPlacementId ||
      incomingObj?.lastPlacementId === snapshot.serverAtomicPlacementId;
    const settlementMatch =
      typeof snapshot.serverAtomicSettlementId !== "string" ||
      incomingObj?.serverAtomicSettlementId === snapshot.serverAtomicSettlementId ||
      incomingObj?.lastSettlementId === snapshot.serverAtomicSettlementId;
    const currentTime = Date.parse(String(snapshot.updatedAt ?? ""));
    const incomingTime = Date.parse(String(incomingObj?.updatedAt ?? ""));
    const isNewerWithSameLineage =
      Boolean(incomingObj) &&
      placementMatch &&
      settlementMatch &&
      Number.isFinite(incomingTime) &&
      (!Number.isFinite(currentTime) || incomingTime > currentTime);

    if (isNewerWithSameLineage && incomingObj) {
      next.bankroll = {
        ...incomingObj,
        ...(typeof snapshot.serverAtomicPlacementId === "string"
          ? { serverAtomicPlacementId: snapshot.serverAtomicPlacementId }
          : {}),
        ...(typeof snapshot.serverAtomicSettlementId === "string"
          ? { serverAtomicSettlementId: snapshot.serverAtomicSettlementId }
          : {}),
      };
      next.bankrollBets = mergeById(next.bankrollBets, current.bankrollBets, "id", 5000);
      next.betLedger = mergeById(next.betLedger, current.betLedger, "id", 20000);
      next.tipJournal = mergeById(next.tipJournal, current.tipJournal, "id", 5000);
    } else {
      next.bankroll = snapshot;
      if (Array.isArray(current.bankrollBets)) {
        next.bankrollBets = current.bankrollBets;
      }
      if (Array.isArray(current.betLedger)) {
        next.betLedger = mergeById(next.betLedger, current.betLedger, "id", 20000);
      }
      if (Array.isArray(current.tipJournal)) {
        next.tipJournal = mergeById(next.tipJournal, current.tipJournal, "id", 5000);
      }
    }
  }
  return next;
}
