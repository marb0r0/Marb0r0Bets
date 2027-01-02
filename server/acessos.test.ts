import assert from "node:assert/strict";
import test from "node:test";
import { changeControls, controlsNow, deviceOf, memoryRepo, recommendationsPaused, refreshControls, resetAccess } from "./acessos.ts";
import { createSessionToken, sessionRole } from "./auth.ts";
import { codeAt, matchingStep, validKey } from "./codigo.ts";
import admin from "./handlers/admin.ts";
import auth from "./handlers/auth.ts";
import { ownerDevices, pushAdminEntry, readDevice, register } from "./avisos.ts";
import { accountKey, cleanName, newPassword } from "./contas.ts";
import { sharedStore } from "./memoria.ts";
import { confirmSignup, resendCode } from "./registo.ts";

const KEY = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", ADMIN = "palavra-passe-do-admin", USER = "seguidores";
const CHROME = "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140.0 Safari/537.36";
type Answer = { code: number; body: Record<string, any>; cookie: string; raw: string };
let address = 0;
async function call(handler: typeof auth, url: string, more: { method?: string; body?: unknown; cookie?: string; ip?: string; origin?: string } = {}): Promise<Answer> {
  const out: Answer = { code: 0, body: {}, cookie: "", raw: "" };
  const res = { setHeader(name: string, value: string) { if (name === "Set-Cookie") { out.raw = value; out.cookie = value.split(";")[0]; } }, status(code: number) { out.code = code; return this; }, json(body: Record<string, unknown>) { out.body = body; return this; } };
  await handler({ method: more.method ?? "GET", url, body: more.body, headers: { host: "app.test", origin: more.origin ?? "https://app.test", "user-agent": CHROME, "x-vercel-ip-country": "PT", "x-forwarded-for": more.ip ?? `10.0.0.${++address}`, ...(more.cookie ? { cookie: more.cookie } : {}) } } as never, res as never);
  return out;
}
const login = (role: "admin" | "user", password: string, more: object = {}, ip?: string) => call(auth, "/api/auth/login", { method: "POST", body: { ...(role === "admin" ? { nome: "admin" } : {}), password, ...more }, ip });
const session = async (cookie: string) => (await call(auth, "/api/auth/session", { cookie })).body;
const act = (cookie: string, body: object, origin?: string) => call(admin, "/api/admin", { method: "POST", cookie, body, origin });
async function withApp(run: () => Promise<void>) {
  const saved = { ...process.env };
  for (const k of ["DATABASE_URL", "VERCEL", "VERCEL_ENV", "APP_ACCESS_PASSWORD_HASH", "APP_USER_PASSWORD_HASH", "APP_ADMIN_TOTP_SECRET", "EMAIL_LIGADO", "BREVO_API_KEY", "EMAIL_REMETENTE", "APP_ADMIN_EMAIL"]) delete process.env[k];
  Object.assign(process.env, { NODE_ENV: "development", APP_ACCESS_PASSWORD: ADMIN, APP_USER_PASSWORD: USER, APP_SESSION_SECRET: "s".repeat(40) });
  resetAccess(memoryRepo());
  await refreshControls(Date.now(), true);
  // Quase todos os testes usam a palavra-passe comum, que de origem está desligada.
  await changeControls({ geral: true });
  try { await run(); } finally { process.env = saved; resetAccess(); await changeControls({ fechado: false, desde: { admin: 0, user: 0 }, fora: {} }); resetAccess(); }
}

test("o código do segundo passo segue a norma (RFC 6238) e aceita só um passo de atraso", () => {
  assert.equal(codeAt(KEY, Math.floor(59 / 30)), "287082");
  assert.equal(codeAt(KEY, Math.floor(1111111109 / 30)), "081804");
  assert.equal(codeAt(KEY, Math.floor(20000000000 / 30)), "353130");
  const now = 1111111109_000, step = Math.floor(now / 30_000);
  assert.equal(matchingStep(KEY, "081 804", now), step);
  assert.equal(matchingStep(KEY, codeAt(KEY, step - 1), now), step - 1);
  assert.equal(matchingStep(KEY, codeAt(KEY, step - 2), now), null);
  for (const bad of ["", "08180", "abcdef", undefined, 81804]) assert.equal(matchingStep(KEY, bad, now), null);
  assert.deepEqual([validKey("ABC"), validKey("ABCDEFGHIJKLMNO1"), validKey(KEY)], [false, false, true]);
});

