/** Memória partilhada e gratuita entre os servidores (Vercel Runtime Cache). Pode esquecer: nunca é o único sítio de nada insubstituível. */
import { gunzipSync, gzipSync } from "node:zlib";
import { getCache } from "@vercel/functions";

export type Store = { get<T>(key: string): Promise<T | null>; set(key: string, value: unknown, seconds: number): Promise<void> };
export const DAY = 86_400;
const memory = new Map<string, { value: string; until: number }>();
export function sharedStore(namespace: string): Store {
  if (process.env.VERCEL !== "1") return {
    async get<T>(key: string) { const hit = memory.get(`${namespace}|${key}`); return hit && hit.until > Date.now() ? (JSON.parse(hit.value) as T) : null; },
    async set(key, value, seconds) { memory.set(`${namespace}|${key}`, { value: JSON.stringify(value), until: Date.now() + seconds * 1000 }); },
  };
  const cache = getCache({ namespace });
  return { get: async <T>(key: string) => ((await cache.get(key)) as T | undefined) ?? null, set: async (key, value, seconds) => { await cache.set(key, value, { ttl: seconds }); } };
}
/** Diz se a memória partilhada responde; sem ela cada servidor só se lembra do que ele próprio viu. */
export function sharedMemory(): boolean {
  const context = (globalThis as Record<symbol, { get?: () => { cache?: unknown } | undefined } | undefined>)[Symbol.for("@vercel/request-context")];
  return Boolean(context?.get?.()?.cache) || Boolean(process.env.RUNTIME_CACHE_ENDPOINT && process.env.RUNTIME_CACHE_HEADERS);
}
export const pack = (value: unknown): string => gzipSync(JSON.stringify(value)).toString("base64");
export function unpack<T>(text: unknown): T | null {
  try { return typeof text === "string" ? (JSON.parse(gunzipSync(Buffer.from(text, "base64"), { maxOutputLength: 20_000_000 }).toString("utf8")) as T) : null; } catch { return null; }
}
