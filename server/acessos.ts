/**
 * Quem está dentro da app e o que o administrador decidiu: sessões abertas, registo de entradas e controlos.
 * A verdade está na base de dados. A cópia na memória partilhada evita acordá-la em cada pedido, que gastava a quota gratuita.
 * Não se guarda o endereço de internet de ninguém: só o navegador, o sistema e o país.
 */
import { createHash, randomUUID } from "node:crypto";
import { ensureAccessTable, getSql } from "./db.ts";
import { DAY, sharedStore, type Store } from "./memoria.ts";
import type { ApiRequest } from "./http-utils.ts";

export type AccessRole = "admin" | "user";
/** Páginas que se podem esconder aos utilizadores. Resultados fica sempre à vista: é a prova do que a app vale. */
export const HIDEABLE = ["vivo", "multiplas", "equipas", "apostas"] as const;
export type Controls = {
  /** Os utilizadores não entram, e os que estão dentro saem. */ fechado: boolean;
  /** Entra-se também só com a palavra-passe comum, sem conta própria. Desligada de origem desde 2/1/2027. */ geral: boolean;
  /** Cada pessoa pode criar a sua conta. */ registo: boolean;
  /** Uma conta criada pela própria pessoa espera pelo "sim" do administrador. */ aprovar: boolean;
  /** Não sai nenhuma aposta nova; as que já saíram seguem até ao fim. */ pausa: boolean;
  aviso: string; lucro: boolean; publicidade: boolean; esconder: string[];
  /** Sessões abertas até esta hora deixam de valer. */ desde: Record<AccessRole, number>;
  /** O mesmo, para as sessões de cada conta pessoal. */ contas: Record<string, number>;
  /** Sessões terminadas uma a uma, com a hora a que acabavam. */ fora: Record<string, number>;
};
/** `chave`: o nome sem acentos nem maiúsculas, que não se repete. */
export type Account = { id: string; chave: string; nome: string; hash: string; criada: number; ativa: boolean; /** Só nas contas criadas pela própria pessoa. */ pessoa?: string; email?: string; /** À espera de aprovação. */ espera?: boolean; /** Criada sem código: ninguém provou que o email é dela. */ porConfirmar?: boolean };
/** Conta por confirmar. `selo`: resumo do código, nunca o código. `existe`: username de quem já usa este email. */
export type SignupRequest = { id: string; username: string; nome: string; email: string; hash: string; selo: string; tentativas: number; envios: number; enviado: number; expira: number; existe?: string; /** Pedido para mudar a palavra-passe da conta com esta chave; vazia se o email não tem conta. */ recuperar?: string };
export type Session = { id: string; papel: AccessRole; conta?: string; aparelho: string; pais: string; criada: number; visto: number; expira: number };
export type LogAction = "entrou" | "falhou" | "codigo" | "bloqueado" | "saiu" | "terminou" | "controlo" | "conta";
export type LogRow = { em: number; acao: LogAction; papel: AccessRole; aparelho: string; pais: string; nota?: string; /** De quem era a conta pessoal. */ nome?: string };

const DEFAULTS: Controls = { fechado: false, geral: false, registo: true, aprovar: true, pausa: false, aviso: "", lucro: true, publicidade: true, esconder: [], desde: { admin: 0, user: 0 }, contas: {}, fora: {} };
const isDict = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const time = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const times = (v: unknown): Record<string, number> => Object.fromEntries(Object.entries(isDict(v) ? v : {}).filter(([, at]) => time(at) > 0)) as Record<string, number>;
export function cleanControls(raw: unknown): Controls {
  const r = isDict(raw) ? raw : {}, since = isDict(r.desde) ? r.desde : {};
  return {
    fechado: r.fechado === true, geral: r.geral === true, registo: r.registo !== false, aprovar: r.aprovar !== false, pausa: r.pausa === true, aviso: typeof r.aviso === "string" ? r.aviso.trim().slice(0, 240) : "", lucro: r.lucro !== false, publicidade: r.publicidade !== false,
    esconder: Array.isArray(r.esconder) ? HIDEABLE.filter((id) => (r.esconder as unknown[]).includes(id)) : [],
    desde: { admin: time(since.admin), user: time(since.user) }, contas: times(r.contas), fora: times(r.fora),
  };
}
/** O que qualquer pessoa com sessão pode saber. */
export const publicControls = ({ aviso, lucro, publicidade, esconder }: Controls) => ({ aviso, lucro, publicidade, esconder });