test("entra, aparece na lista e deixa de valer quando o administrador a termina", () => withApp(async () => {
  const boss = await login("admin", ADMIN), user = await login("user", USER);
  assert.deepEqual([boss.code, user.code], [200, 200]);
  assert.match(user.raw, /Max-Age=604800/); assert.match(user.raw, /HttpOnly/);
  const page = (await call(admin, "/api/admin", { cookie: boss.cookie })).body;
  assert.deepEqual(page.sessoes.map((s: any) => [s.papel, s.aparelho, s.pais, s.minha]).sort(), [["admin", "Chrome, Windows", "PT", true], ["user", "Chrome, Windows", "PT", false]]);
  assert.ok(!JSON.stringify(page).includes("10.0.0."), "o endereço de internet não se guarda");
  assert.ok(!JSON.stringify(page).includes(user.cookie.split(".")[1]), "o número da sessão não sai do servidor");
  const other = page.sessoes.find((s: any) => s.papel === "user"), mine = page.sessoes.find((s: any) => s.minha);
  assert.equal((await act(boss.cookie, { acao: "terminar", id: mine.id })).code, 400);
  assert.equal((await act(boss.cookie, { acao: "terminar", id: other.id })).code, 200);
  assert.equal((await session(user.cookie)).authenticated, false);
  assert.equal((await session(boss.cookie)).authenticated, true);
  assert.equal((await login("user", USER)).code, 200, "pode voltar a entrar");
}));

test("um utilizador e um pedido de outro sítio não chegam aos controlos", () => withApp(async () => {
  const user = await login("user", USER), boss = await login("admin", ADMIN);
  assert.equal((await call(admin, "/api/admin")).code, 401);
  assert.equal((await call(admin, "/api/admin", { cookie: user.cookie })).code, 403);
  assert.equal((await act(user.cookie, { acao: "terminar-outras" })).code, 403);
  assert.equal((await act(boss.cookie, { acao: "terminar-outras" }, "https://outro.test")).code, 403);
  assert.equal((await session(boss.cookie)).authenticated, true);
}));

test("fechar a entrada tira os utilizadores e deixa o administrador", () => withApp(async () => {
  const boss = await login("admin", ADMIN), user = await login("user", USER);
  await act(boss.cookie, { acao: "controlos", controlos: { fechado: true, aviso: " Voltamos às 20h ", esconder: ["multiplas", "resultados", "x"] } });
  assert.equal((await session(user.cookie)).authenticated, false);
  assert.deepEqual((await login("user", USER)).body, { error: "users_closed" });
  assert.equal((await login("user", "errada")).body.error, "invalid_credentials", "só quem sabe a palavra-passe fica a saber que está fechado");
  assert.deepEqual((await session(boss.cookie)).controlos, { aviso: "Voltamos às 20h", lucro: true, publicidade: true, esconder: ["multiplas"] });
  await act(boss.cookie, { acao: "controlos", controlos: { fechado: false } });
  assert.equal((await session(user.cookie)).authenticated, true);
  assert.equal(controlsNow().aviso, "Voltamos às 20h", "mudar uma coisa não apaga as outras");
}));

test("terminar todas as outras troca a sessão de quem pediu", () => withApp(async () => {
  const first = await login("admin", ADMIN), second = await login("admin", ADMIN), user = await login("user", USER);
  const done = await act(second.cookie, { acao: "terminar-outras" });
  assert.deepEqual(await Promise.all([first, second, user].map(async (s) => (await session(s.cookie)).authenticated)), [false, false, false]);
  assert.equal((await session(done.cookie)).role, "admin");
}));

test("sair fecha a sessão no servidor, e sem ficar ligado o cookie não tem prazo", () => withApp(async () => {
  const user = await login("user", USER, { manter: false });
  assert.doesNotMatch(user.raw, /Max-Age/);
  await call(auth, "/api/auth/logout", { method: "POST", cookie: user.cookie });
  assert.equal((await session(user.cookie)).authenticated, false);
}));

