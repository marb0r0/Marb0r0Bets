/**
 * As conversas entre as pessoas e o administrador, e o que ele ensinou ao assistente.
 * A conversa com o assistente não se guarda. Fica o que a própria pessoa decidiu enviar ao administrador e, sem dizer de quem,
 * as perguntas a que o assistente não soube responder.
 */
import { createHash, randomUUID } from "node:crypto";
import { ensureAccessTable, getSql } from "./db.ts";
import { DAY, sharedStore } from "./memoria.ts";
import { responder, type Licao } from "../src/lib/assistente.ts";

export type Mensagem = { id: string; fio: string; de: "pessoa" | "admin"; texto: string; /** O que já tinha perguntado ao assistente. */ antes?: string[]; em: number };
export type Fio = { id: string; nome: string; conta?: string; estado: "aberta" | "respondida" | "fechada"; /** Por ler. */ novoAdmin: boolean; novoPessoa: boolean; ultima: string; em: number };
/** Uma pergunta sem resposta. Não diz quem a fez. */
export type Falta = { id: string; pergunta: string; vezes: number; em: number };
export interface DuvidasRepo {
  faltas(): Promise<Falta[]>; addFalta(f: Falta): Promise<void>; dropFalta(id: string): Promise<void>; cleanFaltas(before: number): Promise<void>;
  fios(): Promise<Fio[]>; fio(id: string): Promise<Fio | null>; saveFio(fio: Fio): Promise<void>; patchFio(id: string, part: Partial<Fio>): Promise<void>;
  mensagens(fio: string): Promise<Mensagem[]>; addMensagem(m: Mensagem): Promise<void>; drop(fio: string): Promise<void>; clean(before: number): Promise<void>;
  licoes(): Promise<Licao[]>; addLicao(l: Licao): Promise<void>; dropLicao(id: string): Promise<void>;
}
const THREAD = "duvida-fio", MESSAGE = "duvida", LESSON = "duvida-licao", GAP = "duvida-falta", MOST = 200;
export const KEEP_DAYS = 180, MAX_TEXT = 1000, MAX_LESSONS = 300, GAP_DAYS = 60, MAX_GAPS = 100;

