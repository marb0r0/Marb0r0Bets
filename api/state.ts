// @ts-nocheck
import { requireSession, requireSameOrigin } from "../server/auth.ts";
import { ensureWorkspaceTable, getSql, mergeById } from "../server/db.ts";
import { persistWorkspace } from "../server/workspace-persistence.ts";
import { preserveCommittedBankroll } from "../server/bankroll-placement.ts";

const limits = {
  betLedger: 20000, tipJournal: 5000, forecastRecords: 2000,
  liveForecastRecords: 3000, multiSportForecastRecords: 10000,
  agentAuditRecords: 4000, oddsSnapshots: 2000, closingOdds: 2000,
  historicalResults: 5000, bankrollBets: 5000, challengeHistory: 500,
};

function parseJsonBody(req) {
  let raw = req.body;
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); } catch { return null; }
  }
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : null;
}

function mergeTimestampedObject(current, body, key) {
  const incoming = body[key];
  const previous = current[key];
  if (incoming && typeof incoming === "object" && !Array.isArray(incoming)) {
    const incomingTime = Date.parse(String(incoming.updatedAt || ""));
    const previousTime = Date.parse(String(previous?.updatedAt || ""));
    return !previous || !Number.isFinite(previousTime) || (Number.isFinite(incomingTime) && incomingTime >= previousTime)
      ? incoming
      : previous;
  }
  return previous ?? null;
}

function mergeTimestampedField(current, body, valueKey, timeKey, isValid, sanitize) {
  if (!isValid(body[valueKey])) {
    return { [valueKey]: current[valueKey] ?? null, [timeKey]: current[timeKey] ?? null };
  }
  const incomingTime = Date.parse(String(body[timeKey] || ""));
  const currentTime = Date.parse(String(current[timeKey] || ""));
  if (!current[timeKey] || !Number.isFinite(currentTime) || (Number.isFinite(incomingTime) && incomingTime >= currentTime)) {
    return {
      [valueKey]: sanitize(body[valueKey]),
      [timeKey]: typeof body[timeKey] === "string" ? body[timeKey] : new Date().toISOString(),
    };
  }
  return { [valueKey]: current[valueKey] ?? null, [timeKey]: current[timeKey] ?? null };
}