export interface AccessRepo {
  read(): Promise<unknown>;
  patch(part: Partial<Controls>): Promise<unknown>;
  revoke(id: string, until: number, now: number): Promise<unknown>;
  see(session: Session): Promise<void>;
  forget(where: { id: string } | { papel: AccessRole } | { conta: string }): Promise<void>;
  sessions(now: number): Promise<Session[]>;
  log(row: LogRow): Promise<void>;
  logs(limit: number): Promise<LogRow[]>;
  accounts(): Promise<Account[]>;
  account(chave: string): Promise<Account | null>;
  /** `false` quando o nome já existe. */ addAccount(account: Account): Promise<boolean>;
  changeAccount(chave: string, part: Partial<Pick<Account, "hash" | "ativa" | "pessoa" | "espera">>): Promise<void>;
  dropAccount(chave: string): Promise<void>;
  accountByEmail(email: string): Promise<Account | null>;
  saveSignup(request: SignupRequest, now: number): Promise<void>;
  signup(id: string): Promise<SignupRequest | null>;
  /** Soma uma tentativa e devolve o pedido já com ela contada. */ trySignup(id: string): Promise<SignupRequest | null>;
  dropSignup(id: string): Promise<void>;
}
const LOG_DAYS = 90, LOG_MAX = 1000, SESSION = "sessao", LOG = "registo", ACCOUNT = "conta", SIGNUP = "pedido";

