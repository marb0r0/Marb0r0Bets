import test from "node:test";
import assert from "node:assert/strict";
import { cleanCode, copySettings, mergeValues, newCode, open, seal, syncCopy } from "./copia.ts";

const box = (start: Record<string, string> = {}) => { const m = new Map(Object.entries(start)); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
const bets = (...rows: object[]) => JSON.stringify(rows);
test("só o código certo abre a cópia", async () => {
  const code = newCode(), other = newCode();
  assert.equal(cleanCode(code.toLowerCase().replace(/-/g, " ")), code);
  assert.equal(cleanCode("ABC"), null);
  const { id, dados } = await seal({ "stake:v1": "10", estranho: "x" }, code);
  assert.match(id, /^[0-9a-f]{64}$/);
  assert.deepEqual(await open(dados, code), { "stake:v1": "10" });
  assert.equal(await open(dados, other), null);
  assert.ok(!dados.includes(code) && !id.includes(code));
});
test("junta as apostas dos dois aparelhos e fica com a versão já decidida", () => {
  const out = mergeValues({ "bet-ledger:v1": bets({ id: "1", status: "pending" }, { id: "2", status: "won" }), "stake:v1": "20" }, { "bet-ledger:v1": bets({ id: "1", status: "lost" }, { id: "3", status: "pending" }), "stake:v1": "10" }, { "stake:v1": "10" });
  const rows = JSON.parse(out["bet-ledger:v1"]) as Array<{ id: string; status: string }>;
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.id, r.status])), { "1": "lost", "2": "won", "3": "pending" });
  assert.equal(out["stake:v1"], "20");
  assert.equal(mergeValues({ "stake:v1": "10" }, { "stake:v1": "30" }, { "stake:v1": "10" })["stake:v1"], "30", "quem não mexeu recebe a mudança do outro");
});
test("passa de um aparelho para outro e volta sem ficar a mudar para sempre", async () => {
  const server = new Map<string, { em: number; dados: string }>(), real = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") { const b = JSON.parse(String(init.body)); server.set(b.id, { em: b.em, dados: b.dados }); return Response.json({ ok: true }); }
    return Response.json({ copia: server.get(new URL(url, "https://x").searchParams.get("id")!) ?? null });
  }) as typeof fetch;
  try {
    const code = newCode(), a = box({ "marb0ro-bets:bet-ledger:v1": bets({ id: "1", status: "pending" }) }), b = box({ "marb0ro-bets:bet-ledger:v1": bets({ id: "2", status: "pending" }) });
    assert.equal((await syncCopy(b, code, true)).estado, "sem-copia");
    assert.deepEqual(await syncCopy(a, code), { estado: "guardada", mudou: false });
    assert.equal((await syncCopy(b, code, true)).mudou, true);
    assert.equal((await syncCopy(a, code)).mudou, true);
    assert.deepEqual([await syncCopy(a, code), await syncCopy(b, code)], [{ estado: "igual", mudou: false }, { estado: "igual", mudou: false }]);
    assert.equal(a.m.get("marb0ro-bets:bet-ledger:v1"), b.m.get("marb0ro-bets:bet-ledger:v1"));
    assert.equal(copySettings(a)?.codigo, code);
  } finally { globalThis.fetch = real; }
});
