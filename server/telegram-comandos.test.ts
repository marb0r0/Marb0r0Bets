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

const COMMANDS = ["/start", "/status", "/ev 3", "/ev", "/picks", "/live", "/alertas", "/hoje", "/resumo", "/stats", "/estudo", "/auditoria", "/grupo", "/ajuda", "/stop", "/jogo Köln", "/jogo Inexistente", "/jogo", "/registo", "/contagem", "🧮 Contagem", "/modalidades", "/modalidades tenis", "/epoca", "/epoca Marte", "/duelo Benfica - St. Pauli", "/duelo", "/duelo Nada", "🎯 Escolhas do dia"];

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
  let sent: string[] = [], menus = 0, keyboards = 0, inline = 0, webhooks = 0;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Lisbon" });
  const pick = (tier: string, won?: boolean) => ({ day: today, tier, matchId: tier, match: "St. Pauli (B) – 1. FC Köln", kickoff: new Date(Date.now() + (won === undefined ? 60_000 : -7_200_000)).toISOString(), market: "1X", title: "St. Pauli (B) ou empate", probability: 0.8, odds: 1.25, ...(won === undefined ? {} : { won, score: "1–0" }) });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("api.telegram.org")) {
      const body = JSON.parse(String(init?.body));
      if (url.endsWith("/setMyCommands")) menus += 1;
      else if (url.endsWith("/getWebhookInfo")) return Response.json({ ok: true, result: { url: "https://marb0r0-bets.vercel.app/api/telegram/webhook", allowed_updates: ["message"] } });
      else if (url.endsWith("/setWebhook")) { webhooks += 1; assert.ok(body.allowed_updates.includes("callback_query")); }
      else if (url.endsWith("/answerCallbackQuery")) { /* só para o botão parar de rodar */ }
      // Os cartões seguem sem formatação: aí os sinais não estragam nada.
      else { sent.push(body.parse_mode ? body.text : String(body.text ?? "").replace(/[^\p{L}\d\s]/gu, "")); if (body.reply_markup?.keyboard) keyboards += 1; if (body.reply_markup?.inline_keyboard) inline += 1; }
      return Response.json({ ok: true, result: { message_id: 1 } });
    }
    if (url.endsWith("/clubes.json")) return Response.json({ em: "x", clubes: { "por|Benfica": [1880, 70], "ger|St. Pauli": [1500, 60] } });
    if (url.endsWith("/contagem.json")) return Response.json({ em: "x", dias: { [today]: { f: [15, 9, 4], m: [12, 0, 0] } } });
    if (url.endsWith("/escolhas-modalidades.json")) return Response.json({ em: "x", desde: "x", escolhas: [{ ...pick("normais", true), sport: "basketball", liga: "NBA (Leste)" }, { ...pick("cautelosas"), sport: "tennis", liga: "ATP" }] });
    if (url.endsWith("/epoca.json")) return Response.json({ em: "x", ligas: { "por.1": [{ equipa: "Benfica (B)", jogos: 15, pontos: 40, golos: 20, fim: 80, zonas: { titulo: 0.6, topo: 0.99, descida: 0 } }, { equipa: "A.F.S.", jogos: 15, pontos: 9, golos: -20, fim: 25, zonas: { titulo: 0, topo: 0, descida: 0.995 } }] } });
    if (url.endsWith("/escolhas.json")) return Response.json({ em: "x", desde: "x", escolhas: [pick("cautelosas"), pick("normais", true), pick("arriscadas", false)] });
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
    assert.ok(inline >= 4, "escolhas, modalidades e contagem levam botões na mensagem");
    const { handleCallback, ensureButtons } = await import("./handlers/telegram/botoes.ts");
    const tap = async (data: string) => { sent = []; const done = await handleCallback({ id: "1", data, message: { message_id: 5, chat: { id: 9001 } } }); for (const message of sent) for (const problem of problems(message)) failures.push(`${data}: ${problem}`); return [done, sent.length]; };
    for (const data of ["p", "p:normais", "p:arriscadas", "m", "m:cautelosas", "m:arriscadas", "c:f", "c:m", "c:tudo"]) assert.deepEqual(await tap(data), [true, 1], data);
    assert.deepEqual(await tap("x:1"), [false, 0]);
    assert.deepEqual(await tap("p:constructor"), [false, 0]);
    assert.equal(await ensureButtons(), true);
    assert.equal(webhooks, 1);
    assert.deepEqual(failures, []);
    assert.ok(menus === 1 && keyboards === 2, "o menu e os botões vão no /start; os botões também na ajuda");
  } finally {
    process.chdir(saved.cwd);
    globalThis.fetch = saved.fetch;
    process.env = saved.env;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
