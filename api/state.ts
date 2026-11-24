// @ts-nocheck
import { requireSession, requireSameOrigin } from "../server/auth.ts";
import { ensureWorkspaceTable, getSql, mergeById } from "../server/db.ts";

const limits = {
  betLedger: 20000, tipJournal: 5000, forecastRecords: 2000,
  liveForecastRecords: 3000, multiSportForecastRecords: 10000,
  agentAuditRecords: 4000, oddsSnapshots: 2000, bankrollBets: 5000,
};

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!["GET", "POST"].includes(req.method)) { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ error: "method_not_allowed" }); }
  if (req.method === "POST" && !requireSameOrigin(req, res)) return;
  if (!requireSession(req, res)) return;
  try {
    const sql = getSql();
    await ensureWorkspaceTable(sql);
    const rows = await sql`SELECT payload FROM marborobets_workspace WHERE workspace_key = 'primary' LIMIT 1`;
    const current = rows[0]?.payload && typeof rows[0].payload === "object" ? rows[0].payload : {};
    if (req.method === "GET") return res.status(200).json(current);
    const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : null;
    if (!body) return res.status(400).json({ error: "invalid_payload" });
    const next = {};
    for (const [key, limit] of Object.entries(limits)) {
      next[key] = mergeById(current[key], body[key], key === "oddsSnapshots" ? "matchId" : "id", limit);
    }
    for (const key of ["agentLearningState", "bankroll"]) {
      const incoming = body[key];
      const previous = current[key];
      if (incoming && typeof incoming === "object" && !Array.isArray(incoming)) {
        const incomingTime = Date.parse(String(incoming.updatedAt || ""));
        const previousTime = Date.parse(String(previous?.updatedAt || ""));
        next[key] = !previous || !Number.isFinite(previousTime) || (Number.isFinite(incomingTime) && incomingTime >= previousTime) ? incoming : previous;
      } else next[key] = previous ?? null;
    }
    next.updatedAt = new Date().toISOString();
    await sql`INSERT INTO marborobets_workspace (workspace_key, payload, updated_at)
      VALUES ('primary', ${JSON.stringify(next)}::jsonb, NOW())
      ON CONFLICT (workspace_key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`;
    return res.status(200).json(next);
  } catch (error) {
    console.error("workspace persistence error", error);
    return res.status(503).json({ error: "workspace_storage_unavailable" });
  }
}
