/**
 * Cópia pessoal com código. O aparelho cifra os dados antes de os enviar e o código nunca sai de lá: aqui só há um
 * bloco que ninguém consegue ler, guardado com o nome que se calcula a partir do código.
 */
import { requireSameOrigin, requireSession } from "../auth.ts";
import { classifyDbError, getSql, runWithSchemaEnsure, type SqlClient } from "../db.ts";
import { applySecurityHeaders, checkRateLimit, getClientAddress, parseJsonBody, readQueryString, sendMethodNotAllowed, type ApiRequest, type ApiResponse } from "../http-utils.ts";
import { DAY, sharedStore, type Store } from "../memoria.ts";

export type Copy = { em: number; dados: string };
const MAX = 400_000, PAUSE = 10 * 60_000;
let databaseOffUntil = 0;
const table = async (sql: SqlClient) => { await sql`CREATE TABLE IF NOT EXISTS marborobets_copias (id TEXT PRIMARY KEY, em BIGINT NOT NULL, dados TEXT NOT NULL)`; };
async function database<T>(run: (sql: SqlClient) => Promise<T>): Promise<T | null> {
  if (!process.env.DATABASE_URL?.trim() || Date.now() < databaseOffUntil) return null;
  try { const sql = getSql(); return await runWithSchemaEnsure(() => table(sql), () => run(sql)); }
  catch (error) { databaseOffUntil = Date.now() + PAUSE; console.error(JSON.stringify({ event: "copia_storage_error", reason: classifyDbError(error).reason })); return null; }
}
const memory = (): Store => sharedStore("copias-v1");
export async function loadCopy(id: string, store = memory()): Promise<Copy | null> {
  const [kept, rows] = await Promise.all([store.get<Copy>(id).catch(() => null), database(async (sql) => (await sql`SELECT em, dados FROM marborobets_copias WHERE id = ${id} LIMIT 1`) as Array<{ em: number | string; dados: string }>)]);
  const row = rows?.[0] ? { em: Number(rows[0].em), dados: rows[0].dados } : null;
  return !kept?.dados ? row : !row || kept.em >= row.em ? kept : row;
}
/** Fica nos dois sítios. Basta um para a cópia estar feita. */
export async function saveCopy(id: string, copy: Copy, store = memory()): Promise<{ base: boolean; memoria: boolean }> {
  const [base, memoria] = await Promise.all([
    database(async (sql) => { await sql`INSERT INTO marborobets_copias (id, em, dados) VALUES (${id}, ${copy.em}, ${copy.dados}) ON CONFLICT (id) DO UPDATE SET em = EXCLUDED.em, dados = EXCLUDED.dados WHERE marborobets_copias.em <= EXCLUDED.em`; return true; }),
    store.set(id, copy, 90 * DAY).then(() => store.get<Copy>(id)).then((back) => back?.em === copy.em).catch(() => false),
  ]);
  return { base: base === true, memoria };
}

const isId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
export default async function copiaHandler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET" && req.method !== "POST") return sendMethodNotAllowed(res, "GET, POST");
  if (req.method === "POST" && !requireSameOrigin(req, res)) return;
  if (!requireSession(req, res, "user")) return;
  if (!checkRateLimit(`copia:${getClientAddress(req)}`, 30, 10 * 60_000).allowed) return res.status(429).json({ error: "too_many_requests" });
  if (req.method === "GET") {
    const id = readQueryString(req, "id");
    return isId(id) ? res.status(200).json({ copia: await loadCopy(id) }) : res.status(400).json({ error: "invalid_parameters" });
  }
  const body = parseJsonBody(req), { id, em, dados } = body ?? {};
  if (!isId(id) || typeof em !== "number" || !(Math.abs(Date.now() - em) < 10 * 60_000) || typeof dados !== "string" || dados.length > MAX || !/^[A-Za-z0-9+/=]{40,}$/.test(dados)) return res.status(400).json({ error: "invalid_parameters" });
  const done = await saveCopy(id, { em, dados });
  return done.base || done.memoria ? res.status(200).json({ ok: true, ...done }) : res.status(503).json({ error: "copy_unavailable" });
}
