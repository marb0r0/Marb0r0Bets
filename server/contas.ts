/** Contas pessoais dos utilizadores: cria-as o administrador ou a própria pessoa (`registo.ts`). Entra-se com o username ou o email. */
import { randomBytes, randomInt } from "node:crypto";
import { accessRepo, changeControls, refreshControls, type Account } from "./acessos.ts";
import { dropConversation } from "./duvidas.ts";
import { hashPasswordScrypt, verifyScryptHash } from "./auth.ts";
import { isStrong } from "../src/lib/senha-forte.ts";

export const MAX_ACCOUNTS = 1000;
/** "Zé Silva" e "ze silva" são a mesma conta. */
export const accountKey = (nome: string): string => nome.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
export const cleanName = (raw: unknown): string | null => { const nome = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : ""; return /^[\p{L}\d][\p{L}\d ._-]{1,29}$/u.test(nome) ? nome : null; };
// Sem letras e números que se confundem (l, 1, o, 0): a palavra-passe pode ter de ser ditada ou escrita à mão.
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
export const newPassword = (): string => Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join("")).join("-");

/** Com um nome que não existe faz-se a mesma conta, para o tempo de resposta não dizer quem tem conta. */
let decoy = "";
export async function findAccount(nome: unknown, password: string): Promise<{ account: Account | null; known: string | null }> {
  const key = typeof nome === "string" ? accountKey(nome).slice(0, 60) : "", found = !key ? null : key.includes("@") ? await accessRepo().accountByEmail(String(nome).trim().toLowerCase()) : await accessRepo().account(key);
  const right = verifyScryptHash(found?.hash ?? (decoy ||= hashPasswordScrypt(randomBytes(12).toString("hex"))), password.trim());
  return { account: found && right ? found : null, known: found?.nome ?? null };
}

/** As sessões desta conta abertas até agora deixam de valer. */
export async function closeSessions(id: string, now: number): Promise<void> {
  const { contas } = await refreshControls(now, true), week = now - 8 * 86_400_000;
  // As marcas com mais de uma semana já não servem: nenhuma sessão dura tanto.
  await changeControls({ contas: { ...Object.fromEntries(Object.entries(contas).filter(([, at]) => at > week)), [id]: now } }, now);
  await accessRepo().forget({ conta: id }).catch(() => undefined);
}
export type AccountResult = { ok: true; nome: string; senha?: string; /** Para quem se avisa que já pode entrar. */ email?: string } | { ok: false; code: number; error: string };
const fail = (code: number, error: string): AccountResult => ({ ok: false, code, error });

export async function createAccount(raw: unknown, now = Date.now()): Promise<AccountResult> {
  const nome = cleanName(raw), repo = accessRepo();
  if (!nome) return fail(400, "invalid_name");
  if ((await repo.accounts()).length >= MAX_ACCOUNTS) return fail(409, "too_many_accounts");
  const senha = newPassword(), added = await repo.addAccount({ id: randomBytes(9).toString("base64url"), chave: accountKey(nome), nome, hash: hashPasswordScrypt(senha), criada: now, ativa: true });
  return added ? { ok: true, nome, senha } : fail(409, "name_taken");
}
/** Muda uma conta. Em todos os casos, quem estava dentro com ela sai; só voltar a ligá-la não mexe em sessões. */
export async function changeAccount(action: "senha" | "ligar" | "desligar" | "apagar" | "aprovar", id: unknown, now = Date.now()): Promise<AccountResult> {
  const repo = accessRepo(), own = (await repo.accounts()).find((a) => a.id === id);
  if (!own) return fail(404, "account_not_found");
  const senha = action === "senha" ? newPassword() : undefined;
  if (action === "apagar") { await dropConversation(`c-${own.id}`); await repo.dropAccount(own.chave); }
  else if (action === "aprovar") await repo.changeAccount(own.chave, { espera: false });
  else await repo.changeAccount(own.chave, senha ? { hash: hashPasswordScrypt(senha) } : { ativa: action === "ligar" });
  if (action !== "ligar" && action !== "aprovar") await closeSessions(own.id, now);
  return { ok: true, nome: own.nome, ...(action === "aprovar" && own.espera && own.email ? { email: own.email } : {}), ...(senha ? { senha } : {}) };
}

/* ── O que a própria pessoa pode mudar ─────────────────────────────── */

export const cleanPerson = (raw: unknown): string | null => { const v = typeof raw === "string" ? raw.normalize("NFC").replace(/\s+/g, " ").trim() : ""; return /^[\p{L}][\p{L}\p{M} .'’-]{1,59}$/u.test(v) ? v : null; };
/** A palavra-passe escolhida por alguém: tem de ser forte e não levar o nome, o username nem o email. */
export const cleanPassword = (raw: unknown, ...not: Array<string | undefined>): string | null => { const v = typeof raw === "string" ? raw.trim() : ""; return v.length <= 256 && isStrong(v, not) ? v : null; };
export const accountById = async (id: string): Promise<Account | null> => (await accessRepo().accounts()).find((a) => a.id === id) ?? null;
/** Muda a palavra-passe e fecha todas as sessões abertas com a antiga. */
export async function setPassword(own: Account, senha: string, now = Date.now()): Promise<void> {
  await accessRepo().changeAccount(own.chave, { hash: hashPasswordScrypt(senha) });
  await closeSessions(own.id, now);
}