const database: AccessRepo = {
  async read() { const sql = getSql(); await ensureAccessTable(sql); return ((await sql`SELECT dados FROM marborobets_acessos WHERE id = 'controlos'`) as Array<{ dados: unknown }>)[0]?.dados ?? {}; },
  async patch(part) {
    const sql = getSql(), dados = JSON.stringify(part); await ensureAccessTable(sql);
    return ((await sql`INSERT INTO marborobets_acessos (id, tipo, em, dados) VALUES ('controlos', 'controlos', ${Date.now()}, ${dados}::jsonb)
      ON CONFLICT (id) DO UPDATE SET em = EXCLUDED.em, dados = marborobets_acessos.dados || EXCLUDED.dados RETURNING dados`) as Array<{ dados: unknown }>)[0]?.dados;
  },
  // Num só comando: duas pessoas a sair ao mesmo tempo não apagam a saída uma da outra.
  async revoke(id, until, now) {
    const sql = getSql(), one = JSON.stringify({ [id]: until }), first = JSON.stringify({ fora: { [id]: until } }); await ensureAccessTable(sql);
    return ((await sql`INSERT INTO marborobets_acessos (id, tipo, em, dados) VALUES ('controlos', 'controlos', ${now}, ${first}::jsonb)
      ON CONFLICT (id) DO UPDATE SET em = EXCLUDED.em, dados = jsonb_set(marborobets_acessos.dados, '{fora}',
        COALESCE((SELECT jsonb_object_agg(key, value) FROM jsonb_each(COALESCE(marborobets_acessos.dados->'fora', '{}'::jsonb)) WHERE (value #>> '{}')::bigint > ${now}::bigint), '{}'::jsonb) || ${one}::jsonb)
      RETURNING dados`) as Array<{ dados: unknown }>)[0]?.dados;
  },
  async see(s) {
    const sql = getSql(), dados = JSON.stringify(s); await ensureAccessTable(sql);
    await sql`INSERT INTO marborobets_acessos (id, tipo, em, dados) VALUES (${`s:${s.id}`}, ${SESSION}, ${s.visto}, ${dados}::jsonb)
      ON CONFLICT (id) DO UPDATE SET em = EXCLUDED.em, dados = EXCLUDED.dados || jsonb_build_object('criada', marborobets_acessos.dados->'criada')`;
  },
  async forget(where) {
    const sql = getSql(); await ensureAccessTable(sql);
    if ("id" in where) await sql`DELETE FROM marborobets_acessos WHERE id = ${`s:${where.id}`}`;
    else if ("conta" in where) await sql`DELETE FROM marborobets_acessos WHERE tipo = ${SESSION} AND dados->>'conta' = ${where.conta}`;
    else await sql`DELETE FROM marborobets_acessos WHERE tipo = ${SESSION} AND dados->>'papel' = ${where.papel}`;
  },
  async sessions(now) {
    const sql = getSql(); await ensureAccessTable(sql);
    return ((await sql`SELECT dados FROM marborobets_acessos WHERE tipo = ${SESSION} AND (dados->>'expira')::bigint > ${now} ORDER BY em DESC LIMIT 200`) as Array<{ dados: Session }>).map((r) => r.dados);
  },
  async log(row) {
    const sql = getSql(), dados = JSON.stringify(row); await ensureAccessTable(sql);
    await sql`INSERT INTO marborobets_acessos (id, tipo, em, dados) VALUES (${`r:${randomUUID()}`}, ${LOG}, ${row.em}, ${dados}::jsonb)`;
    // A limpeza faz-se de vez em quando: o registo não cresce sem fim, mesmo com alguém a tentar entrar o dia todo.
    if (Math.random() < 0.05) await sql`DELETE FROM marborobets_acessos WHERE (tipo = ${LOG} AND (em < ${row.em - LOG_DAYS * DAY * 1000} OR id IN (SELECT id FROM marborobets_acessos WHERE tipo = ${LOG} ORDER BY em DESC OFFSET ${LOG_MAX}))) OR (tipo = ${SESSION} AND (dados->>'expira')::bigint < ${row.em})`;
  },
  async logs(limit) { const sql = getSql(); await ensureAccessTable(sql); return ((await sql`SELECT dados FROM marborobets_acessos WHERE tipo = ${LOG} ORDER BY em DESC LIMIT ${limit}`) as Array<{ dados: LogRow }>).map((r) => r.dados); },
  async accounts() { const sql = getSql(); await ensureAccessTable(sql); return ((await sql`SELECT dados FROM marborobets_acessos WHERE tipo = ${ACCOUNT} ORDER BY id`) as Array<{ dados: Account }>).map((r) => r.dados); },
  async account(chave) { const sql = getSql(); await ensureAccessTable(sql); return ((await sql`SELECT dados FROM marborobets_acessos WHERE id = ${`c:${chave}`}`) as Array<{ dados: Account }>)[0]?.dados ?? null; },
  async addAccount(a) {
    const sql = getSql(), dados = JSON.stringify(a); await ensureAccessTable(sql);
    return ((await sql`INSERT INTO marborobets_acessos (id, tipo, em, dados) VALUES (${`c:${a.chave}`}, ${ACCOUNT}, ${a.criada}, ${dados}::jsonb) ON CONFLICT (id) DO NOTHING RETURNING id`) as unknown[]).length === 1;
  },
  async changeAccount(chave, part) { const sql = getSql(), dados = JSON.stringify(part); await ensureAccessTable(sql); await sql`UPDATE marborobets_acessos SET dados = dados || ${dados}::jsonb WHERE id = ${`c:${chave}`}`; },
  async dropAccount(chave) { const sql = getSql(); await ensureAccessTable(sql); await sql`DELETE FROM marborobets_acessos WHERE id = ${`c:${chave}`}`; },
  async accountByEmail(email) { const sql = getSql(); await ensureAccessTable(sql); return ((await sql`SELECT dados FROM marborobets_acessos WHERE tipo = ${ACCOUNT} AND dados->>'email' = ${email} LIMIT 1`) as Array<{ dados: Account }>)[0]?.dados ?? null; },
  async saveSignup(r, now) {
    const sql = getSql(), dados = JSON.stringify(r); await ensureAccessTable(sql);
    // Os pedidos que ninguém confirmou não ficam guardados.
    await sql`DELETE FROM marborobets_acessos WHERE tipo = ${SIGNUP} AND em < ${now}`;
    await sql`INSERT INTO marborobets_acessos (id, tipo, em, dados) VALUES (${`p:${r.id}`}, ${SIGNUP}, ${r.expira}, ${dados}::jsonb) ON CONFLICT (id) DO UPDATE SET em = EXCLUDED.em, dados = EXCLUDED.dados`;
  },
  async signup(id) { const sql = getSql(); await ensureAccessTable(sql); return ((await sql`SELECT dados FROM marborobets_acessos WHERE id = ${`p:${id}`}`) as Array<{ dados: SignupRequest }>)[0]?.dados ?? null; },
  async trySignup(id) { const sql = getSql(); await ensureAccessTable(sql); return ((await sql`UPDATE marborobets_acessos SET dados = jsonb_set(dados, '{tentativas}', to_jsonb((dados->>'tentativas')::int + 1)) WHERE id = ${`p:${id}`} RETURNING dados`) as Array<{ dados: SignupRequest }>)[0]?.dados ?? null; },
  async dropSignup(id) { const sql = getSql(); await ensureAccessTable(sql); await sql`DELETE FROM marborobets_acessos WHERE id = ${`p:${id}`}`; },
};
/** Sem base de dados, neste computador e nos testes. Esquece tudo ao fechar. */
export function memoryRepo(): AccessRepo {
  let controls: Record<string, unknown> = {};
  let rows: LogRow[] = [];
  const open = new Map<string, Session>(), people = new Map<string, Account>(), waiting = new Map<string, SignupRequest>();
  return {
    read: async () => controls,
    patch: async (part) => (controls = { ...controls, ...part }),
    revoke: async (id, until, now) => (controls = { ...controls, fora: { ...Object.fromEntries(Object.entries(cleanControls(controls).fora).filter(([, t]) => t > now)), [id]: until } }),
    see: async (s) => void open.set(s.id, { ...s, criada: open.get(s.id)?.criada ?? s.criada }),
    forget: async (where) => { for (const s of [...open.values()]) if ("id" in where ? s.id === where.id : "conta" in where ? s.conta === where.conta : s.papel === where.papel) open.delete(s.id); },
    sessions: async (now) => [...open.values()].filter((s) => s.expira > now).sort((a, b) => b.visto - a.visto),
    log: async (row) => { rows = [row, ...rows].slice(0, LOG_MAX); },
    logs: async (limit) => rows.slice(0, limit),
    accounts: async () => [...people.values()].sort((a, b) => a.chave.localeCompare(b.chave)),
    account: async (chave) => people.get(chave) ?? null,
    addAccount: async (a) => !people.has(a.chave) && Boolean(people.set(a.chave, a)),
    changeAccount: async (chave, part) => { const own = people.get(chave); if (own) people.set(chave, { ...own, ...part }); },
    dropAccount: async (chave) => void people.delete(chave),
    accountByEmail: async (email) => [...people.values()].find((a) => a.email === email) ?? null,
    saveSignup: async (r, now) => { for (const old of [...waiting.values()]) if (old.expira < now) waiting.delete(old.id); waiting.set(r.id, r); },
    signup: async (id) => waiting.get(id) ?? null,
    trySignup: async (id) => { const own = waiting.get(id); if (!own) return null; const next = { ...own, tentativas: own.tentativas + 1 }; waiting.set(id, next); return next; },
    dropSignup: async (id) => void waiting.delete(id),
  };
}
let local: AccessRepo | null = null, chosen: AccessRepo | null = null;
export const accessRepo = (): AccessRepo => chosen ?? (process.env.DATABASE_URL?.trim() ? database : (local ??= memoryRepo()));

