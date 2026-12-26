import { mergeBetclicOdds } from "../../src/lib/betclic-odds.ts";
import { requireSameOrigin, requireSession } from "../auth.ts";
import { classifyDbError, ensureWorkspaceTable, getSql, mergeById, runWithSchemaEnsure } from "../db.ts";
import { persistWorkspace, revisionEtag, sameWorkspace } from "../workspace-persistence.ts";
import { preserveCommittedBankroll } from "../bankroll-placement.ts";
import { createWorkspaceRepository } from "../workspace-repository.ts";
import {
  AGENT_AUDIT_LEDGER_MAX_RECORDS,
  mergeImmutableAgentSnapshots,
  type DailyAgentPredictionRecord,
} from "../../src/lib/agent-learning.ts";
import { sharedMemory } from "../memoria.ts";
import { clearReserve, readReserve, reserveEtag, writeReserve } from "../reserva.ts";
import {
  applySecurityHeaders,
  checkRateLimit,
  getClientAddress,
  matchesIfNoneMatch,
  parseJsonBody,
  sendMethodNotAllowed,
  type ApiRequest,
  type ApiResponse,
} from "../http-utils.ts";

const limits: Record<string, number> = {
  betLedger: 20000,
  tipJournal: 5000,
  forecastRecords: 2000,
  liveForecastRecords: 3000,
  multiSportForecastRecords: 10000,
  agentAuditRecords: AGENT_AUDIT_LEDGER_MAX_RECORDS,
  oddsSnapshots: 2000,
  closingOdds: 2000,
  historicalResults: 5000,
  bankrollBets: 5000,
  challengeHistory: 500,
};

type Dict = Record<string, unknown>;

function asDict(value: unknown): Dict {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Dict) : {};
}

function mergeTimestampedObject(current: Dict, body: Dict, key: string): unknown {
  const incoming = body[key];
  const previous = current[key];
  if (incoming && typeof incoming === "object" && !Array.isArray(incoming)) {
    const incomingTime = Date.parse(String((incoming as Dict).updatedAt || ""));
    const previousTime = Date.parse(String(asDict(previous).updatedAt || ""));
    return !previous ||
      !Number.isFinite(previousTime) ||
      (Number.isFinite(incomingTime) && incomingTime >= previousTime)
      ? incoming
      : previous;
  }
  return previous ?? null;
}

function mergeTimestampedField(
  current: Dict,
  body: Dict,
  valueKey: string,
  timeKey: string,
  isValid: (val: unknown) => boolean,
  sanitize: (val: unknown) => unknown
): Dict {
  if (!isValid(body[valueKey])) {
    return { [valueKey]: current[valueKey] ?? null, [timeKey]: current[timeKey] ?? null };
  }
  const incomingTime = Date.parse(String(body[timeKey] || ""));
  const currentTime = Date.parse(String(current[timeKey] || ""));
  if (
    !current[timeKey] ||
    !Number.isFinite(currentTime) ||
    (Number.isFinite(incomingTime) && incomingTime >= currentTime)
  ) {
    return {
      [valueKey]: sanitize(body[valueKey]),
      [timeKey]: typeof body[timeKey] === "string" ? body[timeKey] : new Date().toISOString(),
    };
  }
  return { [valueKey]: current[valueKey] ?? null, [timeKey]: current[timeKey] ?? null };
}

