import { requireSameOrigin, requireSession } from "../auth.ts";
import { classifyDbError, ensureClosingLinesTable, getSql, runWithSchemaEnsure } from "../db.ts";
import {
  applySecurityHeaders,
  checkRateLimit,
  getClientAddress,
  parseJsonBody,
  readQueryString,
  sendMethodNotAllowed,
  type ApiRequest,
  type ApiResponse,
} from "../http-utils.ts";

type OddsTriplet = { home: number; draw: number; away: number };

const validOdds = (odds: unknown): odds is OddsTriplet => {
  if (!odds || typeof odds !== "object") return false;
  const o = odds as Record<string, unknown>;
  return ["home", "draw", "away"].every((key) => {
    const val = o[key];
    return typeof val === "number" && Number.isFinite(val) && val > 1 && val <= 1000;
  });
};

function isTrackRoute(req: ApiRequest): boolean {
  if (readQueryString(req, "action") === "track") return true;
  try {
    const pathname = new URL(req.url || "/", "https://marb0ro-bets.vercel.app").pathname;
    return pathname.endsWith("/track");
  } catch {
    return false;
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  res.setHeader("Cache-Control", "no-store");
  const trackMode = isTrackRoute(req);

  if (trackMode) {
    if (req.method !== "POST") return sendMethodNotAllowed(res, "POST");
    if (!requireSameOrigin(req, res) || !requireSession(req, res)) return;

    const rate = checkRateLimit(`closing-write:${getClientAddress(req)}`, 30, 60_000);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfter));
      return res.status(429).json({ error: "rate_limited", retryAfter: rate.retryAfter });
    }

    const body = parseJsonBody(req);
    const rows = Array.isArray(body?.matches) ? body.matches.slice(0, 60) : [];
    const now = Date.now();
    const updatedAtIso = new Date(now).toISOString();

    const preIds: string[] = [];
    const prePayloads: string[] = [];
    const lockIds: string[] = [];

    for (const rawRow of rows) {
      if (!rawRow || typeof rawRow !== "object") continue;
      const row = rawRow as Record<string, unknown>;
      if (
        typeof row.matchId !== "string" ||
        !row.matchId ||
        row.matchId.length > 160 ||
        typeof row.kickoff !== "string" ||
        !Number.isFinite(Date.parse(row.kickoff))
      ) {
        continue;
      }
      const kickoff = Date.parse(row.kickoff);
      if (row.phase === "pre") {
        if (kickoff <= now || kickoff - now > 24 * 60 * 60 * 1000 || !validOdds(row.odds)) {
          continue;
        }
        preIds.push(row.matchId);
        prePayloads.push(
          JSON.stringify({
            matchId: row.matchId,
            leagueId: String(row.leagueId || "").slice(0, 160),
            match: String(row.match || "").slice(0, 320),
            kickoff: row.kickoff,
            openOdds: row.odds,
            latestOdds: row.odds,
            closingOdds: null,
            lockedAt: null,
            updatedAt: updatedAtIso,
          })
        );
        continue;
      }
      if ((row.phase === "in" || row.phase === "post") && kickoff <= now) {
        lockIds.push(row.matchId);
      }
    }

    try {
      const sql = getSql();
      const updated = await runWithSchemaEnsure(
        () => ensureClosingLinesTable(sql),
        async () => {
          let count = 0;

          if (preIds.length > 0) {
            const upserted = (await sql`
              INSERT INTO marborobets_closing_lines (match_id, payload, updated_at)
              SELECT u.match_id, u.payload::jsonb, NOW()
              FROM UNNEST(${preIds}::text[], ${prePayloads}::text[]) AS u(match_id, payload)
              ON CONFLICT (match_id) DO UPDATE SET
                payload = CASE
                  WHEN marborobets_closing_lines.payload->>'lockedAt' IS NULL
                  THEN jsonb_set(
                    jsonb_set(marborobets_closing_lines.payload, '{latestOdds}', EXCLUDED.payload->'latestOdds'),
                    '{updatedAt}', to_jsonb(${updatedAtIso}::text)
                  )
                  ELSE marborobets_closing_lines.payload
                END,
                updated_at = NOW()
              RETURNING match_id
            `) as Array<{ match_id: string }>;
            count += upserted.length;
          }

          if (lockIds.length > 0) {
            const locked = (await sql`
              UPDATE marborobets_closing_lines
              SET
                payload = jsonb_set(
                  jsonb_set(
                    jsonb_set(payload, '{closingOdds}', payload->'latestOdds'),
                    '{lockedAt}', to_jsonb(${updatedAtIso}::text)
                  ),
                  '{updatedAt}', to_jsonb(${updatedAtIso}::text)
                ),
                updated_at = NOW()
              WHERE match_id = ANY(${lockIds}::text[])
                AND payload->>'lockedAt' IS NULL
                AND payload->'closingOdds' IS NOT DISTINCT FROM 'null'::jsonb
                AND jsonb_typeof(payload->'latestOdds') = 'object'
              RETURNING match_id
            `) as Array<{ match_id: string }>;
            count += locked.length;
          }

          return count;
        }
      );

      return res.status(200).json({ updated });
    } catch (error) {
      const diag = classifyDbError(error);
      console.error(
        JSON.stringify({
          event: "closing_lines_storage_error",
          method: req.method,
          reason: diag.reason,
          code: diag.code,
        })
      );
      return res.status(503).json({
        error: "closing_lines_storage_unavailable",
        reason: diag.reason,
        ...(diag.code ? { code: diag.code } : {}),
      });
    }
  }

  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");
  if (!requireSession(req, res)) return;

  const sinceRaw = readQueryString(req, "since");
  const sinceMs = sinceRaw ? Date.parse(sinceRaw) : NaN;
  const limitRaw = Number(readQueryString(req, "limit"));
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(5000, Math.floor(limitRaw)) : 5000;

  try {
    const sql = getSql();
    const rows = (await runWithSchemaEnsure(
      () => ensureClosingLinesTable(sql),
      () =>
        Number.isFinite(sinceMs)
          ? sql`SELECT payload FROM marborobets_closing_lines
              WHERE updated_at > ${new Date(sinceMs).toISOString()}::timestamptz
              ORDER BY updated_at DESC LIMIT ${limit}`
          : sql`SELECT payload FROM marborobets_closing_lines
              ORDER BY updated_at DESC LIMIT ${limit}`
    )) as Array<{ payload: Record<string, unknown> }>;
    return res.status(200).json({ items: rows.map((row) => row.payload), updatedAt: new Date().toISOString() });
  } catch (error) {
    const diag = classifyDbError(error);
    console.error(
      JSON.stringify({
        event: "closing_lines_storage_error",
        method: req.method,
        reason: diag.reason,
        code: diag.code,
      })
    );
    return res.status(503).json({
      error: "closing_lines_storage_unavailable",
      reason: diag.reason,
      ...(diag.code ? { code: diag.code } : {}),
    });
  }
}
