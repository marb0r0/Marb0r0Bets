/** Cópia dos dados desta pessoa, cifrada neste aparelho com um código que só ela tem. */
import { timeoutSignal } from "./timeout-signal.ts";

/** O código também começa pelo prefixo: cada acesso (utilizador ou admin) tem a sua cópia. */
const PREFIX = "marb0ro-bets:", STATE_KEY = `${PREFIX}copia:v1`;
/** Listas em que cada linha tem um `id`: juntam-se em vez de se trocarem. */
const LISTS = new Set(["bet-ledger:v1", "tip-journal:v1", "bankroll-bets:v1", "challenge-1m-history:v1"]);
const SINGLE = ["slip:v1", "slip-updated-at:v1", "stake:v1", "stake-updated-at:v1", "bankroll:v1", "challenge-1m:v1", "tipster-discipline:v1", "limites:v1", "favoritos:v1", "preferencias:v1", "avisos:v1", "betclic-odds:v1"];
export const COPY_KEYS: readonly string[] = [...LISTS, ...SINGLE];
type Values = Record<string, string>;
type Settings = { codigo: string; em: number; /** O que ficou igual nos dois lados da última vez. */ base: Values };
type Keep = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** 20 letras e números sem os que se confundem: não se adivinha. */
export function newCode(): string {
  const raw = crypto.getRandomValues(new Uint8Array(20));
  return Array.from(raw, (b) => ALPHABET[b % 32]).join("").replace(/(.{4})(?=.)/g, "$1-");
}
export const cleanCode = (text: string): string | null => {
  const code = text.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return code.length === 20 && [...code].every((c) => ALPHABET.includes(c)) ? code.replace(/(.{4})(?=.)/g, "$1-") : null;
};

const bytes = (text: string) => new TextEncoder().encode(text);
const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
/** O nome da cópia e a chave saem do mesmo código por caminhos diferentes: quem tem o nome não chega à chave. */
async function derive(code: string): Promise<{ id: string; key: CryptoKey }> {
  const base = await crypto.subtle.importKey("raw", bytes(code), "HKDF", false, ["deriveBits", "deriveKey"]), of = (info: string) => ({ name: "HKDF", hash: "SHA-256", salt: bytes("marb0r0bets-copia-v1"), info: bytes(info) });
  const [id, key] = await Promise.all([crypto.subtle.deriveBits(of("nome"), base, 256), crypto.subtle.deriveKey(of("chave"), base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])]);
  return { id: hex(id), key };
}
const pump = async (data: Uint8Array<ArrayBuffer>, through: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(through)).arrayBuffer());
export async function seal(values: Values, code: string): Promise<{ id: string; dados: string }> {
  const { id, key } = await derive(code), iv = crypto.getRandomValues(new Uint8Array(12)), body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, await pump(bytes(JSON.stringify(values)), new CompressionStream("gzip"))));
  let text = "";
  for (const part of [iv, body]) for (let i = 0; i < part.length; i += 8192) text += String.fromCharCode(...part.subarray(i, i + 8192));
  return { id, dados: btoa(text) };
}
export async function open(dados: string, code: string): Promise<Values | null> {
  try {
    const raw = Uint8Array.from(atob(dados), (c) => c.charCodeAt(0)), { key } = await derive(code);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.subarray(0, 12) }, key, raw.subarray(12)));
    const values = JSON.parse(new TextDecoder().decode(await pump(plain, new DecompressionStream("gzip")))) as Values;
    return Object.fromEntries(Object.entries(values).filter(([k, v]) => COPY_KEYS.includes(k) && typeof v === "string"));
  } catch { return null; }
}

