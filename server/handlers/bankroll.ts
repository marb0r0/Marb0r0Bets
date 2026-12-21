import { requireSameOrigin, requireSession } from "../auth.ts";
import { classifyDbError, ensureWorkspaceTable, getSql, runWithSchemaEnsure } from "../db.ts";
import { persistWorkspace } from "../workspace-persistence.ts";
import { applyBankrollPlacement, BankrollPlacementError } from "../bankroll-placement.ts";
import { applyBankrollSettlement, BankrollSettlementError } from "../bankroll-settlement.ts";
import { createWorkspaceRepository } from "../workspace-repository.ts";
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

const BANKROLL_RATE_LIMIT_MAX = 30;
const BANKROLL_RATE_LIMIT_WINDOW_MS = 60_000;

function resolveAction(req: ApiRequest): string {
  const qAction = readQueryString(req, "action");
  if (qAction) return qAction;
  try {
    const pathname = new URL(req.url || "/", "https://marb0ro-bets.vercel.app").pathname;
    return pathname.replace(/^\/api\/bankroll\/?/, "").split("/")[0] || "";
  } catch {
    return "";
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  res.setHeader("Cache-Control", "no-store");
  const action = resolveAction(req);
  if (action !== "place" && action !== "settle") {
    return res.status(404).json({ error: "not_found" });
  }
  if (req.method !== "POST") return sendMethodNotAllowed(res, "POST");
  if (!requireSameOrigin(req, res)) return;
  if (!requireSession(req, res)) return;

  const rate = checkRateLimit(
    `bankroll:${getClientAddress(req)}`,
    BANKROLL_RATE_LIMIT_MAX,
    BANKROLL_RATE_LIMIT_WINDOW_MS
  );
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfter));
    return res.status(429).json({ error: "rate_limited", retryAfter: rate.retryAfter });
  }

  const body = parseJsonBody(req);
  if (!body) return res.status(400).json({ error: "invalid_payload" });

  try {
    const sql = getSql();
    const repository = createWorkspaceRepository(sql);

    let committed:
      | ReturnType<typeof applyBankrollPlacement>
      | ReturnType<typeof applyBankrollSettlement>
      | undefined;
    const result = await runWithSchemaEnsure(
      () => ensureWorkspaceTable(sql),
      () =>
        persistWorkspace(repository, body, (current: Record<string, unknown>) => {
          const nextCommitted =
            action === "place"
              ? applyBankrollPlacement(current, body)
              : applyBankrollSettlement(current, body);
          committed = nextCommitted;
          return nextCommitted.payload;
        })
    );
    if (!result.ok || !committed) {
      res.setHeader("Retry-After", "1");
      return res.status(409).json({
        error: "workspace_write_conflict",
        message: "Banca alterada em simultâneo. Tenta novamente.",
      });
    }
    if (action === "place") {
      const placed = committed as ReturnType<typeof applyBankrollPlacement>;
      return res.status(200).json({
        ok: true,
        bet: placed.bet,
        snap: placed.snap,
        stake: placed.stake,
      });
    }
    const settled = committed as ReturnType<typeof applyBankrollSettlement>;
    return res.status(200).json({
      ok: true,
      bet: settled.bet,
      snap: settled.snap,
      pnl: settled.pnl,
      alreadySettled: settled.alreadySettled,
    });
  } catch (error) {
    if (error instanceof BankrollPlacementError || error instanceof BankrollSettlementError) {
      return res.status(error.status).json({ error: error.code, message: error.message });
    }
    const diag = classifyDbError(error);
    console.error(
      JSON.stringify({
        event: "bankroll_storage_error",
        action,
        reason: diag.reason,
        code: diag.code,
      })
    );
    return res.status(503).json({
      error: "bankroll_storage_unavailable",
      reason: diag.reason,
      ...(diag.code ? { code: diag.code } : {}),
      message:
        action === "place"
          ? "Não foi possível confirmar a stake no servidor."
          : "Não foi possível confirmar a liquidação no servidor.",
    });
  }
}
