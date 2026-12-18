// @ts-nocheck
import { requireSameOrigin, requireSession } from "../../server/auth.ts";
import { ensureWorkspaceTable, getSql } from "../../server/db.ts";
import { persistWorkspace } from "../../server/workspace-persistence.ts";
import { applyBankrollPlacement, BankrollPlacementError } from "../../server/bankroll-placement.ts";
import { applyBankrollSettlement, BankrollSettlementError } from "../../server/bankroll-settlement.ts";

function resolveAction(req) {
  const qAction = req.query?.action;
  if (typeof qAction === "string" && qAction.trim()) return qAction.trim();
  const pathname = new URL(req.url || "/", "https://marb0ro-bets.vercel.app").pathname;
  return pathname.replace(/^\/api\/bankroll\/?/, "").split("/")[0] || "";
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const action = resolveAction(req);
  if (action !== "place" && action !== "settle") {
    return res.status(404).json({ error: "not_found" });
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "method_not_allowed" });
  }
  if (!requireSameOrigin(req, res)) return;
  if (!requireSession(req, res)) return;
  let rawBody = req.body;
  if (typeof rawBody === "string") {
    try { rawBody = JSON.parse(rawBody); } catch { rawBody = null; }
  }
  const body = rawBody && typeof rawBody === "object" && !Array.isArray(rawBody) ? rawBody : null;
  if (!body) return res.status(400).json({ error: "invalid_payload" });

  try {
    const sql = getSql();
    await ensureWorkspaceTable(sql);
    const repository = {
      async read() {
        const rows = await sql`SELECT payload, revision FROM marborobets_workspace WHERE workspace_key = 'primary' LIMIT 1`;
        return rows[0] || null;
      },
      async insertIfAbsent(payload) {
        const inserted = await sql`INSERT INTO marborobets_workspace (workspace_key, payload, updated_at, revision)
          VALUES ('primary', ${JSON.stringify(payload)}::jsonb, NOW(), 1)
          ON CONFLICT (workspace_key) DO NOTHING RETURNING revision`;
        return inserted.length > 0;
      },
      async compareAndSwap(revision, payload) {
        const updated = await sql`UPDATE marborobets_workspace
          SET payload = ${JSON.stringify(payload)}::jsonb, updated_at = NOW(), revision = COALESCE(revision, 0) + 1
          WHERE workspace_key = 'primary' AND COALESCE(revision, 0) = ${Number(revision ?? 0)}
          RETURNING revision`;
        return updated.length > 0;
      },
    };

    let committed;
    const result = await persistWorkspace(repository, body, (current) => {
      committed =
        action === "place"
          ? applyBankrollPlacement(current, body)
          : applyBankrollSettlement(current, body);
      return committed.payload;
    });
    if (!result.ok) {
      res.setHeader("Retry-After", "1");
      return res.status(409).json({
        error: "workspace_write_conflict",
        message: "Banca alterada em simultâneo. Tenta novamente.",
      });
    }
    if (action === "place") {
      return res.status(200).json({
        ok: true,
        bet: committed.bet,
        snap: committed.snap,
        stake: committed.stake,
      });
    }
    return res.status(200).json({
      ok: true,
      bet: committed.bet,
      snap: committed.snap,
      pnl: committed.pnl,
      alreadySettled: committed.alreadySettled,
    });
  } catch (error) {
    if (error instanceof BankrollPlacementError || error instanceof BankrollSettlementError) {
      return res.status(error.status).json({ error: error.code, message: error.message });
    }
    console.error(`bankroll ${action} error`, error);
    return res.status(503).json({
      error: "bankroll_storage_unavailable",
      message:
        action === "place"
          ? "Não foi possível confirmar a stake no servidor."
          : "Não foi possível confirmar a liquidação no servidor.",
    });
  }
}