type Row = { id?: string; status?: string; outcome?: string };
const rows = (raw: string | undefined): Row[] => { try { const list = JSON.parse(raw ?? "[]"); return Array.isArray(list) ? list : []; } catch { return []; } };
const decided = (row: Row) => Boolean((row.status && row.status !== "pending") || (row.outcome && row.outcome !== "pending"));
/** Junta os dois lados. Nas listas ficam todas as linhas, com a versão já decidida à frente; no resto ganha quem mudou desde a última cópia. */
export function mergeValues(local: Values, remote: Values, base: Values): Values {
  const out: Values = {};
  for (const key of COPY_KEYS) {
    const mine = local[key], theirs = remote[key];
    if (mine === undefined || theirs === undefined || mine === theirs) { const value = mine ?? theirs; if (value !== undefined) out[key] = value; continue; }
    if (LISTS.has(key)) {
      const all = new Map<string, Row>();
      for (const row of [...rows(theirs), ...rows(mine)]) { const old = row.id ? all.get(row.id) : undefined; if (row.id && (!old || !decided(old) || decided(row))) all.set(row.id, row); }
      out[key] = JSON.stringify([...all.values()]);
    } else out[key] = mine === base[key] || base[key] === undefined && key === "favoritos:v1" && mine === "[]" ? theirs : mine;
  }
  return out;
}

export function copySettings(storage: Keep): Settings | null {
  try { const own = JSON.parse(storage.getItem(STATE_KEY) ?? "null") as Settings | null; return own && cleanCode(own.codigo) ? own : null; } catch { return null; }
}
const readLocal = (storage: Keep): Values => Object.fromEntries(COPY_KEYS.flatMap((k) => { const v = storage.getItem(PREFIX + k); return v === null ? [] : [[k, v]]; }));
export type CopyResult = { estado: "guardada" | "igual" | "sem-copia" | "codigo-errado" | "falhou"; mudou: boolean };
let running: Promise<CopyResult> | null = null;
/** Vai buscar o que há, junta e guarda. `ligar` diz que o código veio de outro aparelho: aí tem de haver já uma cópia. */
export function syncCopy(storage: Keep, code: string, ligar = false): Promise<CopyResult> {
  running ??= run(storage, code, ligar).catch((): CopyResult => ({ estado: "falhou", mudou: false })).finally(() => { running = null; });
  return running;
}
async function run(storage: Keep, code: string, ligar: boolean): Promise<CopyResult> {
  const before = copySettings(storage), base = before?.codigo === code ? before.base : {}, local = readLocal(storage), { id } = await seal({}, code);
  const reply = await fetch(`/api/copia?id=${id}`, { cache: "no-store", signal: timeoutSignal(12_000) });
  if (!reply.ok) return { estado: "falhou", mudou: false };
  const { copia } = (await reply.json()) as { copia: { em: number; dados: string } | null }, remote = copia ? await open(copia.dados, code) : null;
  if (copia && !remote) return { estado: "codigo-errado", mudou: false };
  if (ligar && !remote) return { estado: "sem-copia", mudou: false };
  const next = mergeValues(local, remote ?? {}, base), same = (a: Values, b: Values) => COPY_KEYS.every((k) => a[k] === b[k]);
  const mudou = !same(next, local);
  // Alguém pode ter mexido entretanto: só se troca o que continua como foi lido.
  if (mudou) for (const [k, v] of Object.entries(next)) if (v !== local[k] && (storage.getItem(PREFIX + k) ?? undefined) === local[k]) storage.setItem(PREFIX + k, v);
  let em = copia?.em ?? 0;
  // De vez em quando volta a enviar mesmo sem novidades, porque uma das duas cópias pode ter-se perdido.
  if (!remote || !same(next, remote) || Date.now() - em > 7 * 86_400_000) {
    em = Date.now();
    const sealed = await seal(next, code), saved = await fetch("/api/copia", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...sealed, em }), signal: timeoutSignal(15_000) });
    if (!saved.ok) return { estado: "falhou", mudou };
    storage.setItem(STATE_KEY, JSON.stringify({ codigo: code, em, base: next } satisfies Settings));
    return { estado: "guardada", mudou };
  }
  storage.setItem(STATE_KEY, JSON.stringify({ codigo: code, em, base: next } satisfies Settings));
  return { estado: "igual", mudou };
}
export const stopCopy = (storage: Keep): void => storage.removeItem(STATE_KEY);
