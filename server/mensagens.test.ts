import assert from "node:assert/strict";
import test from "node:test";
import { cleanMessage } from "../src/lib/mensagens.ts";
import { createSessionToken, getSessionCookieName } from "./auth.ts";
import conversaHandler from "./handlers/conversa.ts";
import type { ApiRequest, ApiResponse } from "./http-utils.ts";
import type { Store } from "./memoria.ts";
import { postMessage, readMessages, removeMessage } from "./mensagens.ts";
import type { Bot } from "./telegram-cartoes.ts";

const memory = (): Store => { const kept = new Map<string, string>(); return { get: async <T,>(k: string) => (kept.has(k) ? (JSON.parse(kept.get(k)!) as T) : null), set: async (k, v) => { kept.set(k, JSON.stringify(v)); } }; };
test("uma mensagem aparece na app, segue uma vez para cada conversa e apaga-se nos dois sítios", async () => {
  const store = memory(), calls: Array<[string, Record<string, unknown>]> = [], send: Bot = async (method, fields) => { calls.push([method, fields]); return { ok: true, id: calls.length }; };
  const options = { store, send, targets: async () => [{ chatId: "111111" }, { chatId: "222222" }] };
  const sent = await postMessage({ id: "msg-12345678", texto: "  Olá!\nHoje há jogo.  " }, options);
  assert.equal(sent?.telegram, 2);
  assert.equal(calls[0][1].text, "💬 Olá!\nHoje há jogo.");
  assert.equal((await postMessage({ id: "msg-12345678", texto: "Olá!" }, options))?.telegram, 2);
  assert.equal(calls.length, 2, "repetir o mesmo envio não chega duas vezes");
  const [shown] = await readMessages(store);
  assert.deepEqual(Object.keys(shown), ["id", "em", "texto"], "as conversas do Telegram nunca saem do servidor");
  await postMessage({ id: "msg-abcdefgh", texto: "Do bot" }, { ...options, from: "111111" });
  assert.equal(calls.length, 3, "quem a escreveu no bot não a recebe outra vez");
  assert.equal(await removeMessage("msg-12345678", options), true);
  assert.deepEqual(calls.slice(3).map(([method, f]) => [method, f.message_id]), [["deleteMessage", 1], ["deleteMessage", 2]]);
  assert.equal((await readMessages(store)).length, 1);
  assert.equal(await removeMessage("nao-existe", options), false);
  for (const bad of ["", "   ", "a".repeat(1001), 5, null]) assert.equal(cleanMessage(bad), null);
  assert.equal(await postMessage({ id: "x", texto: "Olá" }, options), null);
});
test("só a conta de administrador escreve ou apaga", async () => {
  const keep = { ...process.env };
  Object.assign(process.env, { APP_ACCESS_PASSWORD: "palavra-de-teste-1", APP_USER_PASSWORD: "palavra-de-teste-2", APP_SESSION_SECRET: "s".repeat(40) });
  delete process.env.TELEGRAM_BOT_TOKEN;
  const ask = async (method: string, cookie?: string, origin = "https://app.exemplo") => {
    let status = 0;
    const res = { setHeader: () => undefined, status(code: number) { status = code; return this; }, json: () => undefined, end: () => undefined } as unknown as ApiResponse;
    await conversaHandler({ method, headers: { host: "app.exemplo", origin, "content-type": "application/json", ...(cookie ? { cookie } : {}) }, query: { mensagem: "nada" }, body: { id: "msg-99999999", texto: "Olá" } } as unknown as ApiRequest, res);
    return status;
  };
  try {
    const as = (role: "admin" | "user") => `${getSessionCookieName()}=${createSessionToken(role, undefined, undefined, role === "user" ? "conta-de-teste" : undefined)}`;
    for (const method of ["POST", "DELETE"]) {
      assert.equal(await ask(method), 401);
      assert.equal(await ask(method, as("user")), 403);
      assert.equal(await ask(method, as("admin"), "https://outro.exemplo"), 403);
    }
    assert.equal(await ask("POST", as("admin")), 200);
    assert.equal(await ask("DELETE", as("admin")), 404);
  } finally { for (const key of Object.keys(process.env)) if (!(key in keep)) delete process.env[key]; Object.assign(process.env, keep); }
});