/* ── Controlos em vigor ───────────────────────────────────────────── */

const INSTANCE_MS = 10_000, COPY_MS = 6 * 3_600_000, PAUSE_MS = 60_000, WAIT_MS = 4_000;
const store = (): Store => sharedStore("acessos-v1");
let current: Controls = DEFAULTS, readAt = 0, pausedUntil = 0;
export const controlsNow = (): Controls => current;
/** Só para os testes. */
export function resetAccess(repo: AccessRepo | null = null): void { chosen = repo; local = null; current = DEFAULTS; readAt = 0; pausedUntil = 0; }

const soon = async <T>(work: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([work, new Promise<never>((_, fail) => { timer = setTimeout(() => fail(new Error("timeout")), WAIT_MS); })]); } finally { clearTimeout(timer); }
};
async function keep(raw: unknown, now: number): Promise<Controls> {
  current = cleanControls(raw); readAt = now;
  await store().set("controlos", { em: now, valor: current }, 30 * DAY).catch(() => undefined);
  return current;
}
/**
 * Lê os controlos antes de se decidir quem é a pessoa. Se a base de dados não responder, vale a última cópia conhecida:
 * uma avaria não pode pôr toda a gente na rua, e a assinatura da sessão continua a ser verificada.
 */
export async function refreshControls(now = Date.now(), fresh = false): Promise<Controls> {
  if (!fresh && now - readAt < INSTANCE_MS) return current;
  const copy = await store().get<{ em: number; valor: unknown }>("controlos").catch(() => null);
  if (!fresh && copy && now - copy.em < COPY_MS) { current = cleanControls(copy.valor); readAt = now; return current; }
  if (now >= pausedUntil) try { return await keep(await soon(accessRepo().read()), now); } catch (error) {
    pausedUntil = now + PAUSE_MS;
    console.warn("acessos: base sem resposta", error instanceof Error ? error.message : "");
  }
  if (copy) current = cleanControls(copy.valor);
  readAt = now;
  return current;
}
export const changeControls = async (part: Partial<Controls>, now = Date.now()): Promise<Controls> => keep(await soon(accessRepo().patch(part)), now);

