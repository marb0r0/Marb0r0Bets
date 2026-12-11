// @ts-nocheck
import { requireSession, requireSameOrigin } from "../server/auth.ts";
import { ensureWorkspaceTable, getSql, mergeById } from "../server/db.ts";
import { persistWorkspace } from "../server/workspace-persistence.ts";
import { preserveCommittedBankroll } from "../server/bankroll-placement.ts";

const limits = {
  betLedger: 20000, tipJournal: 5000, forecastRecords: 2000,
  liveForecastRecords: 3000, multiSportForecastRecords: 10000,
  agentAuditRecords: 4000, oddsSnapshots: 2000, bankrollBets: 5000,
};


function mergeWorkspace(current, body) {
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
  if (body.slotSessions && typeof body.slotSessions === "object" && !Array.isArray(body.slotSessions)) {
    const mergedSlots = { ...(current.slotSessions && typeof current.slotSessions === "object" ? current.slotSessions : {}) };
    for (const [slotId, val] of Object.entries(body.slotSessions)) {
      if (!val || typeof val !== "object") continue;
      const prev = mergedSlots[slotId];
      const inTime = Date.parse(String(val.lastUpdatedAt || ""));
      const prevTime = Date.parse(String(prev?.lastUpdatedAt || ""));
      if (!prev || (!Number.isFinite(prevTime) && Number.isFinite(inTime)) || (Number.isFinite(inTime) && inTime >= prevTime)) {
        mergedSlots[slotId] = val;
      }
    }
    next.slotSessions = mergedSlots;
  } else {
    next.slotSessions = current.slotSessions ?? {};
  }
  preserveCommittedBankroll(current, next);
  next.updatedAt = new Date().toISOString();
  return next;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!["GET", "POST"].includes(req.method)) { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ error: "method_not_allowed" }); }
  if (req.method === "POST" && !requireSameOrigin(req, res)) return;
  if (!requireSession(req, res)) return;

  try {
    const sql = getSql();
    await ensureWorkspaceTable(sql);

    if (req.method === "GET") {
      const rows = await sql`SELECT payload FROM marborobets_workspace WHERE workspace_key = 'primary' LIMIT 1`;
      const current = rows[0]?.payload && typeof rows[0].payload === "object" ? rows[0].payload : {};
      return res.status(200).json(current);
    }

    const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : null;
    if (!body) return res.status(400).json({ error: "invalid_payload" });

    // Existing installations are upgraded in place; revision 0 is the legacy version.
    const repository = {
      async read() {
        const rows = await sql`SELECT payload, revision FROM marborobets_workspace WHERE workspace_key = 'primary' LIMIT 1`;
        return rows[0] || null;
      },
      async insertIfAbsent(payload) {
        const inserted = await sql`INSERT INTO marborobets_workspace (workspace_key, payload, updated_at, revision)
          VALUES ('primary', ${JSON.stringify(payload)}::jsonb, NOW(), 1)
          ON CONFLICT (workspace_key) DO NOTHING
          RETURNING revision`;
        return inserted.length > 0;
      },
      async compareAndSwap(revision, payload) {
        const updated = await sql`UPDATE marborobets_workspace
          SET payload = ${JSON.stringify(payload)}::jsonb, updated_at = NOW(), revision = revision + 1
          WHERE workspace_key = 'primary' AND revision = ${Number(revision ?? 0)}
          RETURNING revision`;
        return updated.length > 0;
      },
    };
    const result = await persistWorkspace(repository, body, mergeWorkspace);
    if (result.ok) return res.status(200).json(result.payload);

    res.setHeader("Retry-After", "1");
    return res.status(409).json({ error: "workspace_write_conflict", message: "O estado foi alterado em simultâneo. Volta a tentar." });
  } catch (error) {
    console.error("workspace persistence error", error);
    return res.status(503).json({ error: "workspace_storage_unavailable" });
  }
}
