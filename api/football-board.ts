// @ts-nocheck
import { isValidDateYyyymmdd } from "../server/espn-proxy.ts";
import { fetchFootballBoardByDateDirect, mergeBoardWithFallback, type Board } from "../src/lib/football.ts";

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

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.setHeader("Cache-Control", "no-store");
    return res.status(405).json({ error: "method_not_allowed" });
  }

  const params = new URL(req.url || "/", "https://marb0ro-bets.vercel.app").searchParams;
  const rawDate = String(req.query?.date ?? params.get("date") ?? "").trim();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate.replace(/-/g, "") : rawDate;
  const forceParam = req.query?.force ?? params.get("force");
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
  if (existing && ((!force && existing.expiresAt > now) || (force && now - existing.fetchedAt < minForceGap))) {
    res.setHeader(
      "Cache-Control",
      force || existingIsPartial ? "no-store" : "public, s-maxage=45, stale-while-revalidate=120"
    );
    res.setHeader("X-Cache", "HIT");
    return res.status(200).json({ ...existing.board, fromCache: true, stale: false });
  }

  let pending = footballBoardInflight.get(date);
  if (!pending) {
    pending = (async () => {
      const fresh = await fetchFootballBoardByDateDirect(date, []);
      const ts = Date.now();
      const prior = footballBoardCache.get(date);
      const merged = mergeBoardWithFallback(fresh, prior?.board ?? null);
      if (merged.matches.length > 0 || merged.feedStatus === "empty") {
        const isPartial = merged.feedStatus === "partial" || merged.failedLeagues.length > 0;
        const ttl = isPartial
          ? 25_000
          : merged.matches.some((m) => m.phase === "in")
            ? 60_000
            : 180_000;
        const keepsCoverage =
          !prior ||
          !isPartial ||
          merged.matches.length >= prior.board.matches.length ||
          ts - prior.fetchedAt > 12 * 60 * 60_000;
        if ((merged.matches.length > 0 && keepsCoverage) || (merged.feedStatus === "empty" && (!prior || ts - prior.fetchedAt > 12 * 60 * 60_000))) {
          footballBoardCache.set(date, { board: merged, fetchedAt: ts, expiresAt: ts + ttl });
        }
        return {
          status: 200,
          payload: {
            ...merged,
            fromCache: fresh.matches.length === 0 && merged.matches.length > 0 ? true : merged.fromCache,
            stale: false,
          },
        };
      }
      const staleHit = footballBoardCache.get(date);
      if (staleHit && staleHit.board.matches.length > 0 && ts - staleHit.fetchedAt <= 12 * 60 * 60_000) {
        return {
          status: 200,
          payload: {
            ...staleHit.board,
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

  const result = await pending;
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
