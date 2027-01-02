import assert from "node:assert/strict";
import test from "node:test";
import { responder } from "../src/lib/assistente.ts";
import { accessRepo, memoryRepo, resetAccess } from "./acessos.ts";
import { answer, askAi, strip } from "./assistente.ts";
import { createSessionToken, getSessionCookieName } from "./auth.ts";
import { changeAccount } from "./contas.ts";
import { answerPerson, askAdmin, cleanText, dropConversation, duvidasRepo, loadLessons, memoryDuvidas, resetDuvidas, teach, unteach, type DuvidasRepo } from "./duvidas.ts";
import handler from "./handlers/duvidas.ts";

process.env.APP_SESSION_SECRET ||= "segredo-de-teste-com-mais-de-32-caracteres"; process.env.APP_ACCESS_PASSWORD ||= "uma-senha-de-teste-comprida"; delete process.env.DATABASE_URL; delete process.env.GROQ_API_KEY;
const never = () => new Promise<never>(() => undefined), boom = async () => { throw new Error("avaria"); };
async function call(papel: "admin" | "user" | null, body?: object, url = "/api/duvidas", conta?: string): Promise<{ code: number; json: Record<string, any> }> {
  let code = 200, json = {}; const query = Object.fromEntries(new URL(url, "http://localhost").searchParams);
  const res = { setHeader() {}, status(n: number) { code = n; return res; }, json(v: object) { json = v; return res; }, end() {} };
  await handler({ method: body ? "POST" : "GET", url, query, body, headers: { host: "localhost", origin: "http://localhost", ...(papel ? { cookie: `${getSessionCookieName()}=${createSessionToken(papel, 3600, Date.now(), conta)}` } : {}) } } as never, res as never);
  return { code, json };
}
const setup = async () => { resetAccess(memoryRepo()); resetDuvidas(memoryDuvidas()); for (const [id, chave] of [["conta-rita", "rita"], ["conta-nuno", "nuno"]]) await accessRepo().addAccount({ id, chave, nome: chave, hash: "", criada: 1, ativa: true }); };

