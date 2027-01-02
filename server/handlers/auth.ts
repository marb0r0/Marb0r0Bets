import { waitUntil } from "@vercel/functions";
import { accessRepo, type Account, controlsNow, deviceOf, endSession, publicControls, refreshControls, seeSession, writeLog } from "../acessos.ts";
import { pushAdminEntry, pushNewAccount } from "../avisos.ts";
import { accountById, changeAccount, cleanPassword, cleanPerson, findAccount, setPassword } from "../contas.ts";
import { matchingStep, secondStepKey, secondStepOn, validKey } from "../codigo.ts";
import { DAY, sharedStore } from "../memoria.ts";
import {
  clearSessionCookie,
  createSessionToken,
  getSessionCookieName,
  isAdminName,
  isAuthConfigured,
  isUserLoginConfigured,
  passwordMatches,
  requireSameOrigin,
  sessionCookieOptions,
  readSession,
  SESSION_TTL_SECONDS,
  SHORT_TTL_SECONDS,
  type SessionRole,
} from "../auth.ts";
import { emailReady, sendMail } from "../email.ts";
import { confirmSignup, finishReset, readSignup, resendCode, signupWithoutCode, startReset, startSignup } from "../registo.ts";
import { attemptKey, clearAttempts, consumeAttempt, sharedKey } from "../tentativas.ts";
import {
  applySecurityHeaders,
  parseJsonBody,
  readQueryString,
  sendMethodNotAllowed,
  type ApiRequest,
  type ApiResponse,
} from "../http-utils.ts";

/** O administrador manda em tudo, por isso tem menos tentativas. */
const LOGIN_MAX_ATTEMPTS: Record<SessionRole, number> = { admin: 5, user: 10 };
/** Criar contas gasta emails: há limite por aparelho, por email e para a app toda, em cada 15 minutos. */
const SIGNUP_MAX = { aparelho: 5, email: 3, todos: 40, codigo: 20, conta: 10 } as const;

/** Cada código só serve uma vez: quem o espreitar já não entra com ele. */
async function useCode(code: unknown): Promise<boolean> {
  const step = matchingStep(secondStepKey(), code);
  if (step === null) return false;
  const store = sharedStore("codigo-v1"), last = (await store.get<number>("passo").catch(() => null)) ?? 0;
  if (step <= last) return false;
  await store.set("passo", step, DAY).catch(() => undefined);
  return true;
}
/** O alerta segue sem atrasar a resposta de quem está a entrar. */
const alertOwner = (req: ApiRequest, what: "entrou" | "bloqueado"): void => waitUntil(pushAdminEntry(what, deviceOf(req)).catch(() => 0));
/** Na Vercel a base de dados é obrigatória; neste computador a app abre sem ela. */
const ready = (): boolean => isAuthConfigured() && Boolean(process.env.DATABASE_URL || (process.env.VERCEL !== "1" && process.env.NODE_ENV === "development"));

