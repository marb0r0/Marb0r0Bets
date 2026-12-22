import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

type Side = { score: string; id: string; name: string };
const kickoff = () => new Date(Date.now() + 2 * 3_600_000).toISOString();

/** Corre o bot contra uma ESPN e um Telegram simulados. */
test("um prognóstico por jogo antes de começar e outro ao vivo só quando passa à frente", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bot-"));
  const saved = { cwd: process.cwd(), fetch: globalThis.fetch, env: { ...process.env } };
  process.chdir(dir);
  delete process.env.DATABASE_URL;
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: "1:teste", TELEGRAM_CHAT_ID: "123456", TELEGRAM_CHAT_IDS: "123456", TELEGRAM_DEFAULT_CHAT_ID: "123456" });
  const sent: string[] = [];
  let state = { phase: "pre", detail: "20:45", home: "0", away: "0" };
  const event = () => {
    const side = (homeAway: string, s: Side) => ({ homeAway, score: s.score, form: "WWDWL", team: { id: s.id, displayName: s.name } });
    const line = (v: string) => ({ close: { odds: v }, open: { odds: v } });
    return {
      id: "700001", date: state.phase === "pre" ? kickoff() : new Date(Date.now() - 3_600_000).toISOString(),
      status: { type: { state: state.phase, shortDetail: state.detail, detail: state.detail, completed: false } },
      competitions: [{
        competitors: [side("home", { score: state.home, id: "2250", name: "Sporting CP" }), side("away", { score: state.away, id: "12216", name: "Estoril" })],
        odds: [{ provider: { name: "DraftKings" }, overUnder: 2.5, moneyline: { home: line("-200"), draw: line("+320"), away: line("+550") } }],
      }],
    };
  };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("api.telegram.org")) {
      sent.push(JSON.parse(String(init?.body)).text);
      return Response.json({ ok: true, result: { message_id: sent.length } });
    }
    if (url.includes("scoreboard")) return Response.json({ events: url.includes("/por.1/") ? [event()] : [] });
    return Response.json({});
  }) as typeof fetch;
  try {
    const { runScheduledLiveScan, runScheduledPreMatchDigest } = await import("./handlers/telegram.ts");
    const cards = () => sent.filter((text) => text.includes("Sporting CP") && text.includes("Estoril"));
    await runScheduledPreMatchDigest();
    const first = cards().length;
    assert.ok(first >= 1, "o jogo é anunciado antes de começar");
    await runScheduledPreMatchDigest();
    await runScheduledPreMatchDigest();
    assert.equal(cards().length, first, "o mesmo jogo não volta a ser enviado");

    const live = async (detail: string, home: string, away: string) => {
      state = { phase: "in", detail, home, away };
      const before = sent.length;
      await runScheduledLiveScan();
      return sent.slice(before).filter((text) => text.includes("PROGNÓSTICO"));
    };
    assert.equal((await live("2'", "0", "0")).length, 0, "o apito inicial não gera mensagem");
    assert.equal((await live("20'", "1", "0")).length, 0, "um golo que confirma o prognóstico não gera mensagem");
    const overtaken = await live("65'", "1", "3");
    assert.equal(overtaken.length, 1);
    assert.match(overtaken[0], /Passou à frente/);
    assert.equal((await live("67'", "1", "3")).length, 0, "o novo prognóstico também só vai uma vez");
  } finally {
    process.chdir(saved.cwd);
    globalThis.fetch = saved.fetch;
    process.env = saved.env;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("sem base de dados e sem memória o bot cala-se em vez de repetir", async () => {
  const saved = { fetch: globalThis.fetch, env: { ...process.env } };
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: "1:teste", TELEGRAM_CHAT_ID: "123456", TELEGRAM_CHAT_IDS: "123456", DATABASE_URL: "postgres://u:p@invalido.localhost/db" });
  let messages = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (String(input).includes("api.telegram.org")) messages++;
    throw new Error("sem rede");
  }) as typeof fetch;
  try {
    const { runScheduledPreMatchDigest } = await import("./handlers/telegram.ts");
    const result = await runScheduledPreMatchDigest();
    assert.equal(result.reason, "memory_unavailable");
    assert.equal(messages, 0);
  } finally {
    globalThis.fetch = saved.fetch;
    process.env = saved.env;
  }
});