test("segundo passo: pede o código, só o aceita uma vez e fecha as sessões antigas", () => withApp(async () => {
  const before = await login("admin", ADMIN);
  process.env.APP_ADMIN_TOTP_SECRET = KEY;
  assert.equal((await session(before.cookie)).authenticated, false);
  assert.equal((await login("admin", ADMIN)).body.error, "code_required");
  assert.equal((await login("admin", "errada", { codigo: "000000" })).body.error, "invalid_account");
  const code = codeAt(KEY, Math.floor(Date.now() / 30_000));
  assert.equal((await login("admin", ADMIN, { codigo: code })).code, 200);
  assert.equal((await login("admin", ADMIN, { codigo: code })).body.error, "invalid_code", "o mesmo código não serve duas vezes");
  assert.equal((await login("user", USER)).code, 200, "aos utilizadores não se pede");
  process.env.APP_ADMIN_TOTP_SECRET = "mal!";
  assert.equal((await login("admin", ADMIN)).code, 503, "uma chave estragada não abre a porta");
}));

test("o administrador tem 5 tentativas, acertar limpa a conta e o bloqueio fica escrito uma vez", () => withApp(async () => {
  for (let i = 0; i < 4; i++) assert.equal((await login("admin", "errada", {}, "9.9.9.9")).code, 401);
  const boss = await login("admin", ADMIN, {}, "9.9.9.9");
  assert.equal(boss.code, 200);
  for (let i = 0; i < 5; i++) assert.equal((await login("admin", "errada", {}, "9.9.9.9")).code, 401);
  for (let i = 0; i < 3; i++) assert.equal((await login("admin", ADMIN, {}, "9.9.9.9")).code, 429);
  const log = (await call(admin, "/api/admin", { cookie: boss.cookie })).body.registo as Array<{ acao: string }>;
  assert.deepEqual(["falhou", "bloqueado", "entrou"].map((a) => log.filter((r) => r.acao === a).length), [9, 1, 1]);
}));

test("com a base parada vale a última cópia, e ninguém é posto na rua por isso", () => withApp(async () => {
  const user = `mb_session=${createSessionToken("user")}`;
  resetAccess({ ...memoryRepo(), read: async () => { throw new Error("parada"); } });
  await refreshControls(Date.now(), true);
  assert.equal(sessionRole({ headers: { cookie: user } }), "user");
}));

test("o aparelho lê-se do navegador", () => {
  const of = (ua: string) => deviceOf({ headers: { "user-agent": ua } }).aparelho;
  assert.equal(of("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19.0 Safari/604.1"), "Safari, iPhone");
  assert.equal(of("Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36 Edg/140.0"), "Edge, Windows");
  assert.equal(of("curl/8"), "Aparelho desconhecido");
});