const sqlReady = async () => { const sql = getSql(); await ensureAccessTable(sql); return sql; };
const database: DuvidasRepo = {
  async faltas() { const sql = await sqlReady(); return ((await sql`SELECT dados FROM marborobets_acessos WHERE tipo = ${GAP} ORDER BY em DESC LIMIT ${MAX_GAPS}`) as Array<{ dados: Falta }>).map((r) => r.dados); },
  async addFalta(f) { const sql = await sqlReady(), dados = JSON.stringify(f); await sql`INSERT INTO marborobets_acessos (id, tipo, em, dados) VALUES (${`n:${f.id}`}, ${GAP}, ${f.em}, ${dados}::jsonb) ON CONFLICT (id) DO UPDATE SET em = EXCLUDED.em, dados = EXCLUDED.dados || jsonb_build_object('vezes', COALESCE((marborobets_acessos.dados->>'vezes')::int, 0) + 1)`; },
  async dropFalta(id) { const sql = await sqlReady(); await sql`DELETE FROM marborobets_acessos WHERE id = ${`n:${id}`} AND tipo = ${GAP}`; },
  async cleanFaltas(before) { const sql = await sqlReady(); await sql`DELETE FROM marborobets_acessos WHERE tipo = ${GAP} AND (em < ${before} OR id NOT IN (SELECT id FROM marborobets_acessos WHERE tipo = ${GAP} ORDER BY em DESC LIMIT ${MAX_GAPS}))`; },
  async fios() { const sql = await sqlReady(); return ((await sql`SELECT dados FROM marborobets_acessos WHERE tipo = ${THREAD} ORDER BY em DESC LIMIT 200`) as Array<{ dados: Fio }>).map((r) => r.dados); },
  async fio(id) { const sql = await sqlReady(); return ((await sql`SELECT dados FROM marborobets_acessos WHERE id = ${`f:${id}`}`) as Array<{ dados: Fio }>)[0]?.dados ?? null; },
  async saveFio(f) { const sql = await sqlReady(), dados = JSON.stringify(f); await sql`INSERT INTO marborobets_acessos (id, tipo, em, dados) VALUES (${`f:${f.id}`}, ${THREAD}, ${f.em}, ${dados}::jsonb) ON CONFLICT (id) DO UPDATE SET em = EXCLUDED.em, dados = marborobets_acessos.dados || EXCLUDED.dados`; },
  async patchFio(id, part) { const sql = await sqlReady(), dados = JSON.stringify(part); await sql`UPDATE marborobets_acessos SET dados = dados || ${dados}::jsonb WHERE id = ${`f:${id}`}`; },
  async mensagens(fio) { const sql = await sqlReady(); return ((await sql`SELECT dados FROM marborobets_acessos WHERE tipo = ${MESSAGE} AND dados->>'fio' = ${fio} ORDER BY em DESC LIMIT ${MOST}`) as Array<{ dados: Mensagem }>).map((r) => r.dados).reverse(); },
  async addMensagem(m) { const sql = await sqlReady(), dados = JSON.stringify(m); await sql`INSERT INTO marborobets_acessos (id, tipo, em, dados) VALUES (${`d:${m.id}`}, ${MESSAGE}, ${m.em}, ${dados}::jsonb)`; },
  async drop(fio) { const sql = await sqlReady(); await sql`DELETE FROM marborobets_acessos WHERE id = ${`f:${fio}`} OR (tipo = ${MESSAGE} AND dados->>'fio' = ${fio})`; },
  async clean(before) { const sql = await sqlReady(); await sql`DELETE FROM marborobets_acessos WHERE tipo IN (${THREAD}, ${MESSAGE}) AND em < ${before}`; },
  async licoes() { const sql = await sqlReady(); return ((await sql`SELECT dados FROM marborobets_acessos WHERE tipo = ${LESSON} ORDER BY em DESC LIMIT ${MAX_LESSONS}`) as Array<{ dados: Licao }>).map((r) => r.dados); },
  async addLicao(l) { const sql = await sqlReady(), dados = JSON.stringify(l); await sql`INSERT INTO marborobets_acessos (id, tipo, em, dados) VALUES (${`l:${l.id}`}, ${LESSON}, ${l.em}, ${dados}::jsonb)`; },
  async dropLicao(id) { const sql = await sqlReady(); await sql`DELETE FROM marborobets_acessos WHERE id = ${`l:${id}`} AND tipo = ${LESSON}`; },
};
export function memoryDuvidas(): DuvidasRepo {
  const fios = new Map<string, Fio>(), licoes = new Map<string, Licao>(), faltas = new Map<string, Falta>(); let list: Mensagem[] = [];
  return {
    faltas: async () => [...faltas.values()].sort((a, b) => b.em - a.em).slice(0, MAX_GAPS), addFalta: async (f) => void faltas.set(f.id, { ...f, vezes: (faltas.get(f.id)?.vezes ?? 0) + 1 }), dropFalta: async (id) => void faltas.delete(id),
    cleanFaltas: async (before) => { [...faltas.values()].sort((a, b) => b.em - a.em).forEach((f, i) => { if (f.em < before || i >= MAX_GAPS) faltas.delete(f.id); }); },
    fios: async () => [...fios.values()].sort((a, b) => b.em - a.em), fio: async (id) => fios.get(id) ?? null, saveFio: async (f) => void fios.set(f.id, f), patchFio: async (id, part) => { const own = fios.get(id); if (own) fios.set(id, { ...own, ...part }); },
    mensagens: async (fio) => list.filter((m) => m.fio === fio).slice(-MOST), addMensagem: async (m) => void list.push(m), drop: async (fio) => { fios.delete(fio); list = list.filter((m) => m.fio !== fio); },
    clean: async (before) => { list = list.filter((m) => m.em >= before); for (const f of [...fios.values()]) if (f.em < before) fios.delete(f.id); },
    licoes: async () => [...licoes.values()].sort((a, b) => b.em - a.em), addLicao: async (l) => void licoes.set(l.id, l), dropLicao: async (id) => void licoes.delete(id),
  };
}
let local: DuvidasRepo | null = null, chosen: DuvidasRepo | null = null, lessonsKept: { at: number; list: Licao[] } | null = null;
export const duvidasRepo = (): DuvidasRepo => chosen ?? (process.env.DATABASE_URL?.trim() ? database : (local ??= memoryDuvidas()));
/** Só para os testes. */
export function resetDuvidas(repo: DuvidasRepo | null = null): void { chosen = repo; local = null; lessonsKept = null; }

/* ── Por ler: fica na memória partilhada, para o menu não acordar a base de dados ── */

const marks = () => sharedStore("duvidas-v1");
export const ADMIN_BOX = "admin";
export const setNew = (box: string, on: boolean): Promise<void> => marks().set(`novo:${box}`, on ? 1 : 0, 60 * DAY).catch(() => undefined);
export const hasNew = async (box: string): Promise<boolean> => (await marks().get<number>(`novo:${box}`).catch(() => null)) === 1;

/* ── Mensagens ── */