function mergeWorkspace(current, body) {
  const next = {};
  for (const [key, limit] of Object.entries(limits)) {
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
  if (body.agentFamilyStats && typeof body.agentFamilyStats === "object" && !Array.isArray(body.agentFamilyStats)) {
    const mergedFamilies = {
      ...(current.agentFamilyStats && typeof current.agentFamilyStats === "object" ? current.agentFamilyStats : {}),
    };
    for (const [rawKey, val] of Object.entries(body.agentFamilyStats)) {
      if (!val || typeof val !== "object" || Array.isArray(val)) continue;
      const key = rawKey.toLowerCase();
      const prev = mergedFamilies[key];
      const inObs = Math.max(0, Number(val.observations) || 0);
      const prevObs = Math.max(0, Number(prev?.observations) || 0);
      const inTime = Date.parse(String(val.updatedAt || ""));
      const prevTime = Date.parse(String(prev?.updatedAt || ""));
      if (
        !prev ||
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
  if (body.leagueMarketCalibration && typeof body.leagueMarketCalibration === "object" && !Array.isArray(body.leagueMarketCalibration)) {
    const mergedCal = {
      ...(current.leagueMarketCalibration && typeof current.leagueMarketCalibration === "object" ? current.leagueMarketCalibration : {}),
    };
    const totalN = (bins) => Array.isArray(bins) ? bins.reduce((s, b) => s + (Number(b?.n) || 0), 0) : -1;
    for (const [k, val] of Object.entries(body.leagueMarketCalibration)) {
      if (!val || typeof val !== "object" || !Array.isArray(val.bins) || val.bins.length !== 10) continue;
      const prev = mergedCal[k];
      const inN = totalN(val.bins);
      const prevN = prev ? totalN(prev.bins) : -1;
      const inTime = Date.parse(String(val.updatedAt || ""));
      const prevTime = Date.parse(String(prev?.updatedAt || ""));
      if (!prev || inN > prevN || (inN === prevN && Number.isFinite(inTime) && (!Number.isFinite(prevTime) || inTime >= prevTime))) {
        mergedCal[k] = val;
      }
    }
    next.leagueMarketCalibration = mergedCal;
  } else {
    next.leagueMarketCalibration = current.leagueMarketCalibration ?? {};
  }
  if (body.familyHoldoutMeta && typeof body.familyHoldoutMeta === "object" && typeof body.familyHoldoutMeta.cutoff === "string") {
    const inCut = Date.parse(body.familyHoldoutMeta.cutoff);
    const prevCut = Date.parse(String(current.familyHoldoutMeta?.cutoff || ""));
    next.familyHoldoutMeta =
      !current.familyHoldoutMeta || (Number.isFinite(inCut) && (!Number.isFinite(prevCut) || inCut >= prevCut))
        ? body.familyHoldoutMeta
        : current.familyHoldoutMeta;
  } else {
    next.familyHoldoutMeta = current.familyHoldoutMeta ?? null;
  }

  const prevResetAt = typeof current.slotSessionsResetAt === "string" && Number.isFinite(Date.parse(current.slotSessionsResetAt))
    ? current.slotSessionsResetAt
    : null;
  const inResetAt = typeof body.slotSessionsResetAt === "string" && Number.isFinite(Date.parse(body.slotSessionsResetAt))
    ? body.slotSessionsResetAt
    : null;
  const effectiveResetAt =
    inResetAt && (!prevResetAt || Date.parse(inResetAt) > Date.parse(prevResetAt))
      ? inResetAt
      : prevResetAt;
  next.slotSessionsResetAt = effectiveResetAt;

  const mergedDeletedAt = {
    ...(current.slotSessionsDeletedAt && typeof current.slotSessionsDeletedAt === "object" ? current.slotSessionsDeletedAt : {}),
  };
  if (body.slotSessionsDeletedAt && typeof body.slotSessionsDeletedAt === "object" && !Array.isArray(body.slotSessionsDeletedAt)) {
    for (const [k, v] of Object.entries(body.slotSessionsDeletedAt)) {
      if (typeof v !== "string") continue;
      const rTime = Date.parse(v);
      if (!Number.isFinite(rTime)) continue;
      const lTime = mergedDeletedAt[k] ? Date.parse(mergedDeletedAt[k]) : NaN;
      if (!Number.isFinite(lTime) || rTime > lTime) mergedDeletedAt[k] = v;
    }
  }
  next.slotSessionsDeletedAt = mergedDeletedAt;

  const resetMs = effectiveResetAt ? Date.parse(effectiveResetAt) : NaN;
  const isSlotDeleted = (slotId, updatedAt) => {
    const t = Date.parse(String(updatedAt || ""));
    if (Number.isFinite(resetMs) && (!Number.isFinite(t) || t <= resetMs)) return true;
    const delStr = mergedDeletedAt[slotId];
    const delMs = delStr ? Date.parse(delStr) : NaN;
    if (Number.isFinite(delMs) && (!Number.isFinite(t) || t <= delMs)) return true;
    return false;
  };
  const mergedSlots = {};
  if (current.slotSessions && typeof current.slotSessions === "object" && !Array.isArray(current.slotSessions)) {
    for (const [slotId, val] of Object.entries(current.slotSessions)) {
      if (val && typeof val === "object" && !isSlotDeleted(slotId, val.lastUpdatedAt)) {
        mergedSlots[slotId] = val;
      }
    }
  }
  if (body.slotSessions && typeof body.slotSessions === "object" && !Array.isArray(body.slotSessions)) {
    for (const [slotId, val] of Object.entries(body.slotSessions)) {
      if (!val || typeof val !== "object" || isSlotDeleted(slotId, val.lastUpdatedAt)) continue;
      const prev = mergedSlots[slotId];
      const inTime = Date.parse(String(val.lastUpdatedAt || ""));
      const prevTime = Date.parse(String(prev?.lastUpdatedAt || ""));
      if (!prev || (!Number.isFinite(prevTime) && Number.isFinite(inTime)) || (Number.isFinite(inTime) && inTime >= prevTime)) {
        mergedSlots[slotId] = val;
      }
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
      (v) => Array.from(new Set(v.filter((x) => typeof x === "string" && x.trim().length > 0))).slice(0, 200)
    ),
    mergeTimestampedField(
      current,
      body,
      "slotRtpOverrides",
      "slotRtpOverridesUpdatedAt",
      (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v),
      (v) => {
        const out = {};
        for (const [k, rawVal] of Object.entries(v)) {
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
      (v) => v.slice(0, 40)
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
  if (!next.slotRtpOverrides || typeof next.slotRtpOverrides !== "object") next.slotRtpOverrides = current.slotRtpOverrides ?? {};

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

    const body = parseJsonBody(req);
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
          SET payload = ${JSON.stringify(payload)}::jsonb, updated_at = NOW(), revision = COALESCE(revision, 0) + 1
          WHERE workspace_key = 'primary' AND COALESCE(revision, 0) = ${Number(revision ?? 0)}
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