const person = (nome: string, password: string) => login("user", password, { nome });
test("conta própria: entra com o nome, aparece com ele e sai ao ser desligada ou ao mudar a palavra-passe", () => withApp(async () => {
  const boss = (await login("admin", ADMIN)).cookie, made = await act(boss, { acao: "conta-criar", nome: " Zé  Silva " });
  assert.equal(made.code, 200);
  assert.match(made.body.senha, /^([a-hjkmnp-z2-9]{4}-){3}[a-hjkmnp-z2-9]{4}$/);
  assert.equal((await act(boss, { acao: "conta-criar", nome: "ze silva" })).body.error, "name_taken");
  assert.equal((await act(boss, { acao: "conta-criar", nome: "<b>" })).body.error, "invalid_name");
  assert.equal((await person("Zé Silva", "errada")).body.error, "invalid_account");
  assert.equal((await person("ninguém", made.body.senha)).body.error, "invalid_account");
  const ze = (await person("ZE SILVA", made.body.senha)).cookie;
  assert.deepEqual([(await session(ze)).authenticated, (await session(ze)).role], [true, "user"]);
  assert.equal((await call(admin, "/api/admin", { cookie: ze })).code, 403);
  const page = (await call(admin, "/api/admin", { cookie: boss })).body, own = page.contas[0];
  assert.deepEqual([own.nome, own.ativa, "hash" in own], ["Zé Silva", true, false], "o resumo da palavra-passe nunca sai do servidor");
  assert.equal(page.sessoes.find((s: any) => s.papel === "user").nome, "Zé Silva");
  assert.deepEqual(page.registo.filter((r: any) => r.acao === "falhou").map((r: any) => r.nome), [undefined, "Zé Silva"], "um nome que não existe não fica escrito");
  assert.equal((await act(boss, { acao: "conta-desligar", id: own.id })).code, 200);
  assert.equal((await session(ze)).authenticated, false);
  assert.equal((await person("zé silva", made.body.senha)).body.error, "account_off");
  await act(boss, { acao: "conta-ligar", id: own.id });
  assert.equal((await session(ze)).authenticated, false, "ligar a conta não devolve sessões já fechadas");
  await new Promise((r) => setTimeout(r, 3));
  const again = (await person("zé silva", made.body.senha)).cookie;
  assert.equal((await session(again)).authenticated, true);
  const next = (await act(boss, { acao: "conta-senha", id: own.id })).body.senha;
  assert.equal((await session(again)).authenticated, false);
  assert.equal((await person("zé silva", made.body.senha)).code, 401);
  await new Promise((r) => setTimeout(r, 3));
  const last = (await person("zé silva", next)).cookie;
  assert.equal((await session(last)).authenticated, true);
  await act(boss, { acao: "conta-apagar", id: own.id });
  assert.equal((await session(last)).authenticated, false);
  assert.equal((await person("zé silva", next)).code, 401);
}));
test("sem a palavra-passe comum só entra quem tem conta, e quem tinha entrado com ela sai", () => withApp(async () => {
  const boss = (await login("admin", ADMIN)).cookie, { senha } = (await act(boss, { acao: "conta-criar", nome: "Rita" })).body, old = (await login("user", USER)).cookie, rita = (await person("Rita", senha)).cookie;
  assert.equal((await session("")).controlos.geral, true);
  await act(boss, { acao: "controlos", controlos: { geral: false } });
  assert.deepEqual([(await session(old)).authenticated, (await session(rita)).authenticated, (await session("")).controlos.geral], [false, true, false]);
  assert.equal((await login("user", USER)).body.error, "account_required");
  // Mudar ou tirar a palavra-passe comum na Vercel não mexe em quem tem conta.
  delete process.env.APP_USER_PASSWORD;
  assert.equal((await session(rita)).authenticated, true);
  await act(boss, { acao: "controlos", controlos: { fechado: true } });
  assert.equal((await session(rita)).authenticated, false);
}));
test("uma sessão não se transforma na de outra conta nem na do administrador", () => withApp(async () => {
  const own = createSessionToken("user", 3600, Date.now(), "abc"), read = (token: string) => sessionRole({ headers: { cookie: `mb_session=${token}` } });
  assert.equal(read(own), "user");
  for (const bad of [own.replace(".abc.", ".abd."), own.replace(".abc.", "."), own.replace(".abc.", ".."), own.replace(".user.", ".admin.")]) assert.equal(read(bad), null);
}));
test("o botão de pausa pára as apostas novas, só para o administrador, e desfaz-se", () => withApp(async () => {
  const boss = (await login("admin", ADMIN)).cookie, user = (await login("user", USER)).cookie;
  assert.equal(await recommendationsPaused(), false);
  assert.equal((await act(user, { acao: "controlos", controlos: { pausa: true } })).code, 403);
  await act(boss, { acao: "controlos", controlos: { pausa: true } });
  assert.equal(await recommendationsPaused(), true);
  assert.equal((await call(admin, "/api/admin", { cookie: boss })).body.registo[0].nota, "apostas novas: desligado");
  await act(boss, { acao: "controlos", controlos: { pausa: false } });
  assert.equal(await recommendationsPaused(), false);
}));
test("o alerta de entrada chega só aos aparelhos do administrador", async () => {
  const store = sharedStore(`alerta-${Math.random()}`), sent: string[] = [], device = (name: string, dono?: true) => ({ ...readDevice({ sub: { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: { p256dh: "A".repeat(87), auth: "B".repeat(22) } } }, Date.now())!, ...(dono ? { dono } : {}) });
  await register(device("dono", true), store); await register(device("outro"), store);
  const n = await pushAdminEntry("entrou", { aparelho: "Chrome, Windows", pais: "PT" }, { store, send: async (d, payload) => { sent.push(`${d.s.endpoint.slice(-4)} ${payload}`); return 201; } });
  assert.deepEqual([n, sent.length, await ownerDevices(store)], [1, 1, 1]);
  assert.match(sent[0], /^dono .*Entraram como administrador.*Chrome, Windows, Portugal/);
});
test("nomes e palavras-passe das contas", () => {
  assert.deepEqual([accountKey("  Zé   SILVA "), cleanName("Ana-2"), cleanName("a"), cleanName(5), cleanName("x".repeat(31))], ["ze silva", "Ana-2", null, null, null]);
  assert.equal(new Set(Array.from({ length: 50 }, newPassword)).size, 50);
});

