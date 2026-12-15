// @ts-nocheck
import { requireSameOrigin, requireSession } from "../server/auth.ts";
import { ensureClosingLinesTable, getSql } from "../server/db.ts";

const validOdds = (odds) =>
  odds &&
  ["home", "draw", "away"].every(
    (key) => Number.isFinite(odds[key]) && odds[key] > 1 && odds[key] <= 1000
  );

function isTrackRoute(req) {
  const action = req.query?.action;
  if (action === "track") return true;
  const pathname = new URL(req.url || "/", "https://marb0ro-bets.vercel.app").pathname;
  return pathname.endsWith("/track");
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const trackMode = isTrackRoute(req);

  if (trackMode) {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ error: "method_not_allowed" });
    }
    if (!requireSameOrigin(req, res) || !requireSession(req, res)) return;
    const rows = Array.isArray(req.body?.matches) ? req.body.matches.slice(0, 60) : [];
    const now = Date.now();
    try {
      const sql = getSql();
      await ensureClosingLinesTable(sql);
      let updated = 0;
      for (const row of rows) {
        if (
          !row ||
          typeof row.matchId !== "string" ||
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
          const payload = {
            matchId: row.matchId,
            leagueId: String(row.leagueId || "").slice(0, 160),
            match: String(row.match || "").slice(0, 320),
            kickoff: row.kickoff,
            openOdds: row.odds,
            latestOdds: row.odds,
            closingOdds: null,
            lockedAt: null,
            updatedAt: new Date().toISOString(),
          };
          await sql`INSERT INTO marborobets_closing_lines (match_id, payload, updated_at)
            VALUES (${row.matchId}, ${JSON.stringify(payload)}::jsonb, NOW())
            ON CONFLICT (match_id) DO UPDATE SET
              payload = CASE WHEN marborobets_closing_lines.payload->>'lockedAt' IS NULL
                THEN jsonb_set(
                  jsonb_set(marborobets_closing_lines.payload, '{latestOdds}', EXCLUDED.payload->'latestOdds'),
                  '{updatedAt}', to_jsonb(${payload.updatedAt}::text)
                )
                ELSE marborobets_closing_lines.payload END,
              updated_at = NOW()`;
          updated++;
          continue;
        }
        if ((row.phase === "in" || row.phase === "post") && kickoff <= now) {
          const existing = await sql`SELECT payload FROM marborobets_closing_lines WHERE match_id = ${row.matchId} LIMIT 1`;
          const item = existing[0]?.payload;
          if (!item || item.closingOdds || !validOdds(item.latestOdds)) continue;
          const lockedAt = new Date().toISOString();
          const closing = { ...item, closingOdds: item.latestOdds, lockedAt, updatedAt: lockedAt };
          await sql`UPDATE marborobets_closing_lines SET payload = ${JSON.stringify(closing)}::jsonb, updated_at = NOW()
            WHERE match_id = ${row.matchId} AND payload->>'lockedAt' IS NULL`;
          updated++;
        }
      }
      return res.status(200).json({ updated });
    } catch (error) {
      console.error("closing line write error", error);
      return res.status(503).json({ error: "closing_lines_storage_unavailable" });
    }
  }

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "method_not_allowed" });
  }
  if (!requireSession(req, res)) return;
  try {
    const sql = getSql();
    await ensureClosingLinesTable(sql);
    const rows = await sql`SELECT payload FROM marborobets_closing_lines ORDER BY updated_at DESC LIMIT 5000`;
    return res.status(200).json({ items: rows.map((row) => row.payload), updatedAt: new Date().toISOString() });
  } catch (error) {
    console.error("closing line read error", error);
    return res.status(503).json({ error: "closing_lines_storage_unavailable" });
  }
}