async function openSession(req: ApiRequest, res: ApiResponse, role: SessionRole, keep: boolean, conta?: string, now = Date.now()): Promise<void> {
  const seconds = keep ? SESSION_TTL_SECONDS : SHORT_TTL_SECONDS;
  const cookie = `${getSessionCookieName()}=${createSessionToken(role, seconds, now, conta)}`, session = readSession({ headers: { cookie } });
  res.setHeader("Set-Cookie", `${cookie}; ${sessionCookieOptions(keep ? seconds : null)}`);
  if (session) await seeSession({ ...session, ...deviceOf(req), visto: Date.now() }, true);
}
/** O que a página de entrada precisa de saber antes de alguém entrar. */
async function doorNow(): Promise<{ geral: boolean; registo: boolean; recuperar: boolean }> {
  const now = await refreshControls();
  return { geral: isUserLoginConfigured() && now.geral, registo: now.registo && !now.fechado, recuperar: emailReady() && !now.fechado };
}
type Stop = { code: number; error: string; espera?: number };
const answerStop = (res: ApiResponse, f: Stop) => { if (f.espera) res.setHeader("Retry-After", String(f.espera)); return res.status(f.code).json({ error: f.error, ...(f.espera ? { retryAfter: f.espera } : {}) }); };
/** Gasta uma tentativa em cada limite e diz quanto falta quando algum acabou. */
async function spend(limits: Array<[string, number]>): Promise<Stop | null> {
  for (const [key, max] of limits) { const rate = await consumeAttempt(key, max); if (!rate.allowed) return { code: 429, error: "too_many_signups", espera: rate.retryAfter }; }
  return null;
}
/** Segue depois da resposta: o tempo que demora não pode dizer se o email tem conta. */
const laterMail: typeof sendMail = async (mail) => { waitUntil(sendMail(mail)); return true; };
const MAIL_STEPS = ["registo", "registo-codigo", "registo-reenviar", "senha", "senha-codigo", "senha-reenviar"] as const;
/** Criar conta e recuperar a palavra-passe, os dois em dois passos: os dados, e depois o código que chegou ao email. */
async function mailStep(req: ApiRequest, res: ApiResponse, action: (typeof MAIL_STEPS)[number]): Promise<unknown> {
  if (req.method !== "POST") return sendMethodNotAllowed(res, "POST");
  if (!ready()) return res.status(503).json({ error: "auth_not_configured" });
  if (!requireSameOrigin(req, res)) return;
  const body = parseJsonBody(req);
  if (!body) return res.status(400).json({ error: "invalid_payload" });
  const stop = (f: Stop) => answerStop(res, f), reset = action.startsWith("senha");
  try {
    const now = await refreshControls(Date.now(), true);
    if (now.fechado) return stop({ code: 403, error: "users_closed" });
    // Com os emails desligados só fica a criação da conta, sem código. O resto precisa deles.
    if ((!emailReady() && action !== "registo") || (!reset && !now.registo)) return stop({ code: 403, error: "signup_closed" });
    const enter = async (account: Account, at: number, note: string): Promise<unknown> => {
      await writeLog(req, "conta", "user", note, account.nome);
      if (!reset && account.espera) waitUntil(pushNewAccount().catch(() => 0));
      // Dados certos, mas ainda sem licença para entrar: fica à porta.
      if (account.espera) return res.status(200).json({ ok: true, espera: true });
      if (!account.ativa) return stop({ code: 403, error: "account_off" });
      await openSession(req, res, "user", true, account.id, at + 1);
      return res.status(200).json({ authenticated: true, role: "user", controlos: publicControls(controlsNow()) });
    };
    if (action === "registo") {
      const data = readSignup(body);
      if (!data.ok) return stop(data);
      const full = await spend([[attemptKey(req, "registo"), SIGNUP_MAX.aparelho], [sharedKey("registo-email", data.email), SIGNUP_MAX.email], [sharedKey("registo-todos"), SIGNUP_MAX.todos]]);
      if (full) return stop(full);
      if (!emailReady()) {
        const at = Date.now(), made = await signupWithoutCode(data, at, now.aprovar);
        return made.ok ? await enter(made.account, at, made.account.espera ? "criou a conta sem confirmar o email e espera aprovação" : "criou a conta sem confirmar o email") : stop(made);
      }
      const done = await startSignup(data);
      return done.ok ? res.status(200).json({ ok: true, pedido: done.pedido }) : stop(done);
    }
    if (action === "senha") {
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase().slice(0, 254) : "";
      const full = await spend([[attemptKey(req, "registo"), SIGNUP_MAX.aparelho], [sharedKey("registo-email", email), SIGNUP_MAX.email], [sharedKey("registo-todos"), SIGNUP_MAX.todos]]);
      if (full) return stop(full);
      const done = await startReset(email, Date.now(), laterMail);
      return done.ok ? res.status(200).json({ ok: true, pedido: done.pedido }) : stop(done);
    }
    const full = await spend(action.endsWith("-codigo") ? [[attemptKey(req, "registo-codigo"), SIGNUP_MAX.codigo]] : [[sharedKey("registo-todos"), SIGNUP_MAX.todos]]);
    if (full) return stop(full);
    if (action.endsWith("-reenviar")) { const done = await resendCode(body.pedido, Date.now(), reset ? laterMail : sendMail); return done.ok ? res.status(200).json({ ok: true }) : stop(done); }
    const at = Date.now(), done = reset ? await finishReset(body.pedido, body.codigo, body.password, at) : await confirmSignup(body.pedido, body.codigo, at, now.aprovar);
    if (!done.ok) return stop(done);
    return await enter(done.account, at, reset ? "mudou a palavra-passe pelo email" : done.account.espera ? "criou a conta e espera aprovação" : "criou a conta e confirmou o email");
  } catch (error) {
    console.error("registo:", error instanceof Error ? error.message : "erro");
    return res.status(503).json({ error: "login_temporarily_unavailable" });
  }
}