test("o assistente responde com tudo avariado, parado ou em falta", async () => {
  for (const broken of [boom, never] as Array<() => Promise<never>>) {
    const r = await answer("como mudo a password", true, { facts: broken, lessons: broken, ai: broken, espera: 20 }); assert.equal(r.tema, "senha");
    const no = await answer("pergunta sem sentido nenhum xpto", true, { facts: broken, lessons: broken, ai: broken, espera: 20 }); assert.equal(no.tema, "nao-sei"); assert.equal(no.admin, true);
  }
});
test("com a base de dados parada o assistente continua, e o resto diz que não dá", async () => {
  await setup(); resetDuvidas(new Proxy({} as DuvidasRepo, { get: () => boom })); const err = console.error; console.error = () => undefined;
  const ok = await call("user", { acao: "perguntar", texto: "o que é a odd" }, undefined, "conta-rita"); assert.equal(ok.code, 200); assert.equal(ok.json.resposta.tema, "odd");
  assert.equal((await call("user", { acao: "administrador", texto: "ajuda por favor" }, undefined, "conta-rita")).code, 503); console.error = err;
});
test("a IA externa só ajuda quando há chave, e as falhas dela não se notam", async () => {
  assert.equal(await askAi("x", []), null);
  process.env.GROQ_API_KEY = "gsk_chave_de_teste_sem_valor"; const warn = console.warn; console.warn = () => undefined;
  const reply = (content: unknown, status = 200) => (async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status })) as typeof fetch, day = Date.parse("2030-01-01T10:00:00Z");
  try {
    assert.equal(await askAi("x", [], day, reply("Sim, dá para isso na app.")), "Sim, dá para isso na app.");
    for (const bad of [reply("NAO_SEI"), reply("vai a https://mau.example agora"), reply(null), reply("texto longo que chega", 429), boom as never]) assert.equal(await askAi("x", [], day, bad), null);
    let calls = 0; const count = (async () => { calls++; return new Response("{}"); }) as typeof fetch; for (let i = 0; i < 120; i++) await askAi("x", [], day + 86_400_000, count);
    assert.equal(calls, 80, "pára antes do limite grátis");
    let sent = ""; await askAi("sou a rita@example.com, 912 345 678", [], day + 2 * 86_400_000, (async (_u: unknown, o: RequestInit) => { sent = String(o.body); return new Response("{}"); }) as typeof fetch); assert.doesNotMatch(sent, /rita@|912 345/);
  } finally { delete process.env.GROQ_API_KEY; console.warn = warn; }
  assert.equal(strip("liga 912345678"), "liga [número]");
});
test("da pergunta à resposta do administrador, com o aviso de mensagem nova", async () => {
  await setup(); const rita = "conta-rita";
  assert.equal((await call("user", { acao: "administrador", texto: "O jogo do Benfica está mal", antes: ["resultado errado"] }, undefined, rita)).code, 200);
  assert.equal((await call("admin", undefined, "/api/duvidas?novas=1")).json.novas, true);
  const box = await call("admin"); assert.equal(box.json.fios.length, 1); assert.equal(box.json.fios[0].nome, "rita");
  const open = await call("admin", undefined, "/api/duvidas?fio=c-conta-rita"); assert.deepEqual(open.json.mensagens[0].antes, ["resultado errado"]); assert.equal((await call("admin", undefined, "/api/duvidas?novas=1")).json.novas, false);
  assert.equal((await call("admin", { acao: "responder", fio: "c-conta-rita", texto: "Já corrigi." })).code, 200); assert.equal((await call("user", undefined, "/api/duvidas?novas=1", rita)).json.novas, true);
  const mine = await call("user", undefined, undefined, rita); assert.deepEqual(mine.json.mensagens.map((m: { texto: string }) => m.texto), ["O jogo do Benfica está mal", "Já corrigi."]); assert.equal((await call("user", undefined, "/api/duvidas?novas=1", rita)).json.novas, false);
});
test("ninguém chega à conversa de outra pessoa nem às ações do administrador", async () => {
  await setup(); await askAdmin({ id: "c-conta-rita", nome: "rita", conta: "conta-rita" }, "segredo da rita", []);
  assert.equal((await call(null)).code, 401);
  const other = await call("user", undefined, "/api/duvidas?fio=c-conta-rita", "conta-nuno"); assert.equal(JSON.stringify(other.json).includes("segredo"), false);
  for (const acao of ["responder", "fechar", "ensinar", "esquecer"]) assert.equal((await call("user", { acao, fio: "c-conta-rita", texto: "olá a todos", pergunta: "uma pergunta", id: "x" }, undefined, "conta-nuno")).code, 403, acao);
  await call("user", { acao: "apagar", fio: "c-conta-rita" }, undefined, "conta-nuno"); assert.equal((await duvidasRepo().mensagens("c-conta-rita")).length, 1, "só apaga a dela");
});
test("apagar a conta apaga a conversa, e uma conversa antiga sai sozinha", async () => {
  await setup(); await askAdmin({ id: "c-conta-rita", nome: "rita", conta: "conta-rita" }, "olá", []); await changeAccount("apagar", "conta-rita"); assert.equal((await duvidasRepo().fios()).length, 0); assert.equal((await duvidasRepo().mensagens("c-conta-rita")).length, 0);
  await askAdmin({ id: "c-conta-nuno", nome: "nuno" }, "antiga", [], Date.now() - 181 * 86_400_000); assert.equal((await call("admin")).json.fios.length, 0);
});
test("só avisa uma vez por cada leva de mensagens", async () => {
  await setup(); const own = { id: "c-conta-rita", nome: "rita" };
  assert.deepEqual([(await askAdmin(own, "um", [])).primeira, (await askAdmin(own, "dois", [])).primeira], [true, false]);
  assert.deepEqual([(await answerPerson(own.id, "a"))?.primeira, (await answerPerson(own.id, "b"))?.primeira], [true, false]); assert.equal(await answerPerson("c-nao-existe", "x"), null);
});
test("o que o administrador ensina fica, substitui o antigo e apaga-se", async () => {
  await setup(); const q = "posso ver a app na televisão";
  await teach("Dá para ver na televisão?", "Ainda não."); await teach("dá para ver na televisão?", "Sim, pelo navegador."); const list = await loadLessons(); assert.equal(list.length, 1);
  assert.equal((await answer(q, true, { facts: async () => ({}) })).texto, "Sim, pelo navegador."); await unteach(list[0].id); assert.equal(responder(q, {}, await loadLessons()).sabe, false);
});
test("limpa o texto e corta o que é comprido de mais", () => { assert.equal(cleanText(" a\u0000b\n\n\n\nc "), "ab\n\nc"); assert.equal(cleanText("x".repeat(5000)).length, 1000); assert.equal(cleanText({}), ""); });
test("mais de 10 mensagens seguidas ao administrador são travadas", async () => {
  await setup(); resetDuvidas(memoryDuvidas()); const cookie = "conta-nuno"; let last = 200; const token = createSessionToken("user", 3600, Date.now(), cookie);
  for (let i = 0; i < 12; i++) { let code = 200; const res = { setHeader() {}, status(n: number) { code = n; return res; }, json() { return res; }, end() {} }; await handler({ method: "POST", url: "/api/duvidas", query: {}, body: { acao: "administrador", texto: "mais uma" }, headers: { host: "localhost", origin: "http://localhost", cookie: `${getSessionCookieName()}=${token}` } } as never, res as never); last = code; }
  assert.equal(last, 429); await dropConversation("c-conta-nuno");
});

test("o que o assistente não soube chega ao administrador sem nome, e sai quando se ensina", async () => {
  await setup(); const ask = (texto: string, papel: "user" | "admin" = "user") => call(papel, { acao: "perguntar", texto }, undefined, papel === "user" ? "conta-rita" : undefined), box = async () => (await call("admin")).json.faltas as Array<{ id: string; pergunta: string; vezes: number }>;
  await ask("Qual a capital da Mongólia?"); await ask("qual a capital da mongolia"); await ask("receita de bacalhau para rita@example.com 912345678"); await ask("o que é a odd"); await ask("quantos planetas existem no céu", "admin");
  const list = await box(); assert.deepEqual(list.map((f) => f.vezes), [2, 1]); assert.equal(/rita|9123/.test(JSON.stringify(list)), false);
  assert.equal((await call("user", { acao: "ignorar", id: list[0].id }, undefined, "conta-rita")).code, 403);
  assert.equal((await call("admin", { acao: "ensinar", pergunta: list[0].pergunta, texto: "É Ulan Bator.", falta: list[0].id })).code, 200); assert.equal((await ask("qual a capital da Mongólia")).json.resposta.texto, "É Ulan Bator.");
  await call("admin", { acao: "ignorar", id: list[1].id }); assert.deepEqual(await box(), []);
});
test("sem base de dados, não saber responder continua a ter resposta", async () => {
  await setup(); resetDuvidas(new Proxy({} as DuvidasRepo, { get: () => boom }));
  const r = await call("user", { acao: "perguntar", texto: "quantos planetas existem no céu" }, undefined, "conta-rita"); assert.equal(r.code, 200); assert.equal(r.json.resposta.tema, "nao-sei");
});