/** As apostas novas estão paradas: pela variável da Vercel ou pelo botão do administrador. */
export const pausedByEnv = (): boolean => process.env.RECOMMENDATIONS_PAUSED === "1";
export const recommendationsPaused = async (): Promise<boolean> => pausedByEnv() || (await refreshControls()).pausa;

/* ── Sessões ─────────────────────────────────────────────────────── */

/** A lista mostra este número e nunca o da própria sessão. */
export const sessionId = (nonce: string): string => createHash("sha256").update(nonce).digest("hex").slice(0, 20);
export const isRevoked = (s: { id: string; papel: AccessRole; criada: number; conta?: string }, c = current): boolean => (s.papel === "user" && (c.fechado || (!s.conta && !c.geral))) || (s.conta !== undefined && s.criada <= (c.contas[s.conta] ?? 0)) || s.criada <= c.desde[s.papel] || s.id in c.fora;
export async function endSession(s: { id: string; expira: number }, now = Date.now()): Promise<void> {
  await keep(await soon(accessRepo().revoke(s.id, s.expira, now)), now);
  await accessRepo().forget({ id: s.id }).catch(() => undefined);
}
export async function endAll(papel: AccessRole, now = Date.now()): Promise<void> {
  const { desde } = await refreshControls(now, true);
  await changeControls({ desde: { ...desde, [papel]: now } }, now);
  await accessRepo().forget({ papel }).catch(() => undefined);
}
/** Aponta que a sessão está em uso, no máximo de 6 em 6 horas: mais do que isso acordava a base sem proveito. */
export async function seeSession(s: Session, always = false): Promise<void> {
  try {
    if (!always && (await store().get(`visto:${s.id}`))) return;
    await soon(accessRepo().see(s));
    await store().set(`visto:${s.id}`, 1, COPY_MS / 1000);
  } catch { /* a lista fica por atualizar; a pessoa entra à mesma */ }
}

/* ── Aparelho e registo ──────────────────────────────────────────── */

const header = (req: ApiRequest, name: string): string => { const v = req.headers?.[name]; return (Array.isArray(v) ? v[0] : v) ?? ""; };
export function deviceOf(req: ApiRequest): { aparelho: string; pais: string } {
  const ua = header(req, "user-agent"), country = header(req, "x-vercel-ip-country");
  const browser = /Edg(e|A|iOS)?\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "";
  const system = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  return { aparelho: [browser, system].filter(Boolean).join(", ") || "Aparelho desconhecido", pais: /^[A-Z]{2}$/.test(country) ? country : "" };
}
/** Uma falha a escrever o registo não impede ninguém de entrar. */
export async function writeLog(req: ApiRequest, acao: LogAction, papel: AccessRole, nota?: string, nome?: string): Promise<void> {
  try { await soon(accessRepo().log({ em: Date.now(), acao, papel, ...deviceOf(req), ...(nota ? { nota } : {}), ...(nome ? { nome } : {}) })); } catch { console.warn("acessos: registo por escrever"); }
}