/** A conta de quem está dentro: ver os dados, mudar o nome e a palavra-passe, ou apagá-la. */
async function ownAccount(req: ApiRequest, res: ApiResponse): Promise<unknown> {
  if (req.method !== "GET" && req.method !== "POST") return sendMethodNotAllowed(res, "GET, POST");
  if (req.method === "POST" && !requireSameOrigin(req, res)) return;
  try {
    await refreshControls();
    const session = readSession(req), own = session?.conta ? await accountById(session.conta) : null;
    if (!session) return res.status(401).json({ error: "unauthorized" });
    if (!own) return res.status(200).json({ conta: null });
    if (req.method === "GET") return res.status(200).json({ conta: { nome: own.nome, pessoa: own.pessoa ?? "", email: own.email ?? "", criada: own.criada } });
    const body = parseJsonBody(req) ?? {}, stop = (code: number, error: string) => answerStop(res, { code, error });
    if (body.acao === "nome") {
      const pessoa = cleanPerson(body.pessoa);
      if (!pessoa) return stop(400, "invalid_person");
      await accessRepo().changeAccount(own.chave, { pessoa });
      return res.status(200).json({ ok: true });
    }
    if (body.acao !== "senha" && body.acao !== "apagar") return stop(400, "invalid_payload");
    // Quem apanhar um telemóvel aberto não fica com a conta: pede-se sempre a palavra-passe atual.
    const limit = sharedKey("conta", own.id), full = await spend([[limit, SIGNUP_MAX.conta]]);
    if (full) return answerStop(res, full);
    if (!(await findAccount(own.nome, typeof body.atual === "string" ? body.atual : "")).account) return stop(403, "wrong_password");
    await clearAttempts(limit);
    if (body.acao === "apagar") {
      await changeAccount("apagar", own.id);
      await writeLog(req, "conta", "user", "apagou a própria conta");
      res.setHeader("Set-Cookie", `${getSessionCookieName()}=; ${clearSessionCookie()}`);
      return res.status(200).json({ ok: true, controlos: await doorNow() });
    }
    const senha = cleanPassword(body.nova, own.nome, own.email, own.pessoa), at = Date.now();
    if (!senha) return stop(400, "weak_password");
    await setPassword(own, senha, at);
    await openSession(req, res, "user", true, own.id, at + 1);
    await writeLog(req, "conta", "user", "mudou a palavra-passe", own.nome);
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("conta:", error instanceof Error ? error.message : "erro");
    return res.status(503).json({ error: "login_temporarily_unavailable" });
  }
}

