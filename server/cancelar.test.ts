import assert from "node:assert/strict";
import test from "node:test";
import { withoutCancelled, type Line, type LiveTip } from "../src/lib/conversa.ts";
import { cancelledLines, cancelLine } from "./cancelar.ts";
import type { Store } from "./memoria.ts";
import type { Bot } from "./telegram-cartoes.ts";

const memory = (): Store => { const kept = new Map<string, string>(); return { get: async <T,>(k: string) => (kept.has(k) ? (JSON.parse(kept.get(k)!) as T) : null), set: async (k, v) => { kept.set(k, JSON.stringify(v)); } }; };
test("cancelar uma aposta tira-a da app e do Telegram, com o resultado", async () => {
  const store = memory(), cards = memory(), gone: string[] = [];
  const send = (async (method: string, fields: Record<string, unknown>) => { gone.push(`${method} ${fields.chat_id}/${fields.message_id}`); return { ok: fields.message_id !== 9, id: null }; }) as Bot;
  await cards.set("enviados", { "7|Over 1,5": { em: 1, foto: true, chats: { a: 1, b: null }, fechos: { a: 2 } }, "multi|2026-12-30|1": { em: 1, foto: true, chats: { a: 5 }, fechos: { a: 9 } } }, 60);
  assert.deepEqual(await cancelLine("t:7|Over 1,5", { store, cards, send }), { telegram: 2, falhou: 0 });
  assert.deepEqual(gone, ["deleteMessage a/1", "deleteMessage a/2"]);
  assert.deepEqual(await cancelLine("n:2026-12-30|1", { store, cards, send }), { telegram: 0, falhou: 1 }, "só o resultado, que o Telegram já não deixa apagar");
  assert.deepEqual(await cancelledLines(store), ["t:7|Over 1,5", "n:2026-12-30|1"]);
  for (const bad of ["", "w:mensagem", "t:\n", "x".repeat(400)]) assert.equal(await cancelLine(bad, { store, cards, send }), null);
});
test("a aposta cancelada leva o fecho dela e deixa as outras linhas", () => {
  const aposta = { matchId: "7", market: "Over 1,5" } as LiveTip, line = (id: string, tipo: "aposta" | "fecho", a = aposta) => ({ id, em: "", dia: "", tipo, aposta: a }) as Line;
  const list = [line("t:7|Over 1,5", "aposta"), line("f:7|Over 1,5", "fecho"), line("t:8|1X", "aposta", { matchId: "8", market: "1X" } as LiveTip)];
  assert.deepEqual(withoutCancelled(list, ["t:7|Over 1,5"]).map((l) => l.id), ["t:8|1X"]);
  assert.deepEqual(withoutCancelled(list, ["f:7|Over 1,5"]).map((l) => l.id), ["t:7|Over 1,5", "t:8|1X"]);
});
