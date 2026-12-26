import test from "node:test";
import assert from "node:assert/strict";
import type { Store } from "./memoria.ts";
import { clearReserve, readReserve, writeReserve } from "./reserva.ts";
import { lastSession, rememberSession } from "../src/lib/role.ts";

const memory = (): Store => { const data = new Map<string, string>(); return { get: async <T>(k: string) => (data.has(k) ? (JSON.parse(data.get(k)!) as T) : null), set: async (k, v) => { data.set(k, JSON.stringify(v)); } }; };
const merge = (a: Record<string, unknown>, b: Record<string, unknown>) => ({ ...a, ...b }), same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
test("guarda só o que é da pessoa, sobe a revisão só quando muda e esquece no fim", async () => {
  const at = memory();
  assert.equal(await readReserve(at), null);
  const first = await writeReserve({ betLedger: [{ id: "1" }], forecasts: ["grande"] }, merge, same, at);
  assert.equal(first?.rev, 1);
  assert.deepEqual((await readReserve(at))?.payload, { betLedger: [{ id: "1" }] });
  assert.equal((await writeReserve({ betLedger: [{ id: "1" }] }, merge, same, at))?.rev, 1);
  assert.equal((await writeReserve({ stake: 5 }, merge, same, at))?.rev, 2);
  await clearReserve(at);
  assert.equal(await readReserve(at), null);
});
test("não diz que guardou se a memória não ficou com os dados", async () => {
  assert.equal(await writeReserve({ stake: 5 }, merge, same, { get: async () => null, set: async () => undefined }), null);
});
test("a última sessão vale uma semana e apaga-se ao sair", () => {
  const m = new Map<string, string>(), box = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
  rememberSession(box, "user", 0);
  assert.equal(lastSession(box, 6 * 86_400_000), "user");
  assert.equal(lastSession(box, 8 * 86_400_000), null);
  rememberSession(box, null);
  assert.equal(lastSession(box, 0), null);
});
