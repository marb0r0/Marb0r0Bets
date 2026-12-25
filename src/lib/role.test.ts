import assert from "node:assert/strict";
import test from "node:test";
import { placeTipStakeOnServer, settleTipBankrollOnServer } from "./bankroll-remote.ts";
import { loadBankrollBets } from "./bankroll.ts";
import { applyRole, isAdmin } from "./role.ts";
import { fetchClosingLinesMap, hydrateFromServer, pushStateToServer, trackBoardClosingLines } from "./server-sync.ts";

function memory(start: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(start));
  return {
    get length() { return data.size; }, key: (i: number) => [...data.keys()][i] ?? null, clear: () => data.clear(),
    getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k),
  };
}

test("cada acesso tem os seus dados no mesmo browser", () => {
  const storage = memory({ "marb0ro-bets:slip:v1": "admin", "marb0ro-bets:historical-results:v1": "jogos", "marb0ro-tema": "dark" });
  assert.equal(applyRole("admin", storage), false);
  assert.equal(applyRole("user", storage), true);
  assert.equal(isAdmin(), false);
  assert.equal(storage.getItem("marb0ro-bets:slip:v1"), null);
  assert.equal(storage.getItem("marb0ro-bets:historical-results:v1"), "jogos");
  assert.equal(applyRole("user", storage), false);
  storage.setItem("marb0ro-bets:slip:v1", "utilizador");
  assert.equal(applyRole("admin", storage), true);
  assert.equal(storage.getItem("marb0ro-bets:slip:v1"), "admin");
  applyRole("user", storage);
  assert.equal(storage.getItem("marb0ro-bets:slip:v1"), "utilizador");
  applyRole("admin", storage);
});

test("o utilizador normal aposta só no seu dispositivo, sem tocar na conta do admin", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => { calls++; return Response.json({}); }) as typeof fetch;
  const storage = memory();
  try {
    applyRole("user", storage);
    const placed = await placeTipStakeOnServer(storage, { tipId: "t1", matchId: "m1", match: "A vs B", market: "1", selection: "A", odds: 2, stakePct: 0.01 });
    assert.ok(placed.ok, placed.message);
    assert.doesNotMatch(placed.message, /base de dados/);
    assert.equal((await settleTipBankrollOnServer(storage, "t1", "won")).ok, true);
    assert.equal(loadBankrollBets(storage)[0].status, "won");
    assert.equal(await pushStateToServer(storage), true);
    assert.equal((await hydrateFromServer(storage)).synced, true);
    await trackBoardClosingLines([{ id: "m1", phase: "in", kickoff: "2026-01-01T00:00:00Z" } as never]);
    await fetchClosingLinesMap();
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = original;
    applyRole("admin", storage);
  }
});

test("as equipas seguidas servem os dois acessos e voltam de onde tinham ficado", () => {
  const data = new Map<string, string>([["marb0ro-perfil", "admin"], ["perfil:user:marb0ro-bets:favoritos:v1", '[{"name":"Sporting CP"}]'], ["marb0ro-bets:favoritos:v1", "[]"]]);
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); }, key: (i: number) => [...data.keys()][i] ?? null, get length() { return data.size; } } as unknown as Storage;
  applyRole("admin", storage);
  assert.match(data.get("marb0ro-bets:favoritos:v1") ?? "", /Sporting/);
  applyRole("user", storage);
  assert.match(data.get("marb0ro-bets:favoritos:v1") ?? "", /Sporting/);
});
