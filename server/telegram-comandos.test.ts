import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

/** O que o Telegram recusaria numa mensagem MarkdownV2: um só carácter reservado sem escape e a mensagem não chega. */
function problems(text: string): string[] {
  const plain = text
    .replace(/\\[_*[\]()~`>#+\-=|{}.!\\]/g, "")
    .replace(/`[^`]*`/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^(\*\*)?>/gm, "")
    .replace(/\|\|$/gm, "");
  const found = [..."[]()~`>#+-=|{}.!"].filter((char) => plain.includes(char));
  for (const mark of ["*", "_"]) if ((plain.split(mark).length - 1) % 2) found.push(`${mark} por fechar`);
  if (text.length > 4096) found.push("mais de 4096 caracteres");
  return found;
}

const COMMANDS = ["/start", "/status", "/ev 3", "/ev", "/picks", "/live", "/hoje", "/resumo", "/stats", "/estudo", "/auditoria", "/grupo", "/ajuda", "/stop"];

test("todos os comandos respondem com uma mensagem que o Telegram aceita", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bot-"));
  const saved = { cwd: process.cwd(), fetch: globalThis.fetch, env: { ...process.env } };
  process.chdir(dir);
  delete process.env.DATABASE_URL;
  Object.assign(process.env, { TELEGRAM_BOT_TOKEN: "1:teste", TELEGRAM_WEBHOOK_SECRET: "segredo-de-teste-com-tamanho", APP_PUBLIC_URL: "https://marb0r0-bets.vercel.app" });
  const line = (v: string) => ({ close: { odds: v }, open: { odds: v } });
  const event = (id: string, state: string, home: string, away: string) => ({
    id, date: new Date(Date.now() + (state === "pre" ? 7_200_000 : -3_000_000)).toISOString(),
    status: { type: { state, shortDetail: "50'", detail: "50'", completed: false } },
    competitions: [{
      competitors: [["home", home, "2250"], ["away", away, "12216"]].map(([homeAway, name, team]) => ({ homeAway, score: "1", form: "WWDWL", team: { id: team, displayName: name } })),
      odds: [{ provider: { name: "DraftKings" }, overUnder: 2.5, moneyline: { home: line("-200"), draw: line("+320"), away: line("+550") } }],
    }],
  });
  let sent: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("api.telegram.org")) {
      sent.push(JSON.parse(String(init?.body)).text);
      return Response.json({ ok: true, result: { message_id: 1 } });
    }
    if (url.includes("scoreboard")) return Response.json({ events: url.includes("/por.1/") ? [event("1", "pre", "St. Pauli (B)", "1. FC Köln"), event("2", "in", "Sporting CP", "Estoril-Praia")] : [] });
    return Response.json({});
  }) as typeof fetch;
  try {
    const { default: handler } = await import("./handlers/telegram.ts");
    const failures: string[] = [];
    let chat = 9000;
    for (const text of COMMANDS) {
      sent = [];
      let status = 0;
      const res = { setHeader() {}, status(code: number) { status = code; return this; }, json() { return this; }, send() { return this; }, end() { return this; } };
      await handler({
        method: "POST", query: { action: "webhook" }, url: "/api/telegram/webhook",
        headers: { "x-telegram-bot-api-secret-token": "segredo-de-teste-com-tamanho" },
        body: { message: { text, chat: { id: ++chat } } },
      } as never, res as never);
      if (process.env.VER) console.log(`\n### ${text} (${status})\n${sent.join("\n---\n")}`);
      if (status !== 200) failures.push(`${text}: ${status}`);
      if (!sent.length) failures.push(`${text}: sem resposta`);
      for (const message of sent) for (const problem of problems(message)) failures.push(`${text}: ${problem}`);
    }
    assert.deepEqual(failures, []);
  } finally {
    process.chdir(saved.cwd);
    globalThis.fetch = saved.fetch;
    process.env = saved.env;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
