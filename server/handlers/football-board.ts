import { isValidDateYyyymmdd } from "../espn-proxy.ts";
import { loadBackupBoard } from "../football-data-org.ts";
import { coverGaps, loadServerBoard } from "../open-games.ts";
import { footballDateKey, mergeBoardWithFallback, type Board } from "../../src/lib/football.ts";
import { needsLive } from "../../src/lib/ao-vivo.ts";
import {
  applySecurityHeaders,
  readQueryString,
  sendMethodNotAllowed,
  type ApiRequest,
  type ApiResponse,
} from "../http-utils.ts";

type CachedFootballBoardEntry = {
  board: Board;
  fetchedAt: number;
  expiresAt: number;
};

const footballBoardCache = new Map<string, CachedFootballBoardEntry>();
const footballBoardInflight = new Map<
  string,
  Promise<{ status: number; payload: Board & { stale?: boolean } }>
>();

/** Quatro casas chegam ao ecrã e às contas, e o quadro pesa metade no telemóvel. */
export const slimBoard = <T extends Board>(board: T): T => slim(board) as T;
/** O mesmo que passar por JSON, sem escrever e voltar a ler o texto todo: corre a cada minuto. */
function slim(value: unknown): unknown {
  if (typeof value === "number") return Number.isInteger(value) ? value : Number.isFinite(value) ? Math.round(value * 1e4) / 1e4 : null;
  if (Array.isArray(value)) return value.map((v) => (v === undefined ? null : slim(v)));
  if (value === null || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) if (v !== undefined) out[key] = slim(v);
  return out;
}

/** Lê o quadro do dia; dois pedidos ao mesmo tempo partilham a mesma leitura. */
async function freshBoard(date: string): Promise<{ status: number; payload: Board & { stale?: boolean } }> {
  let pending = footballBoardInflight.get(date);
  if (!pending) {
    pending = (async () => {
      const fresh = await loadServerBoard(date);
      const ts = Date.now();
      const prior = footballBoardCache.get(date);
      const merged = await coverGaps(mergeBoardWithFallback(fresh, prior?.board ?? null));
      if (merged.matches.length > 0 || merged.feedStatus === "empty") {
        const slimmed = slimBoard(merged), over = date < footballDateKey(0) && !merged.matches.some((m) => needsLive(m, ts));
        const isPartial = merged.feedStatus === "partial" || merged.failedLeagues.length > 0;
        const ttl = isPartial
          ? 25_000
          : merged.matches.some((m) => needsLive(m, ts))
            ? 45_000
            // Um dia que já passou e está fechado não muda.
            : over ? 900_000 : 180_000;
        const keepsCoverage =
          !prior ||
          !isPartial ||
          merged.matches.length >= prior.board.matches.length ||
          ts - prior.fetchedAt > 12 * 60 * 60_000;
        if (
          (merged.matches.length > 0 && keepsCoverage) ||
          (merged.feedStatus === "empty" && (!prior || ts - prior.fetchedAt > 12 * 60 * 60_000))
        ) {
          footballBoardCache.set(date, { board: slimmed, fetchedAt: ts, expiresAt: ts + ttl });
        }
        return {
          status: 200,
          payload: {
            ...slimmed,
            fromCache: fresh.matches.length === 0 && merged.matches.length > 0 ? true : merged.fromCache,
            stale: false,
          },
        };
      }
      // Sem ESPN, um resultado com pouco atraso vale mais do que uma cópia parada.
      const backup = await loadBackupBoard(date);
      if (backup) return { status: 200, payload: { ...backup, stale: false } };
      const staleHit = footballBoardCache.get(date);
      if (staleHit && staleHit.board.matches.length > 0 && ts - staleHit.fetchedAt <= 12 * 60 * 60_000) {
        return {
          status: 200,
          payload: {
            ...(await coverGaps({ ...staleHit.board, fromCache: true })),
            fromCache: true,
            stale: true,
            feedStatus: "partial" as const,
          },
        };
      }
      return { status: 503, payload: { ...fresh, stale: false } };
    })().finally(() => {
      footballBoardInflight.delete(date);
    });
    footballBoardInflight.set(date, pending);
  }
  return pending;
}
/** O quadro que a app mostra agora, para o servidor trabalhar com os mesmos números. */
export async function currentBoard(date: string): Promise<Board | null> {
  const kept = footballBoardCache.get(date);
  if (kept && kept.expiresAt > Date.now()) return kept.board;
  const { status, payload } = await freshBoard(date);
  return status === 200 ? payload : null;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");

  const rawDate = readQueryString(req, "date");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate.replace(/-/g, "") : rawDate;
  const forceParam = readQueryString(req, "force");
  const force = forceParam === "1" || forceParam === "true";

  if (!isValidDateYyyymmdd(date)) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(400).json({ error: "invalid_date" });
  }

  const now = Date.now();
  const existing = footballBoardCache.get(date);
  const existingIsPartial = Boolean(
    existing && (existing.board.feedStatus === "partial" || existing.board.failedLeagues.length > 0)
  );
  const minForceGap = existingIsPartial ? 5_000 : 20_000;
  if (
    existing &&
    ((!force && existing.expiresAt > now) || (force && now - existing.fetchedAt < minForceGap))
  ) {
    res.setHeader(
      "Cache-Control",
      force || existingIsPartial ? "no-store" : "public, s-maxage=45, stale-while-revalidate=120"
    );
    res.setHeader("X-Cache", "HIT");
    return res.status(200).json({ ...existing.board, fromCache: true, stale: false });
  }

  const result = await freshBoard(date);
  const isClean200 =
    result.status === 200 &&
    !result.payload.stale &&
    result.payload.feedStatus !== "partial" &&
    !force;
  res.setHeader(
    "Cache-Control",
    isClean200 ? "public, s-maxage=45, stale-while-revalidate=120" : "no-store"
  );
  res.setHeader("X-Cache", result.payload.stale ? "STALE" : "MISS");
  return res.status(result.status).json(result.payload);
}
