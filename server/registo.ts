/**
 * Criar conta: a pessoa preenche os dados, recebe um código no email e só com ele a conta passa a existir.
 * Com os emails desligados não há código (`signupWithoutCode`): a conta nasce logo, com o email por confirmar.
 * Até lá há só um pedido, que se apaga sozinho. A idade serve para recusar menores e não se guarda.
 */
import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { accessRepo, type Account, type SignupRequest } from "./acessos.ts";
import { adminEmail, hashPasswordScrypt } from "./auth.ts";
import { accountKey, cleanPassword, cleanPerson, MAX_ACCOUNTS, setPassword } from "./contas.ts";
import { sendMail } from "./email.ts";

export const CODE_MINUTES = 15, MAX_TRIES = 5, MAX_SENDS = 4, RESEND_SECONDS = 60;
type Fail = { ok: false; code: number; error: string; espera?: number };
const fail = (code: number, error: string, espera?: number): Fail => ({ ok: false, code, error, ...(espera ? { espera } : {}) });
const text = (v: unknown): string => (typeof v === "string" ? v.normalize("NFC").replace(/\s+/g, " ").trim() : "");

export const cleanUsername = (raw: unknown): string | null => { const v = text(raw); return /^[\p{L}\d][\p{L}\d._-]{2,19}$/u.test(v) ? v : null; };
export const cleanEmail = (raw: unknown): string | null => { const v = text(raw).toLowerCase(); return v.length <= 254 && /^[^\s@<>(),;:"\\]{1,64}@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(v) && !v.includes("..") ? v : null; };
/** Um username que se confunda com quem manda na app enganava as outras pessoas. */
const RESERVED = new Set(["admin", "administrador", "administrator", "marb0r0bets", "marborobets", "suporte"]);

const seal = (id: string, code: string): string => createHmac("sha256", process.env.APP_SESSION_SECRET || "").update(`registo|${id}|${code}`).digest("hex");
const sameSeal = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const freshCode = (): string => String(randomInt(1_000_000)).padStart(6, "0");

/** Quem já tem conta recebe outro email, mas o ecrã mostra o mesmo: ninguém descobre aqui quem usa a app. */
const mailFor = async (r: SignupRequest, code: string, sender: typeof sendMail): Promise<boolean> => r.recuperar !== undefined
  ? r.recuperar ? sender({ para: r.email, assunto: "Mudar a palavra-passe do Marb0r0Bets", codigo: code, linhas: [`Escreve-o na app para escolheres outra palavra-passe. Serve durante ${CODE_MINUTES} minutos. O teu username é ${r.username}.`, "Se não foste tu a pedir, ignora este email: nada muda."] })
    : r.existe ? sender({ para: r.email, assunto: "A tua palavra-passe do Marb0r0Bets", linhas: ["Este é o email do administrador. Por segurança, essa palavra-passe só se muda na Vercel, nas variáveis da app."] }) : true
  : r.existe
  ? sender({ para: r.email, assunto: "Já tens conta no Marb0r0Bets", linhas: [`Este email já tem conta. O teu username é ${r.existe}.`, "Entra com ele e com a tua palavra-passe. Se não foste tu a pedir, não precisas de fazer nada."] })
  : sender({ para: r.email, assunto: "O teu código do Marb0r0Bets", codigo: code, linhas: [`Escreve-o na app para acabares de criar a conta. Serve durante ${CODE_MINUTES} minutos.`, "Se não foste tu a pedir, ignora este email."] });

/** Só confirma os dados. Corre antes de se gastar uma tentativa: um campo mal escrito não conta. */
export function readSignup(body: Record<string, unknown>): { ok: true; username: string; nome: string; email: string; senha: string } | Fail {
  const username = cleanUsername(body.username), nome = cleanPerson(body.nome), email = cleanEmail(body.email), senha = cleanPassword(body.password, username ?? undefined, email ?? undefined, nome ?? undefined), idade = Number(text(String(body.idade ?? "")));
  if (!username) return fail(400, "invalid_username");
  if (RESERVED.has(accountKey(username))) return fail(409, "name_taken");
  if (!nome) return fail(400, "invalid_person");
  if (!Number.isInteger(idade) || idade < 1 || idade > 120) return fail(400, "invalid_age");
  if (idade < 18) return fail(403, "under_age");
  if (!email) return fail(400, "invalid_email");
  if (!senha) return fail(400, "weak_password");
  return { ok: true, username, nome, email, senha };
}

export async function startSignup(data: { username: string; nome: string; email: string; senha: string }, now = Date.now(), sender = sendMail): Promise<{ ok: true; pedido: string } | Fail> {
  const repo = accessRepo();
  if (await repo.account(accountKey(data.username))) return fail(409, "name_taken");
  if ((await repo.accounts()).length >= MAX_ACCOUNTS) return fail(409, "too_many_accounts");
  const owner = data.email === adminEmail() ? { nome: data.email } : await repo.accountByEmail(data.email), id = randomBytes(18).toString("base64url"), code = freshCode();
  const request: SignupRequest = { id, username: data.username, nome: data.nome, email: data.email, hash: hashPasswordScrypt(data.senha), selo: owner ? "" : seal(id, code), tentativas: 0, envios: 1, enviado: now, expira: now + CODE_MINUTES * 60_000, ...(owner ? { existe: owner.nome } : {}) };
  await repo.saveSignup(request, now);
  if (!(await mailFor(request, code, sender))) { await repo.dropSignup(id); return fail(503, "email_unavailable"); }
  return { ok: true, pedido: id };
}

const readId = (raw: unknown): string => (typeof raw === "string" && /^[\w-]{24}$/.test(raw) ? raw : "");
/** Um código novo anula o anterior. */
export async function resendCode(raw: unknown, now = Date.now(), sender = sendMail): Promise<{ ok: true } | Fail> {
  const repo = accessRepo(), id = readId(raw), own = id ? await repo.signup(id) : null;
  if (!own || own.expira <= now) return fail(410, "signup_expired");
  const wait = Math.ceil((own.enviado + RESEND_SECONDS * 1000 - now) / 1000);
  if (wait > 0) return fail(429, "wait_to_resend", wait);
  if (own.envios >= MAX_SENDS) return fail(429, "too_many_codes");
  const code = freshCode(), next = { ...own, selo: own.existe ? "" : seal(id, code), tentativas: 0, envios: own.envios + 1, enviado: now, expira: now + CODE_MINUTES * 60_000 };
  await repo.saveSignup(next, now);
  return (await mailFor(next, code, sender)) ? { ok: true } : fail(503, "email_unavailable");
}

/** Confirma o código de um pedido. O de criar conta não serve para mudar a palavra-passe, nem ao contrário. */
async function checkCode(raw: unknown, code: unknown, reset: boolean, now: number): Promise<{ ok: true; own: SignupRequest } | Fail> {
  const repo = accessRepo(), id = readId(raw);
  // Conta-se a tentativa antes de ver se acertou: muitos pedidos ao mesmo tempo não dão tentativas a mais.
  const own = id ? await repo.trySignup(id) : null;
  if (!own || own.expira <= now || (own.recuperar !== undefined) !== reset) return fail(410, "signup_expired");
  if (own.tentativas > MAX_TRIES) return fail(429, "too_many_tries");
  const digits = typeof code === "string" ? code.replace(/\s/g, "") : "";
  if (!/^\d{6}$/.test(digits) || !own.selo || !sameSeal(own.selo, seal(id, digits))) return fail(401, "invalid_code");
  return { ok: true, own };
}
const personalAccount = (p: { username: string; nome: string; email: string; hash: string }, now: number, approve: boolean): Account => ({ id: randomBytes(9).toString("base64url"), chave: accountKey(p.username), nome: p.username, pessoa: p.nome, email: p.email, hash: p.hash, criada: now, ativa: true, ...(approve ? { espera: true } : {}) });
export async function confirmSignup(raw: unknown, code: unknown, now = Date.now(), approve = false): Promise<{ ok: true; account: Account } | Fail> {
  const checked = await checkCode(raw, code, false, now), repo = accessRepo();
  if (!checked.ok) return checked;
  const { own } = checked, { id } = own;
  if (await repo.accountByEmail(own.email)) { await repo.dropSignup(id); return fail(409, "email_taken"); }
  const account = personalAccount(own, now, approve), added = await repo.addAccount(account);
  await repo.dropSignup(id);
  return added ? { ok: true, account } : fail(409, "name_taken");
}
/** Sem emails não há como avisar em segredo: quem usa um email que já tem conta é avisado no ecrã. */
export async function signupWithoutCode(data: { username: string; nome: string; email: string; senha: string }, now = Date.now(), approve = true): Promise<{ ok: true; account: Account } | Fail> {
  const repo = accessRepo();
  if ((await repo.accounts()).length >= MAX_ACCOUNTS) return fail(409, "too_many_accounts");
  if (data.email === adminEmail() || (await repo.accountByEmail(data.email))) return fail(409, "email_taken");
  const account: Account = { ...personalAccount({ ...data, hash: hashPasswordScrypt(data.senha) }, now, approve), porConfirmar: true };
  return (await repo.addAccount(account)) ? { ok: true, account } : fail(409, "name_taken");
}

/** Esqueceu-se da palavra-passe. A resposta é sempre a mesma: não diz se aquele email tem conta. */
export async function startReset(raw: unknown, now = Date.now(), sender = sendMail): Promise<{ ok: true; pedido: string } | Fail> {
  const email = cleanEmail(raw), repo = accessRepo();
  if (!email) return fail(400, "invalid_email");
  const owner = email === adminEmail(), own = owner ? null : await repo.accountByEmail(email), id = randomBytes(18).toString("base64url"), code = freshCode();
  const request: SignupRequest = { id, username: own?.nome ?? "", nome: "", email, hash: "", selo: own ? seal(id, code) : "", tentativas: 0, envios: 1, enviado: now, expira: now + CODE_MINUTES * 60_000, recuperar: own?.chave ?? "", ...(owner ? { existe: email } : {}) };
  await repo.saveSignup(request, now);
  await mailFor(request, code, sender);
  return { ok: true, pedido: id };
}
export async function finishReset(raw: unknown, code: unknown, password: unknown, now = Date.now()): Promise<{ ok: true; account: Account } | Fail> {
  // Vê-se primeiro a palavra-passe: uma fraca não pode gastar o código.
  if (!cleanPassword(password)) return fail(400, "weak_password");
  const checked = await checkCode(raw, code, true, now), repo = accessRepo();
  if (!checked.ok) return checked;
  const account = await repo.account(checked.own.recuperar ?? ""), senha = account && cleanPassword(password, account.nome, account.email, account.pessoa);
  if (!account) return fail(410, "signup_expired");
  if (!senha) return fail(400, "weak_password");
  await repo.dropSignup(checked.own.id);
  await setPassword(account, senha, now);
  return { ok: true, account };
}