function resolveAction(req: ApiRequest): string {
  const qAction = readQueryString(req, "action");
  if (qAction) return qAction;
  try {
    const pathname = new URL(req.url || "/", "https://marb0ro-bets.vercel.app").pathname;
    return pathname.replace(/^\/api\/auth\/?/, "").split("/")[0] || "";
  } catch {
    return "";
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  res.setHeader("Cache-Control", "no-store");
  const action = resolveAction(req);

  if (action === "session") {
    if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");
    if (!ready()) {
      return res.status(503).json({ authenticated: false, error: "auth_not_configured" });
    }
    const session = readSession(req);
    if (session) await seeSession({ ...session, ...deviceOf(req), visto: Date.now() });
    return res.status(200).json({ authenticated: Boolean(session), role: session?.papel ?? null, controlos: session ? publicControls(controlsNow()) : await doorNow() });
  }
  const step = MAIL_STEPS.find((s) => s === action);
  if (step) return mailStep(req, res, step);
  if (action === "conta") return ownAccount(req, res);

  if (action === "login") {
    if (req.method !== "POST") return sendMethodNotAllowed(res, "POST");
    if (!ready()) {
      return res.status(503).json({ error: "auth_not_configured" });
    }
    if (!requireSameOrigin(req, res)) return;

    const body = parseJsonBody(req);
    if (!body) {
      return res.status(400).json({ error: "invalid_payload" });
    }
    // Não se escolhe o tipo de entrada: quem escreve o email do dono, com a palavra-passe dele, é o administrador.
    const role: SessionRole = isAdminName(body.nome) ? "admin" : "user";
    const personal = role === "user" && typeof body.nome === "string" && body.nome.trim() !== "";
    if (role === "user" && !personal && !isUserLoginConfigured()) return res.status(503).json({ error: "user_login_not_configured" });
    // Uma chave mal escrita fecha a porta em vez de a abrir sem o segundo passo.
    if (role === "admin" && secondStepOn() && !validKey(secondStepKey())) return res.status(503).json({ error: "second_step_invalid" });

    try {
      const key = attemptKey(req, role), rate = await consumeAttempt(key, LOGIN_MAX_ATTEMPTS[role]);
      if (!rate.allowed) {
        if (rate.first) { await writeLog(req, "bloqueado", role); if (role === "admin") alertOwner(req, "bloqueado"); }
        res.setHeader("Retry-After", String(rate.retryAfter));
        return res.status(429).json({ error: "too_many_login_attempts", retryAfter: rate.retryAfter });
      }
      const password = typeof body.password === "string" ? body.password : "";
      const own = personal ? await findAccount(body.nome, password) : null;
      if (own ? !own.account : !passwordMatches(password, role)) {
        // Só se guarda o nome se a conta existir: há quem escreva a palavra-passe no campo do nome.
        await writeLog(req, "falhou", role, undefined, own?.known ?? undefined);
        return res.status(401).json({ error: personal || role === "admin" ? "invalid_account" : "invalid_credentials" });
      }
      if (role === "user") {
        const now = await refreshControls(Date.now(), true);
        if (now.fechado) return res.status(403).json({ error: "users_closed" });
        if (own?.account && !own.account.ativa) return res.status(403).json({ error: "account_off" });
        if (own?.account?.espera) return res.status(403).json({ error: "account_pending" });
        if (!own && !now.geral) return res.status(403).json({ error: "account_required" });
      }
      if (role === "admin" && secondStepOn()) {
        if (body.codigo === undefined) return res.status(401).json({ error: "code_required" });
        if (!(await useCode(body.codigo))) {
          await writeLog(req, "codigo", role);
          return res.status(401).json({ error: "invalid_code" });
        }
      }
      await clearAttempts(key);
      await openSession(req, res, role, body.manter !== false, own?.account?.id);
      await writeLog(req, "entrou", role, undefined, own?.account?.nome);
      if (role === "admin") alertOwner(req, "entrou");
      return res.status(200).json({ authenticated: true, role, controlos: publicControls(controlsNow()) });
    } catch (error) {
      console.error("login rate limit error", error);
      return res.status(503).json({ error: "login_temporarily_unavailable" });
    }
  }

  if (action === "logout") {
    if (req.method !== "POST") return sendMethodNotAllowed(res, "POST");
    if (!requireSameOrigin(req, res)) return;
    // Sair fecha a sessão também no servidor: uma cópia do cookie deixa de servir.
    const session = readSession(req);
    if (session) {
      await endSession(session).catch(() => undefined);
      const name = session.conta ? (await accessRepo().accounts().catch(() => [])).find((a) => a.id === session.conta)?.nome : undefined;
      await writeLog(req, "saiu", session.papel, undefined, name);
    }
    res.setHeader("Set-Cookie", `${getSessionCookieName()}=; ${clearSessionCookie()}`);
    return res.status(200).json({ authenticated: false, controlos: await doorNow() });
  }

  return res.status(404).json({ error: "not_found" });
}
