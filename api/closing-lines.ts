// @ts-nocheck
import { requireSession } from "../server/auth.ts";
import { ensureClosingLinesTable, getSql } from "../server/db.ts";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ error: "method_not_allowed" }); }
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