function mergeWorkspace(current: Dict, body: Dict): Dict {
  const next: Dict = {};
  for (const [key, limit] of Object.entries(limits)) {
    if (key === "agentAuditRecords") {
      next[key] = mergeImmutableAgentSnapshots(
        Array.isArray(current[key]) ? (current[key] as DailyAgentPredictionRecord[]) : [],
        Array.isArray(body[key]) ? (body[key] as DailyAgentPredictionRecord[]) : [],
        limit
      );
      continue;
    }
    next[key] = mergeById(
      current[key],
      body[key],
      key === "oddsSnapshots" || key === "closingOdds" ? "matchId" : "id",
      limit
    );
  }
  for (const key of ["agentLearningState", "bankroll", "challengeState", "tipsterDiscipline"]) {
    next[key] = mergeTimestampedObject(current, body, key);
  }

  next.betclicOdds = mergeBetclicOdds(current.betclicOdds, body.betclicOdds);

  const incomingFamilyStats = asDict(body.agentFamilyStats);
  if (body.agentFamilyStats && typeof body.agentFamilyStats === "object" && !Array.isArray(body.agentFamilyStats)) {
    const mergedFamilies: Dict = { ...asDict(current.agentFamilyStats) };
    for (const [rawKey, rawVal] of Object.entries(incomingFamilyStats)) {
      if (!rawVal || typeof rawVal !== "object" || Array.isArray(rawVal)) continue;
      const val = rawVal as Dict;
      const key = rawKey.toLowerCase();
      const prev = asDict(mergedFamilies[key]);
      const hasPrev = Boolean(mergedFamilies[key]);
      const inObs = Math.max(0, Number(val.observations) || 0);
      const prevObs = Math.max(0, Number(prev.observations) || 0);
      const inTime = Date.parse(String(val.updatedAt || ""));
      const prevTime = Date.parse(String(prev.updatedAt || ""));
      if (
        !hasPrev ||
        inObs > prevObs ||
        (inObs === prevObs && Number.isFinite(inTime) && (!Number.isFinite(prevTime) || inTime >= prevTime))
      ) {
        mergedFamilies[key] = {
          family: key,
          observations: inObs,
          hits: Math.max(0, Number(val.hits) || 0),
          brierSum: Math.max(0, Number(val.brierSum) || 0),
          updatedAt: typeof val.updatedAt === "string" ? val.updatedAt : new Date().toISOString(),
        };
      }
    }
    next.agentFamilyStats = mergedFamilies;
  } else {
    next.agentFamilyStats = current.agentFamilyStats ?? {};
  }

  if (
    body.leagueMarketCalibration &&
    typeof body.leagueMarketCalibration === "object" &&
    !Array.isArray(body.leagueMarketCalibration)
  ) {
    const mergedCal: Dict = { ...asDict(current.leagueMarketCalibration) };
    const totalN = (bins: unknown) =>
      Array.isArray(bins) ? bins.reduce((s: number, b) => s + (Number(asDict(b).n) || 0), 0) : -1;
    for (const [k, rawVal] of Object.entries(body.leagueMarketCalibration as Dict)) {
      const val = asDict(rawVal);
      if (!Array.isArray(val.bins) || val.bins.length !== 10) continue;
      const hasPrev = Boolean(mergedCal[k]);
      const prev = asDict(mergedCal[k]);
      const inN = totalN(val.bins);
      const prevN = hasPrev ? totalN(prev.bins) : -1;
      const inTime = Date.parse(String(val.updatedAt || ""));
      const prevTime = Date.parse(String(prev.updatedAt || ""));
      if (
        !hasPrev ||
        inN > prevN ||
        (inN === prevN && Number.isFinite(inTime) && (!Number.isFinite(prevTime) || inTime >= prevTime))
      ) {
        mergedCal[k] = val;
      }
    }
    next.leagueMarketCalibration = mergedCal;
  } else {
    next.leagueMarketCalibration = current.leagueMarketCalibration ?? {};
  }

  const incomingMeta = asDict(body.familyHoldoutMeta);
  if (typeof incomingMeta.cutoff === "string") {
    const inCut = Date.parse(incomingMeta.cutoff);
    const prevCut = Date.parse(String(asDict(current.familyHoldoutMeta).cutoff || ""));
    next.familyHoldoutMeta =
      !current.familyHoldoutMeta || (Number.isFinite(inCut) && (!Number.isFinite(prevCut) || inCut >= prevCut))
        ? incomingMeta
        : current.familyHoldoutMeta;
  } else {
    next.familyHoldoutMeta = current.familyHoldoutMeta ?? null;
  }

  const prevResetAt =
    typeof current.slotSessionsResetAt === "string" && Number.isFinite(Date.parse(current.slotSessionsResetAt))
      ? current.slotSessionsResetAt
      : null;
  const inResetAt =
    typeof body.slotSessionsResetAt === "string" && Number.isFinite(Date.parse(body.slotSessionsResetAt))
      ? body.slotSessionsResetAt
      : null;
  const effectiveResetAt =
    inResetAt && (!prevResetAt || Date.parse(inResetAt) > Date.parse(prevResetAt))
      ? inResetAt
      : prevResetAt;
  next.slotSessionsResetAt = effectiveResetAt;

  const mergedDeletedAt: Record<string, string> = {};
  for (const [k, v] of Object.entries(asDict(current.slotSessionsDeletedAt))) {
    if (typeof v === "string") mergedDeletedAt[k] = v;
  }
  if (body.slotSessionsDeletedAt && typeof body.slotSessionsDeletedAt === "object" && !Array.isArray(body.slotSessionsDeletedAt)) {
    for (const [k, v] of Object.entries(body.slotSessionsDeletedAt as Dict)) {
      if (typeof v !== "string") continue;
      const rTime = Date.parse(v);
      if (!Number.isFinite(rTime)) continue;
      const lTime = mergedDeletedAt[k] ? Date.parse(mergedDeletedAt[k]) : NaN;
      if (!Number.isFinite(lTime) || rTime > lTime) mergedDeletedAt[k] = v;
    }
  }
  next.slotSessionsDeletedAt = mergedDeletedAt;

  const resetMs = effectiveResetAt ? Date.parse(effectiveResetAt) : NaN;
  const isSlotDeleted = (slotId: string, updatedAt: unknown) => {
    const t = Date.parse(String(updatedAt || ""));
    if (Number.isFinite(resetMs) && (!Number.isFinite(t) || t <= resetMs)) return true;
    const delStr = mergedDeletedAt[slotId];
    const delMs = delStr ? Date.parse(delStr) : NaN;
    if (Number.isFinite(delMs) && (!Number.isFinite(t) || t <= delMs)) return true;
    return false;
  };

  const mergedSlots: Dict = {};
  for (const [slotId, rawVal] of Object.entries(asDict(current.slotSessions))) {
    if (rawVal && typeof rawVal === "object" && !isSlotDeleted(slotId, (rawVal as Dict).lastUpdatedAt)) {
      mergedSlots[slotId] = rawVal;
    }
  }
  for (const [slotId, rawVal] of Object.entries(asDict(body.slotSessions))) {
    if (!rawVal || typeof rawVal !== "object" || isSlotDeleted(slotId, (rawVal as Dict).lastUpdatedAt)) continue;
    const prev = asDict(mergedSlots[slotId]);
    const hasPrev = Boolean(mergedSlots[slotId]);
    const inTime = Date.parse(String((rawVal as Dict).lastUpdatedAt || ""));
    const prevTime = Date.parse(String(prev.lastUpdatedAt || ""));
    if (
      !hasPrev ||
      (!Number.isFinite(prevTime) && Number.isFinite(inTime)) ||
      (Number.isFinite(inTime) && inTime >= prevTime)
    ) {
      mergedSlots[slotId] = rawVal;
    }
  }
  next.slotSessions = mergedSlots;

  Object.assign(
    next,
    mergeTimestampedField(
      current,
      body,
      "slotFavorites",
      "slotFavoritesUpdatedAt",
      Array.isArray,
      (v) =>
        Array.from(
          new Set((v as unknown[]).filter((x): x is string => typeof x === "string" && x.trim().length > 0))
        ).slice(0, 200)
    ),
    mergeTimestampedField(
      current,
      body,
      "slotRtpOverrides",
      "slotRtpOverridesUpdatedAt",
      (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v),
      (v) => {
        const out: Record<string, number> = {};
        for (const [k, rawVal] of Object.entries(v as Dict)) {
          const n = Number(rawVal);
          if (typeof k === "string" && k.trim() && Number.isFinite(n) && n >= 80 && n <= 99.5) {
            out[k] = Number(n.toFixed(2));
          }
        }
        return out;
      }
    ),
    mergeTimestampedField(
      current,
      body,
      "slip",
      "slipUpdatedAt",
      Array.isArray,
      (v) => (v as unknown[]).slice(0, 40)
    ),
    mergeTimestampedField(
      current,
      body,
      "stake",
      "stakeUpdatedAt",
      (v) => typeof v === "number" && Number.isFinite(v) && v > 0,
      (v) => v
    )
  );
  if (!Array.isArray(next.slip)) next.slip = current.slip ?? [];
  if (!Array.isArray(next.slotFavorites)) next.slotFavorites = current.slotFavorites ?? [];
  if (!next.slotRtpOverrides || typeof next.slotRtpOverrides !== "object") {
    next.slotRtpOverrides = current.slotRtpOverrides ?? {};
  }

  preserveCommittedBankroll(current, next);
  next.updatedAt = new Date().toISOString();
  return next;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  res.setHeader("Cache-Control", "no-store");
  if (!req.method || !["GET", "POST"].includes(req.method)) {
    return sendMethodNotAllowed(res, "GET, POST");
  }
  if (req.method === "POST" && !requireSameOrigin(req, res)) return;
  if (!requireSession(req, res)) return;

  if (req.method === "POST") {
    const rate = checkRateLimit(`state-write:${getClientAddress(req)}`, 40, 60_000);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfter));
      return res.status(429).json({ error: "rate_limited", retryAfter: rate.retryAfter });
    }
  }

  const pending = await readReserve().catch(() => null);
  try {
    const sql = getSql();

    // A base de dados voltou: leva primeiro o que ficou guardado enquanto ela esteve parada.
    if (pending) {
      const back = await runWithSchemaEnsure(() => ensureWorkspaceTable(sql), () => persistWorkspace(createWorkspaceRepository(sql), pending.payload, mergeWorkspace, undefined, sameWorkspace));
      if (back.ok) await clearReserve();
    }

    if (req.method === "GET") {
      // Lê primeiro só a revisão: a maioria dos pedidos não traz alterações e o conteúdo tem vários MB.
      if (req.headers?.["if-none-match"]) {
        const versions = (await runWithSchemaEnsure(
          () => ensureWorkspaceTable(sql),
          () => sql`SELECT revision FROM marborobets_workspace WHERE workspace_key = 'primary' LIMIT 1`
        )) as Array<{ revision?: number | string }>;
        const currentEtag = revisionEtag(versions[0]?.revision);
        if (matchesIfNoneMatch(req, currentEtag) && typeof res.end === "function") {
          res.setHeader("ETag", currentEtag);
          res.status(304);
          return res.end();
        }
      }
      const rows = (await runWithSchemaEnsure(
        () => ensureWorkspaceTable(sql),
        () => sql`SELECT payload, revision FROM marborobets_workspace WHERE workspace_key = 'primary' LIMIT 1`
      )) as Array<{
        payload?: Dict;
        revision?: number | string;
      }>;
      const current = rows[0]?.payload && typeof rows[0].payload === "object" ? rows[0].payload : {};
      res.setHeader("ETag", revisionEtag(rows[0]?.revision));
      return res.status(200).json(current);
    }

    const body = parseJsonBody(req);
    if (!body) return res.status(400).json({ error: "invalid_payload" });

    const repository = createWorkspaceRepository(sql);
    const result = await runWithSchemaEnsure(
      () => ensureWorkspaceTable(sql),
      () => persistWorkspace(repository, body, mergeWorkspace, undefined, sameWorkspace)
    );
    if (result.ok) {
      res.setHeader("ETag", revisionEtag(result.revision));
      res.setHeader("X-Previous-ETag", revisionEtag(result.previousRevision));
      return res.status(200).json(result.payload);
    }

    res.setHeader("Retry-After", "1");
    return res.status(409).json({
      error: "workspace_write_conflict",
      message: "O estado foi alterado em simultâneo. Volta a tentar.",
    });
  } catch (error) {
    const diag = classifyDbError(error);
    console.error(
      JSON.stringify({
        event: "workspace_storage_error",
        method: req.method,
        reason: diag.reason,
        code: diag.code,
      })
    );
    // As apostas, a banca e o boletim não esperam pela base de dados.
    if (sharedMemory()) try {
      if (req.method === "GET") {
        // Sem nada guardado responde vazio, como numa conta nova: o aparelho junta o que tem e envia.
        const etag = reserveEtag(pending?.rev ?? 0);
        res.setHeader("ETag", etag);
        if (matchesIfNoneMatch(req, etag) && typeof res.end === "function") { res.status(304); return res.end(); }
        return res.status(200).json(pending ? mergeWorkspace({}, pending.payload) : {});
      } else {
        const body = parseJsonBody(req), kept = body ? await writeReserve(body, mergeWorkspace, sameWorkspace) : null;
        if (kept) {
          res.setHeader("ETag", reserveEtag(kept.rev));
          res.setHeader("X-Previous-ETag", reserveEtag(kept.previous));
          return res.status(200).json(kept.payload);
        }
      }
    } catch { /* sem reserva: diz a verdade ao aparelho */ }
    return res.status(503).json({
      error: "workspace_storage_unavailable",
      reason: diag.reason,
      ...(diag.quota ? { quota: diag.quota } : {}),
      ...(diag.code ? { code: diag.code } : {}),
    });
  }
}