export const cleanText = (raw: unknown, max = MAX_TEXT): string => (typeof raw === "string" ? raw.normalize("NFC").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, max) : "");
const short = (text: string): string => { const one = text.replace(/\s+/g, " "); return one.length > 90 ? `${one.slice(0, 89).trimEnd()}…` : one; };
/** `primeira`: o administrador ainda não tinha nada desta pessoa por ler. Só nesse caso se avisa. */
export async function askAdmin(own: { id: string; nome: string; conta?: string }, texto: string, antes: string[], now = Date.now()): Promise<{ primeira: boolean }> {
  const repo = duvidasRepo(), before = await repo.fio(own.id);
  await repo.addMensagem({ id: randomUUID(), fio: own.id, de: "pessoa", texto, ...(antes.length ? { antes } : {}), em: now });
  await repo.saveFio({ ...own, estado: "aberta", novoAdmin: true, novoPessoa: before?.novoPessoa ?? false, ultima: short(texto), em: now });
  await setNew(ADMIN_BOX, true);
  return { primeira: !before?.novoAdmin };
}
export async function answerPerson(id: string, texto: string, now = Date.now()): Promise<{ fio: Fio; /** Ainda não tinha outra resposta por ler. */ primeira: boolean } | null> {
  const repo = duvidasRepo(), fio = await repo.fio(id);
  if (!fio) return null;
  await repo.addMensagem({ id: randomUUID(), fio: id, de: "admin", texto, em: now });
  const next: Fio = { ...fio, estado: "respondida", novoAdmin: false, novoPessoa: true, ultima: short(texto), em: now };
  await repo.saveFio(next); await setNew(id, true);
  return { fio: next, primeira: !fio.novoPessoa };
}
/** Apaga a conversa de uma conta. Corre antes de a conta sair: se falhar, a conta fica e dá para tentar outra vez. */
export async function dropConversation(id: string): Promise<void> { await duvidasRepo().drop(id); await setNew(id, false); }
export const cleanOld = async (now = Date.now()): Promise<void> => { const repo = duvidasRepo(); await Promise.all([repo.clean(now - KEEP_DAYS * DAY * 1000).catch(() => undefined), repo.cleanFaltas(now - GAP_DAYS * DAY * 1000).catch(() => undefined)]); };

/* ── O que o assistente não soube responder ── */

const gapId = (question: string): string => createHash("sha256").update(question.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()).digest("hex").slice(0, 16);
/** Chega já sem emails, números compridos e ligações. A mesma pergunta conta mais uma vez, não ocupa outra linha. */
export async function noteGap(raw: string, now = Date.now()): Promise<void> {
  const pergunta = cleanText(raw, 160).replace(/\s+/g, " ");
  if (pergunta.length >= 8) await duvidasRepo().addFalta({ id: gapId(pergunta), pergunta, vezes: 1, em: now });
}
/** Só as que continuam sem resposta: o assistente pode ter aprendido entretanto. As mais repetidas primeiro. */
export const openGaps = async (licoes: readonly Licao[]): Promise<Falta[]> => (await duvidasRepo().faltas()).filter((f) => responder(f.pergunta, {}, licoes).tema === "nao-sei").sort((a, b) => b.vezes - a.vezes || b.em - a.em).slice(0, 30);

/* ── O que o administrador ensinou ── */

export async function loadLessons(now = Date.now()): Promise<Licao[]> {
  if (lessonsKept && now - lessonsKept.at < 60_000) return lessonsKept.list;
  const copy = await marks().get<Licao[]>("licoes").catch(() => null), list = copy ?? await duvidasRepo().licoes();
  if (!copy) await marks().set("licoes", list, 6 * 3600).catch(() => undefined);
  lessonsKept = { at: now, list };
  return list;
}
async function refreshLessons(): Promise<void> { lessonsKept = null; const list = await duvidasRepo().licoes(); await marks().set("licoes", list, 6 * 3600).catch(() => undefined); }
export async function teach(pergunta: string, resposta: string, now = Date.now()): Promise<boolean> {
  const repo = duvidasRepo(), list = await repo.licoes();
  if (list.length >= MAX_LESSONS) return false;
  // A mesma pergunta ensinada outra vez fica com a resposta nova.
  for (const old of list) if (old.pergunta.toLowerCase() === pergunta.toLowerCase()) await repo.dropLicao(old.id);
  await repo.addLicao({ id: randomUUID().slice(0, 8), pergunta, resposta, em: now }); await refreshLessons();
  return true;
}
export async function unteach(id: string): Promise<void> { await duvidasRepo().dropLicao(id); await refreshLessons(); }
