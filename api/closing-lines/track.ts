// @ts-nocheck
import { requireSession, requireSameOrigin } from "../_lib/auth.ts";
import { ensureClosingLinesTable, getSql } from "../_lib/db.ts";

const validOdds = (odds) => odds && ["home", "draw", "away"].every((key) => Number.isFinite(odds[key]) && odds[key] > 1 && odds[key] <= 1000);

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "method_not_allowed" }); }
  if (!requireSameOrigin(req, res) || !requireSession(req, res)) return;
  const rows = Array.isArray(req.body?.matches) ? req.body.matches.slice(0, 60) : [];
  const now = Date.now();
  const candidates = rows.filter((row) => row && typeof row.matchId === "string" && row.matchId.length <= 160
    && typeof row.leagueId === "string" && row.leagueId.length <= 160
    && typeof row.match === "string" && row.match.length <= 320
    && typeof row.kickoff === "string" && Number.isFinite(Date.parse(row.kickoff))
    && Date.parse(row.kickoff) > now && Date.parse(row.kickoff) - now <= 24 * 60 * 60 * 1000
    && validOdds(row.odds));
  try {
    const sql = getSql();
    await ensureClosingLinesTable(sql);
    let updated = 0;
    for (const row of candidates) {
      const payload = {
        matchId: row.matchId, leagueId: row.leagueId, match: row.match, kickoff: row.kickoff,
        openOdds: row.odds, latestOdds: row.odds, closingOdds: null, lockedAt: null, updatedAt: new Date().toISOString()
      };
      const result = await sql`INSERT INTO marborobets_closing_lines (match_id, payload, updated_at)
        VALUES (${row.matchId}, ${JSON.stringify(payload)}::jsonb, NOW())
        ON CONFLICT (match_id) DO UPDATE SET
          payload = CASE WHEN marborobets_closing_lines.payload->>'lockedAt' IS NULL
            THEN EXCLUDED.payload ELSE marborobets_closing_lines.payload END,
          updated_at = NOW()`;
      updated++;
    }
    return res.status(200).json({ updated });
  } catch (error) {
    console.error("closing line write error", error);
    return res.status(503).json({ error: "closing_lines_storage_unavailable" });
  }
}