const FORM = { username: "Ze_Silva", nome: "José da Silva", idade: "34", email: "Ze@Example.com", password: "uma-senha-boa" };
const signup = (step: string, body: object, ip?: string) => call(auth, `/api/auth/${step}`, { method: "POST", body, ip });
/** Liga o email com um Brevo a fingir e guarda o que seguia. */
const withMail = (run: (mails: Array<Record<string, any>>, code: () => string) => Promise<void>, ok = true) => withApp(async () => {
  Object.assign(process.env, { EMAIL_LIGADO: "sim", BREVO_API_KEY: "x".repeat(40), EMAIL_REMETENTE: "app@example.com" });
  await changeControls({ aprovar: false });
  const real = globalThis.fetch, mails: Array<Record<string, any>> = [];
  globalThis.fetch = (async (url: string, init: { body: string }) => { assert.equal(String(url), "https://api.brevo.com/v3/smtp/email"); mails.push(JSON.parse(init.body)); return new Response("{}", { status: ok ? 201 : 401 }); }) as never;
  try { await run(mails, () => /\d{6}/.exec(mails.at(-1)!.textContent)![0]); } finally { globalThis.fetch = real; }
});
test("criar conta: só entra depois de confirmar o código do email", () => withMail(async (mails, code) => {
  assert.deepEqual((await session("")).controlos, { geral: true, registo: true, recuperar: true });
  const asked = await signup("registo", FORM);
  assert.deepEqual([asked.code, asked.cookie, mails.length, mails[0].to[0].email], [200, "", 1, "ze@example.com"]);
  assert.equal((await person("Ze_Silva", FORM.password)).code, 401, "sem código não há conta");
  const wrong = code() === "000000" ? "000001" : "000000";
  assert.equal((await signup("registo-codigo", { pedido: asked.body.pedido, codigo: wrong })).body.error, "invalid_code");
  const done = await signup("registo-codigo", { pedido: asked.body.pedido, codigo: code() });
  assert.equal(done.code, 200);
  assert.deepEqual([(await session(done.cookie)).authenticated, (await session(done.cookie)).role], [true, "user"]);
  assert.equal((await signup("registo-codigo", { pedido: asked.body.pedido, codigo: code() })).body.error, "signup_expired", "o código só serve uma vez");
  assert.equal((await person("ze_silva", FORM.password)).code, 200);
  assert.equal((await person(" ZE@example.com", FORM.password)).code, 200, "também entra com o email");
  assert.deepEqual((await call(auth, "/api/auth/logout", { method: "POST", cookie: done.cookie })).body, { authenticated: false, controlos: { geral: true, registo: true, recuperar: true } }, "quem sai volta a ver o link para criar conta");
  const boss = (await login("admin", ADMIN)).cookie, page = (await call(admin, "/api/admin", { cookie: boss })).body;
  assert.deepEqual([page.contas[0].nome, page.contas[0].pessoa, page.contas[0].email], ["Ze_Silva", "José da Silva", "ze@example.com"]);
  assert.ok(!/"idade"|"hash"|uma-senha-boa/.test(JSON.stringify(page)));
}));
test("criar conta: recusa menores e dados mal escritos sem enviar nada", () => withMail(async (mails) => {
  for (const [change, error] of [[{ idade: "17" }, "under_age"], [{ idade: "abc" }, "invalid_age"], [{ idade: "" }, "invalid_age"], [{ username: "a b" }, "invalid_username"], [{ username: "Admin" }, "name_taken"], [{ nome: "<b>x</b>" }, "invalid_person"], [{ email: "ze@example" }, "invalid_email"], [{ email: "a@b.pt\r\nBcc: c@d.pt" }, "invalid_email"], [{ password: "curta" }, "weak_password"]] as const)
    assert.equal((await signup("registo", { ...FORM, ...change })).body.error, error, JSON.stringify(change));
  assert.equal(mails.length, 0);
}));
test("criar conta: um email já usado recebe outro aviso e o ecrã não o diz", () => withMail(async (mails, code) => {
  const first = await signup("registo", FORM); await signup("registo-codigo", { pedido: first.body.pedido, codigo: code() });
  assert.equal((await signup("registo", { ...FORM, email: "outro@example.com" })).body.error, "name_taken");
  const again = await signup("registo", { ...FORM, username: "outro" });
  assert.deepEqual([again.code, Object.keys(again.body)], [200, Object.keys(first.body)]);
  assert.match(mails.at(-1)!.textContent, /já tem conta.*Ze_Silva/); assert.ok(!/\d{6}/.test(mails.at(-1)!.textContent));
  assert.equal((await signup("registo-codigo", { pedido: again.body.pedido, codigo: "123456" })).body.error, "invalid_code");
}));
test("criar conta: o código tem limite de tentativas, prazo e espera para o novo", () => withMail(async (_mails, code) => {
  const { pedido } = (await signup("registo", { ...FORM, email: "prazo@example.com" })).body, wrong = code() === "000000" ? "000001" : "000000";
  assert.equal((await signup("registo-reenviar", { pedido })).body.error, "wait_to_resend");
  for (let i = 0; i < 5; i++) assert.equal((await signup("registo-codigo", { pedido, codigo: wrong })).code, 401);
  assert.equal((await signup("registo-codigo", { pedido, codigo: code() })).body.error, "too_many_tries", "nem o certo serve depois de 5 erros");
  const old = code();
  assert.deepEqual(await resendCode(pedido, Date.now() + 61_000), { ok: true });
  if (old !== code()) assert.equal((await confirmSignup(pedido, old)).ok, false);
  assert.deepEqual(await confirmSignup(pedido, code(), Date.now() + 20 * 60_000), { ok: false, code: 410, error: "signup_expired" });
  assert.equal((await confirmSignup(pedido, code())).ok, true);
}));
test("criar conta: limite por aparelho e botão do administrador", () => withMail(async (mails) => {
  for (let i = 0; i < 5; i++) assert.equal((await signup("registo", { ...FORM, email: `p${i}@example.com` }, "10.9.9.9")).code, 200);
  assert.equal((await signup("registo", { ...FORM, email: "p9@example.com" }, "10.9.9.9")).body.error, "too_many_signups");
  for (let i = 0; i < 4; i++) await signup("registo", { ...FORM, email: "alvo@example.com" });
  assert.equal(mails.filter((m) => m.to[0].email === "alvo@example.com").length, 3, "ninguém enche a caixa de outra pessoa");
  assert.equal((await call(auth, "/api/auth/registo", { method: "POST", body: FORM, origin: "https://outro.test" })).code, 403);
  const boss = (await login("admin", ADMIN)).cookie;
  await act(boss, { acao: "controlos", controlos: { registo: false } });
  assert.deepEqual([(await session("")).controlos.registo, (await signup("registo", FORM)).body.error], [false, "signup_closed"]);
  await act(boss, { acao: "controlos", controlos: { registo: true } });
  assert.equal((await session("")).controlos.registo, true);
}));
test("emails desligados: cria a conta sem código, espera pelo administrador e não envia nada", () => withMail(async (mails) => {
  const form = { ...FORM, email: "sem-codigo@example.com" }, ask = (body: object) => signup("registo", { ...form, ...body }, "10.8.8.7");
  delete process.env.EMAIL_LIGADO; process.env.APP_ADMIN_EMAIL = "dono@example.com";
  await changeControls({ aprovar: true });
  assert.deepEqual((await session("")).controlos, { geral: true, registo: true, recuperar: false }, "a chave do Brevo sozinha não liga os emails");
  assert.equal((await ask({ idade: "17" })).body.error, "under_age");
  const made = await ask({});
  assert.deepEqual([made.code, made.body, made.cookie], [200, { ok: true, espera: true }, ""]);
  assert.equal((await person("Ze_Silva", FORM.password)).body.error, "account_pending");
  assert.equal((await ask({ username: "outro_nome" })).body.error, "email_taken");
  assert.equal((await ask({ username: "outro_nome", email: "dono@example.com" })).body.error, "email_taken");
  assert.equal((await ask({ email: "novo@example.com" })).body.error, "name_taken");
  for (const step of ["registo-codigo", "registo-reenviar", "senha", "senha-codigo", "senha-reenviar"]) assert.equal((await signup(step, { email: form.email, pedido: "p".repeat(24), codigo: "123456", password: FORM.password }, "10.8.8.8")).body.error, "signup_closed", step);
  const boss = (await login("admin", ADMIN, { nome: "dono@example.com" })).cookie, own = (await call(admin, "/api/admin", { cookie: boss })).body.contas[0];
  assert.deepEqual([own.espera, own.porConfirmar], [true, true]);
  assert.equal((await act(boss, { acao: "conta-aprovar", id: own.id })).body.avisada, false);
  assert.equal((await person(form.email, FORM.password)).body.role, "user");
  await changeControls({ aprovar: false });
  const direct = await signup("registo", { ...FORM, username: "entra_ja", email: "ja@example.com" }, "10.7.7.7");
  assert.deepEqual([direct.body.role, (await session(direct.cookie)).authenticated], ["user", true]);
  assert.equal(mails.length, 0);
}));
test("criar conta: se o email não seguir, diz que não seguiu", () => withMail(async () => {
  assert.deepEqual([(await signup("registo", { ...FORM, email: "falha@example.com" })).body.error, (await person("Ze_Silva", FORM.password)).code], ["email_unavailable", 401]);
}, false));

