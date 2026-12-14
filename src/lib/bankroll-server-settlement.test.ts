import test from "node:test";
import assert from "node:assert/strict";
import { applyBankrollSettlement, BankrollSettlementError } from "../../server/bankroll-settlement.ts";
import { preserveCommittedBankroll } from "../../server/bankroll-placement.ts";

function workspace() {
  return {
    bankroll: { bankroll: 1000, peakBankroll: 1000, openExposure: 30, serverAtomicPlacementId: "p1" },
    bankrollBets: [{ id: "settle-1", tipId: "tip-1", stake: 10, odds: 2.5, status: "open" }],
    betLedger: [{ id: "settle-1", odds: 2.5, status: "pending" }],
    tipJournal: [{ id: "tip-1", odds: 2.5, outcome: "pending" }],
  };
}

test("atomic settlement commits bet, P&L, exposure, ledger and tip outcome together", () => {
  const result = applyBankrollSettlement(workspace(), { input: { betId: "settle-1", outcome: "won", closingOdds: 2.2 } });
  assert.equal(result.pnl, 15);
  assert.equal(result.snap.bankroll, 1015);
  assert.equal(result.snap.openExposure, 20);
  assert.equal(result.bet.status, "won");
  assert.equal(result.payload.betLedger[0].status, "won");
  assert.equal(result.payload.tipJournal[0].outcome, "won");
  assert.equal(result.payload.betLedger[0].clv, 2.5 / 2.2 - 1);
});

test("loss and void calculate correct P&L and release exposure once", () => {
  const lost = applyBankrollSettlement(workspace(), { input: { betId: "settle-1", outcome: "lost" } });
  assert.equal(lost.snap.bankroll, 990);
  assert.equal(lost.snap.openExposure, 20);
  const voided = applyBankrollSettlement(workspace(), { input: { betId: "settle-1", outcome: "void" } });
  assert.equal(voided.snap.bankroll, 1000);
  assert.equal(voided.snap.openExposure, 20);
});

test("replaying same settlement is idempotent and conflicting result is rejected", () => {
  const first = applyBankrollSettlement(workspace(), { input: { betId: "settle-1", outcome: "won" } });
  const replay = applyBankrollSettlement(first.payload, { input: { betId: "settle-1", outcome: "won" } });
  assert.equal(replay.alreadySettled, true);
  assert.equal(replay.snap.bankroll, 1015);
  assert.throws(() => applyBankrollSettlement(first.payload, { input: { betId: "settle-1", outcome: "lost" } }),
    (error) => error instanceof BankrollSettlementError && error.status === 409);
});

test("stale browser sync cannot revert server-settled bankroll, bets, ledger or tip journal", () => {
  const first = applyBankrollSettlement(workspace(), { input: { betId: "settle-1", outcome: "lost" } });
  const next: Record<string, any> = { bankroll: { bankroll: 1000, openExposure: 30 }, bankrollBets: [], betLedger: [], tipJournal: [] };
  preserveCommittedBankroll(first.payload, next);
  assert.equal(next.bankroll.bankroll, 990);
  assert.equal(next.bankrollBets[0].status, "lost");
  assert.equal(next.betLedger[0].status, "lost");
  assert.equal(next.tipJournal[0].outcome, "lost");
});

test("preserveCommittedBankroll allows newer manual bankroll update with matching atomic lineage and keeps client tips", () => {
  const settled = applyBankrollSettlement(workspace(), { input: { betId: "settle-1", outcome: "won" } });
  const next: Record<string, any> = {
    bankroll: {
      ...settled.payload.bankroll,
      bankroll: 1500,
      peakBankroll: 1500,
      updatedAt: "2099-01-01T00:00:00.000Z",
    },
    bankrollBets: [{ id: "settle-1", tipId: "tip-1", stake: 10, odds: 2.5, status: "open" }],
    betLedger: [],
    tipJournal: [{ id: "tip-new", odds: 1.9, outcome: "pending" }],
  };
  preserveCommittedBankroll(settled.payload, next);
  assert.equal(next.bankroll.bankroll, 1500);
  assert.equal(next.bankroll.serverAtomicSettlementId, "settle-1");
  assert.equal(next.bankrollBets[0].status, "won");
  assert.equal(next.tipJournal.length, 2);
  assert.equal(next.tipJournal.find((t: any) => t.id === "tip-1")?.outcome, "won");
  assert.equal(next.tipJournal.find((t: any) => t.id === "tip-new")?.outcome, "pending");
});
