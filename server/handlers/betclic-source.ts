import { requireSession } from "../auth.ts";
import { applySecurityHeaders, sendMethodNotAllowed, type ApiRequest, type ApiResponse } from "../http-utils.ts";

type Bookmaker = { name: string; slug: string; cloneOf: string | null };

const CACHE_MS = 24 * 60 * 60 * 1000;
let cache: { at: number; found: Bookmaker[]; total: number } | null = null;

export function resetBetclicSourceCacheForTests(): void {
  cache = null;
}

/** Diz se a OddsPapi (plano gratuito: 250 pedidos por mês) tem a Betclic e com que identificador. */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");
  if (!requireSession(req, res)) return;

  const key = process.env.ODDSPAPI_KEY?.trim();
  if (!key) return res.status(503).json({ error: "missing_free_key", provider: "OddsPapi" });

  try {
    if (!cache || Date.now() - cache.at >= CACHE_MS) {
      const upstream = await fetch(`https://api.oddspapi.io/v4/bookmakers?apiKey=${encodeURIComponent(key)}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!upstream.ok) {
        return res.status(upstream.status === 429 ? 429 : 502).json({
          error: upstream.status === 401 || upstream.status === 403 ? "invalid_key" : "oddspapi_upstream_error",
          provider: "OddsPapi",
          status: upstream.status,
        });
      }
      const payload: unknown = await upstream.json();
      const list = Array.isArray(payload) ? (payload as Array<Record<string, unknown> | null>) : [];
      const books = list.map((item) => ({
        name: String(item?.bookmakerName ?? ""),
        slug: String(item?.slug ?? ""),
        cloneOf: typeof item?.cloneOf === "string" ? item.cloneOf : null,
      }));
      cache = {
        at: Date.now(),
        total: books.length,
        found: books.filter((book) => /betclic/i.test(`${book.name} ${book.slug}`)),
      };
    }
    return res.status(200).json({ provider: "OddsPapi", totalBookmakers: cache.total, betclic: cache.found });
  } catch {
    // A mensagem original pode conter o endereço com a chave, por isso não é devolvida nem registada.
    return res.status(502).json({ error: "oddspapi_unavailable", provider: "OddsPapi" });
  }
}