test("só o email do dono entra como administrador, e a palavra admin deixa de servir", () => withApp(async () => {
  process.env.APP_ADMIN_EMAIL = "Dono@Example.com";
  assert.equal((await login("admin", ADMIN)).body.error, "invalid_account");
  assert.equal((await call(auth, "/api/auth/login", { method: "POST", body: { role: "admin", password: ADMIN } })).code, 401, "pedir para ser administrador não chega");
  const boss = await login("admin", ADMIN, { nome: " dono@example.com " });
  assert.deepEqual([boss.code, boss.body.role], [200, "admin"]);
  assert.deepEqual((await login("admin", USER, { nome: "dono@example.com" })).body, { error: "invalid_account" });
  const made = (await act(boss.cookie, { acao: "conta-criar", nome: "admin" }));
  if (made.code === 200) assert.equal((await person("admin", made.body.senha)).body.role, "user", "uma conta chamada admin é uma conta normal");
}));
test("conta nova espera pela aprovação do administrador e recebe um email quando entra", () => withMail(async (mails, code) => {
  await changeControls({ aprovar: true });
  const form = { ...FORM, email: "espera@example.com" }, asked = await signup("registo", form), done = await signup("registo-codigo", { pedido: asked.body.pedido, codigo: code() });
  assert.deepEqual([done.code, done.body, done.cookie], [200, { ok: true, espera: true }, ""]);
  assert.equal((await person("Ze_Silva", FORM.password)).body.error, "account_pending");
  assert.equal((await person("Ze_Silva", "errada-errada")).body.error, "invalid_account");
  const boss = (await login("admin", ADMIN)).cookie, own = (await call(admin, "/api/admin", { cookie: boss })).body.contas[0];
  assert.equal(own.espera, true);
  assert.equal((await act(boss, { acao: "conta-aprovar", id: own.id })).body.avisada, true);
  assert.deepEqual([mails.at(-1)!.to[0].email, mails.at(-1)!.subject], ["espera@example.com", "Já podes entrar no Marb0r0Bets"]);
  assert.equal((await person("Ze_Silva", FORM.password)).code, 200);
}));
test("recuperar a palavra-passe: código por email, fecha as sessões e não diz quem tem conta", () => withMail(async (mails, code) => {
  process.env.APP_ADMIN_EMAIL = "dono@example.com";
  const form = { ...FORM, email: "esqueci@example.com" }, asked = await signup("registo", form), old = (await signup("registo-codigo", { pedido: asked.body.pedido, codigo: code() })).cookie, sent = mails.length;
  const ghost = await signup("senha", { email: "ninguem@example.com" });
  assert.deepEqual([ghost.code, Object.keys(ghost.body), mails.length], [200, ["ok", "pedido"], sent]);
  await signup("senha", { email: "dono@example.com" });
  assert.match(mails.at(-1)!.textContent, /Vercel/); assert.ok(!/\d{6}/.test(mails.at(-1)!.textContent));
  const { pedido } = (await signup("senha", { email: "ESQUECI@example.com" })).body;
  assert.equal((await signup("registo-codigo", { pedido, codigo: code() })).body.error, "signup_expired", "o código de um pedido não serve no outro");
  assert.equal((await signup("senha-codigo", { pedido, codigo: code(), password: "curta" })).body.error, "weak_password");
  await new Promise((r) => setTimeout(r, 3));
  const done = await signup("senha-codigo", { pedido, codigo: code(), password: "outra-senha-boa" });
  assert.deepEqual([done.code, (await session(done.cookie)).authenticated, (await session(old)).authenticated], [200, true, false]);
  assert.deepEqual([(await person("Ze_Silva", FORM.password)).code, (await person("Ze_Silva", "outra-senha-boa")).code], [401, 200]);
  assert.equal((await signup("senha-codigo", { pedido, codigo: code(), password: "mais-uma-senha" })).body.error, "signup_expired");
}));
test("a minha conta: muda o nome e a palavra-passe e apaga a conta, sempre com a atual", () => withMail(async (_mails, code) => {
  const form = { ...FORM, email: "minha@example.com" }, asked = await signup("registo", form), cookie = (await signup("registo-codigo", { pedido: asked.body.pedido, codigo: code() })).cookie;
  const own = (body?: object, c = cookie, origin?: string) => call(auth, "/api/auth/conta", { method: body ? "POST" : "GET", body, cookie: c, origin });
  assert.deepEqual([(await own()).body.conta.nome, (await own()).body.conta.email, "hash" in (await own()).body.conta], ["Ze_Silva", "minha@example.com", false]);
  assert.equal((await own(undefined, "")).code, 401);
  assert.deepEqual((await own(undefined, (await login("user", USER)).cookie)).body, { conta: null });
  assert.equal((await own({ acao: "nome", pessoa: "Zé" }, cookie, "https://outro.test")).code, 403);
  await own({ acao: "nome", pessoa: "Zé Novo" }); assert.equal((await own()).body.conta.pessoa, "Zé Novo");
  assert.equal((await own({ acao: "senha", atual: "errada", nova: "nova-senha-boa" })).body.error, "wrong_password");
  await new Promise((r) => setTimeout(r, 3));
  const next = await own({ acao: "senha", atual: FORM.password, nova: "nova-senha-boa" });
  assert.deepEqual([next.code, (await session(cookie)).authenticated, (await session(next.cookie)).authenticated], [200, false, true]);
  assert.equal((await own({ acao: "apagar", atual: "errada" }, next.cookie)).body.error, "wrong_password");
  assert.equal((await own({ acao: "apagar", atual: "nova-senha-boa" }, next.cookie)).code, 200);
  assert.deepEqual([(await session(next.cookie)).authenticated, (await person("Ze_Silva", "nova-senha-boa")).code], [false, 401]);
}));
test("de origem só se entra com conta: a palavra-passe comum está desligada", () => withApp(async () => {
  resetAccess(memoryRepo()); await refreshControls(Date.now(), true);
  assert.equal((await session("")).controlos.geral, false);
  assert.equal((await login("user", USER)).body.error, "account_required");
  const boss = (await login("admin", ADMIN)).cookie, { senha } = (await act(boss, { acao: "conta-criar", nome: "Rita" })).body;
  assert.equal((await person("Rita", senha)).code, 200);
  await act(boss, { acao: "controlos", controlos: { geral: true } });
  assert.equal((await login("user", USER)).code, 200, "o administrador pode voltar a ligá-la");
}));
