import assert from "node:assert/strict";
import test from "node:test";
import { mergeById } from "../../server/workspace.ts";
import { applyBankrollPlacement, preserveCommittedBankroll } from "../../server/bankroll-placement.ts";
import { loadBankroll, loadBankrollBets, saveBankroll, saveBankrollBets } from "./bankroll.ts";
import { placeTipStakeOnServer, settleTipBankrollOnServer } from "./bankroll-remote.ts";
import { loadBetLedger } from "./bet-ledger.ts";

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) };
};
const answer = (status: number, body: unknown) => { globalThis.fetch = async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }); };
const down = () => answer(503, { error: "bankroll_storage_unavailable", reason: "db_quota_exceeded" });
const bet = (extra: Record<string, unknown> = {}) => ({ tipId: "t1", matchId: "m1", match: "A vs B", market: "1", selection: "A vence", odds: 2, stakePct: 0.01, probability: 0.55, kickoff: "2026-12-23T20:00:00Z", ...extra });

test("sem base de dados a aposta fica registada e fecha-se no dispositivo", async () => {
  const original = globalThis.fetch;
  try {
    const storage = memory();
    down();
    const placed = await placeTipStakeOnServer(storage, bet());
    assert.ok(placed.ok, placed.message);
    assert.match(placed.message, /dispositivo/);
    assert.equal(loadBankrollBets(storage).length, 1);
    assert.equal(loadBetLedger(storage)[0].status, "pending");
    assert.equal((await placeTipStakeOnServer(storage, bet({ tipId: "t2" }))).ok, false, "a mesma aposta não entra duas vezes");
    assert.deepEqual(await settleTipBankrollOnServer(storage, "t1", "won"), { ok: true, hasBet: true });
    assert.equal(loadBankroll(storage).bankroll, 1010);
    assert.equal(loadBankroll(storage).openExposure, 0);
    assert.equal(loadBetLedger(storage)[0].status, "won");
  } finally { globalThis.fetch = original; }
});

test("outros erros do servidor continuam a não registar nada", async () => {
  const original = globalThis.fetch;
  try {
    const storage = memory();
    answer(409, { error: "daily_limit", message: "limite" });
    assert.deepEqual(await placeTipStakeOnServer(storage, bet()), { ok: false, message: "limite" });
    answer(500, {});
    assert.equal((await placeTipStakeOnServer(storage, bet())).ok, false);
    assert.equal(loadBankrollBets(storage).length, 0);
  } finally { globalThis.fetch = original; }
});

test("quando a base de dados volta, o que se fez no dispositivo não se perde", async () => {
  const original = globalThis.fetch;
  try {
    const server = applyBankrollPlacement({}, { input: bet(), timeZone: "Europe/Lisbon" });
    const storage = memory();
    saveBankroll(storage, server.snap as Parameters<typeof saveBankroll>[1]);
    saveBankrollBets(storage, [server.bet] as Parameters<typeof saveBankrollBets>[1]);
    await new Promise((resolve) => setTimeout(resolve, 5));
    down();
    await settleTipBankrollOnServer(storage, "t1", "lost");
    const second = await placeTipStakeOnServer(storage, bet({ tipId: "t2", matchId: "m2" }));
    assert.ok(second.ok, second.message);
    const current = server.payload as Record<string, unknown>;
    const next: Record<string, unknown> = {
      bankroll: loadBankroll(storage), betLedger: loadBetLedger(storage),
      bankrollBets: mergeById(current.bankrollBets, loadBankrollBets(storage), "id", 5000),
    };
    preserveCommittedBankroll(current, next);
    const bets = next.bankrollBets as Array<{ id: string; status: string }>;
    assert.deepEqual(bets.map((item) => [item.id, item.status]).sort(), [["t1", "lost"], ["t2", "open"]]);
    assert.equal((next.bankroll as { bankroll: number }).bankroll, 990);
  } finally { globalThis.fetch = original; }
});
