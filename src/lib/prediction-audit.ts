import type { QuantFamily } from "./quant-innovations.ts";

/**
 * Fase 1 — Integridade e auditoria imutável de prognósticos.
 * Cada prognóstico emitido fica registado com hash SHA-256 determinístico,
 * snapshot real das probabilidades dos 7 agentes especialistas, verificação
 * anti-leakage (pré-jogo emitido antes do pontapé de saída) e pós-morte
 * automático após liquidação GREEN/RED/VOID.
 */

export type AuditOutcome = "GREEN" | "RED" | "VOID";

export type DataIntegrityFlag =
  | "invalid_odds"
  | "invalid_probability"
  | "missing_agent_snapshot"
  | "anti_leakage_violation"
  | "same_team_names"
  | "low_history_sample"
  | "duplicate_record"
  | "extreme_overround"
  | "hash_mismatch";

export type AuditFamilyDiff = {
  family: QuantFamily;
  prob: number;
  brier: number;
  deltaFromEnsemble: number;
  wasWorstOffender: boolean;
};

export type PredictionAuditRecord = {
  auditId: string;
  payloadHash: string;
  pickId: string;
  matchId: string;
  leagueId: string;
  league: string;
  home: string;
  away: string;
  phase: "pre" | "in";
  market: string;
  selection: string;
  odds: number;
  fairOddsProb: number | null;
  modelProb: number;
  calibratedProb: number | null;
  edge: number | null;
  ev: number | null;
  historicalMatches: number;
  innovationScore: number | null;
  emittedAt: string;
  kickoff: string | null;
  antiLeakageOk: boolean;
  /** Optional versioned metadata included in canonical hash when provided */
  modelVersion?: string | null;
  configHash?: string | null;
  features?: Record<string, number | string | boolean | null>;
  agentSnapshot: Partial<Record<QuantFamily, number>>;
  dataIntegrityFlags: DataIntegrityFlag[];
  abstained: boolean;
  abstainReason: string | null;
  settlement: {
    outcome: AuditOutcome;
    settledAt: string;
    homeScore: number;
    awayScore: number;
    minute: number | null;
    ensembleBrier: number | null;
    logLoss: number | null;
    errorRootCause: string | null;
    familyDiffs: AuditFamilyDiff[];
  } | null;
};

export type AuditArchiveSummary = {
  totalRecords: number;
  settledRecords: number;
  pendingRecords: number;
  abstainedRecords: number;
  tamperedRecords: number;
  antiLeakageViolations: number;
  duplicateRecords: number;
  withAgentSnapshotPct: number;
  avgBrier: number | null;
  avgLogLoss: number | null;
  integrityScore: number; // 0..100
  flaggedCounts: Partial<Record<DataIntegrityFlag, number>>;
};

export type CreateAuditRecordInput = {
  pickId: string;
  matchId: string;
  leagueId: string;
  league: string;
  home: string;
  away: string;
  phase: "pre" | "in";
  market: string;
  selection: string;
  odds: number;
  fairOddsProb?: number | null;
  modelProb: number;
  calibratedProb?: number | null;
  edge?: number | null;
  ev?: number | null;
  historicalMatches?: number;
  innovationScore?: number | null;
  emittedAt?: string;
  kickoff?: string | null;
  odds1x2?: { home: number; draw: number; away: number } | null;
  modelVersion?: string | null;
  configHash?: string | null;
  features?: Record<string, number | string | boolean | null>;
  agentSnapshot?: Partial<Record<QuantFamily, number>>;
  abstained?: boolean;
  abstainReason?: string | null;
  existingIds?: Set<string> | string[];
};

const MAX_AUDIT_RECORDS = 600;

function clamp(x: number, lo: number, hi: number): number {
  return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : lo;
}

function normalizeTeam(name: string): string {
  return String(name ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

/** Calcula o hash SHA-256 canónico da parte imutável do prognóstico (sem settlement). */
export function computeAuditPayloadHash(record: {
  pickId: string;
  matchId: string;
  leagueId: string;
  phase: "pre" | "in";
  market: string;
  odds: number;
  modelProb: number;
  emittedAt: string;
  agentSnapshot: Partial<Record<QuantFamily, number>>;
  modelVersion?: string | null;
  configHash?: string | null;
  features?: Record<string, number | string | boolean | null>;
}): string {
  const sortedSnapshot: Record<string, number> = {};
  for (const key of Object.keys(record.agentSnapshot).sort()) {
    const val = record.agentSnapshot[key as QuantFamily];
    if (typeof val === "number" && Number.isFinite(val)) {
      sortedSnapshot[key] = Number(val.toFixed(4));
    }
  }
  const base: Record<string, unknown> = {
    pickId: record.pickId,
    matchId: record.matchId,
    leagueId: record.leagueId,
    phase: record.phase,
    market: record.market,
    odds: Number((Number.isFinite(record.odds) ? record.odds : 0).toFixed(4)),
    modelProb: Number((Number.isFinite(record.modelProb) ? record.modelProb : 0).toFixed(4)),
    emittedAt: record.emittedAt,
    agentSnapshot: sortedSnapshot,
  };
  if (record.modelVersion) base.modelVersion = record.modelVersion;
  if (record.configHash) base.configHash = record.configHash;
  if (record.features && Object.keys(record.features).length > 0) {
    const sortedFeatures: Record<string, number | string | boolean | null> = {};
    for (const key of Object.keys(record.features).sort()) {
      const val = record.features[key];
      if (typeof val === "number" && Number.isFinite(val)) {
        sortedFeatures[key] = Number(val.toFixed(4));
      } else if (typeof val === "string" || typeof val === "boolean" || val === null) {
        sortedFeatures[key] = val;
      }
    }
    base.features = sortedFeatures;
  }
  const canonical = JSON.stringify(base);
  return pureSha256Hex(canonical).slice(0, 24);
}

/** SHA-256 puro (browser + Node 22 + serverless), zero dependências. */
function pureSha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  for (let i = 0; i < paddedLen; i += 64) {
    for (let t = 0; t < 16; t += 1) w[t] = dv.getUint32(i + t * 4, false);
    for (let t = 16; t < 64; t += 1) {
      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let t = 0; t < 64; t += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((v) => v.toString(16).padStart(8, "0")).join("");
}

export function createPredictionAuditRecord(input: CreateAuditRecordInput): PredictionAuditRecord {
  const emittedAt = input.emittedAt ?? new Date().toISOString();
  const emittedTs = Date.parse(emittedAt);
  const kickoffTs = input.kickoff ? Date.parse(input.kickoff) : NaN;
  const antiLeakageOk =
    input.phase === "in" ||
    !Number.isFinite(kickoffTs) ||
    !Number.isFinite(emittedTs) ||
    emittedTs <= kickoffTs + 60_000;

  const cleanSnapshot: Partial<Record<QuantFamily, number>> = {};
  if (input.agentSnapshot && typeof input.agentSnapshot === "object") {
    for (const [k, v] of Object.entries(input.agentSnapshot)) {
      if (typeof v === "number" && Number.isFinite(v)) {
        cleanSnapshot[k as QuantFamily] = Number(clamp(v, 0.01, 0.99).toFixed(4));
      }
    }
  }

  const flags: DataIntegrityFlag[] = [];
  if (!Number.isFinite(input.odds) || input.odds < 1.0) flags.push("invalid_odds");
  if (!Number.isFinite(input.modelProb) || input.modelProb <= 0 || input.modelProb >= 1) {
    flags.push("invalid_probability");
  }
  if (Object.keys(cleanSnapshot).length < 3) flags.push("missing_agent_snapshot");
  if (!antiLeakageOk) flags.push("anti_leakage_violation");
  if (normalizeTeam(input.home) && normalizeTeam(input.home) === normalizeTeam(input.away)) {
    flags.push("same_team_names");
  }
  if ((input.historicalMatches ?? 0) < 15) flags.push("low_history_sample");

  if (input.odds1x2 && input.odds1x2.home > 1 && input.odds1x2.draw > 1 && input.odds1x2.away > 1) {
    const overround = 1 / input.odds1x2.home + 1 / input.odds1x2.draw + 1 / input.odds1x2.away;
    if (overround < 0.99 || overround > 1.2) {
      flags.push("extreme_overround");
    }
  }

  const odds = Number.isFinite(input.odds) ? Number(input.odds.toFixed(3)) : 0;
  const modelProb = Number(clamp(input.modelProb, 0.01, 0.99).toFixed(4));

  const cleanFeatures =
    input.features && typeof input.features === "object" && !Array.isArray(input.features)
      ? (() => {
          const out: Record<string, number | string | boolean | null> = {};
          for (const [k, v] of Object.entries(input.features)) {
            if (typeof v === "number" && Number.isFinite(v)) out[k] = Number(v.toFixed(4));
            else if (typeof v === "string" || typeof v === "boolean" || v === null) out[k] = v;
          }
          return Object.keys(out).length > 0 ? out : undefined;
        })()
      : undefined;

  const modelVersion = typeof input.modelVersion === "string" && input.modelVersion.trim()
    ? input.modelVersion.trim()
    : undefined;
  const configHash = typeof input.configHash === "string" && input.configHash.trim()
    ? input.configHash.trim()
    : undefined;

  const payloadHash = computeAuditPayloadHash({
    pickId: input.pickId,
    matchId: input.matchId,
    leagueId: input.leagueId,
    phase: input.phase,
    market: input.market,
    odds,
    modelProb,
    emittedAt,
    agentSnapshot: cleanSnapshot,
    ...(modelVersion ? { modelVersion } : {}),
    ...(configHash ? { configHash } : {}),
    ...(cleanFeatures ? { features: cleanFeatures } : {}),
  });

  const auditId = `aud:${payloadHash.slice(0, 12)}`;
  const existing =
    input.existingIds instanceof Set
      ? input.existingIds
      : Array.isArray(input.existingIds)
        ? new Set(input.existingIds)
        : null;
  if (existing && (existing.has(auditId) || existing.has(input.pickId))) {
    flags.push("duplicate_record");
  }

  return {
    auditId,
    payloadHash,
    pickId: input.pickId,
    matchId: input.matchId,
    leagueId: input.leagueId,
    league: input.league,
    home: input.home,
    away: input.away,
    phase: input.phase,
    market: input.market,
    selection: input.selection,
    odds,
    fairOddsProb:
      typeof input.fairOddsProb === "number" && Number.isFinite(input.fairOddsProb)
        ? Number(clamp(input.fairOddsProb, 0.01, 0.99).toFixed(4))
        : null,
    modelProb,
    calibratedProb:
      typeof input.calibratedProb === "number" && Number.isFinite(input.calibratedProb)
        ? Number(clamp(input.calibratedProb, 0.01, 0.99).toFixed(4))
        : null,
    edge:
      typeof input.edge === "number" && Number.isFinite(input.edge)
        ? Number(input.edge.toFixed(4))
        : null,
    ev:
      typeof input.ev === "number" && Number.isFinite(input.ev)
        ? Number(input.ev.toFixed(4))
        : null,
    historicalMatches: Math.max(0, Math.round(input.historicalMatches ?? 0)),
    innovationScore:
      typeof input.innovationScore === "number" && Number.isFinite(input.innovationScore)
        ? Number(clamp(input.innovationScore, 0, 100).toFixed(1))
        : null,
    emittedAt,
    kickoff: input.kickoff ?? null,
    antiLeakageOk,
    ...(modelVersion ? { modelVersion } : {}),
    ...(configHash ? { configHash } : {}),
    ...(cleanFeatures ? { features: cleanFeatures } : {}),
    agentSnapshot: cleanSnapshot,
    dataIntegrityFlags: flags,
    abstained: Boolean(input.abstained),
    abstainReason: input.abstainReason ?? null,
    settlement: null,
  };
}

export function verifyAuditRecordHash(record: PredictionAuditRecord): boolean {
  const expected = computeAuditPayloadHash({
    pickId: record.pickId,
    matchId: record.matchId,
    leagueId: record.leagueId,
    phase: record.phase,
    market: record.market,
    odds: record.odds,
    modelProb: record.modelProb,
    emittedAt: record.emittedAt,
    agentSnapshot: record.agentSnapshot ?? {},
    ...(record.modelVersion ? { modelVersion: record.modelVersion } : {}),
    ...(record.configHash ? { configHash: record.configHash } : {}),
    ...(record.features ? { features: record.features } : {}),
  });
  return expected === record.payloadHash;
}

/**
 * Liquida um registo de auditoria e calcula o erro individual (Brier) de cada
 * família de agentes presente no `agentSnapshot`.
 */
export function settlePredictionAuditRecord(
  record: PredictionAuditRecord,
  input: {
    outcome: AuditOutcome;
    settledAt?: string;
    homeScore: number;
    awayScore: number;
    minute?: number | null;
    errorRootCause?: string | null;
  }
): PredictionAuditRecord {
  if (record.settlement) return record; // imutável após liquidação
  const settledAt = input.settledAt ?? new Date().toISOString();
  const isBinary = input.outcome === "GREEN" || input.outcome === "RED";
  const y = input.outcome === "GREEN" ? 1 : 0;
  const pEns = clamp(record.calibratedProb ?? record.modelProb, 0.02, 0.98);
  const ensembleBrier = isBinary ? Number(((pEns - y) ** 2).toFixed(5)) : null;
  const logLoss = isBinary
    ? Number((-(y * Math.log(pEns) + (1 - y) * Math.log(1 - pEns))).toFixed(5))
    : null;

  const familyDiffs: AuditFamilyDiff[] = [];
  if (isBinary) {
    let worstBrier = -1;
    for (const [fam, rawP] of Object.entries(record.agentSnapshot ?? {})) {
      if (typeof rawP !== "number" || !Number.isFinite(rawP)) continue;
      const pFam = clamp(rawP, 0.02, 0.98);
      const brier = Number(((pFam - y) ** 2).toFixed(5));
      if (brier > worstBrier) worstBrier = brier;
      familyDiffs.push({
        family: fam as QuantFamily,
        prob: pFam,
        brier,
        deltaFromEnsemble: Number((pFam - pEns).toFixed(4)),
        wasWorstOffender: false,
      });
    }
    if (input.outcome === "RED" && worstBrier > 0) {
      for (const diff of familyDiffs) {
        if (Math.abs(diff.brier - worstBrier) <= 0.005) {
          diff.wasWorstOffender = true;
        }
      }
    }
    familyDiffs.sort((a, b) => b.brier - a.brier);
  }

  return {
    ...record,
    settlement: {
      outcome: input.outcome,
      settledAt,
      homeScore: input.homeScore,
      awayScore: input.awayScore,
      minute: input.minute ?? null,
      ensembleBrier,
      logLoss,
      errorRootCause: input.errorRootCause ?? null,
      familyDiffs,
    },
  };
}

export function appendAuditRecord(
  archive: PredictionAuditRecord[],
  record: PredictionAuditRecord,
  maxRecords = MAX_AUDIT_RECORDS
): PredictionAuditRecord[] {
  const safeArchive = Array.isArray(archive) ? archive : [];
  if (safeArchive.some((r) => r.pickId === record.pickId || r.auditId === record.auditId)) {
    return safeArchive;
  }
  const next = [...safeArchive, record];
  return next.length > maxRecords ? next.slice(next.length - maxRecords) : next;
}

export function settleAuditArchiveByPickId(
  archive: PredictionAuditRecord[],
  pickId: string,
  settlementInput: Parameters<typeof settlePredictionAuditRecord>[1]
): PredictionAuditRecord | null {
  const idx = archive.findIndex((r) => r.pickId === pickId);
  if (idx < 0) return null;
  const updated = settlePredictionAuditRecord(archive[idx], settlementInput);
  archive[idx] = updated;
  return updated;
}

export function summarizePredictionAuditArchive(
  archive: PredictionAuditRecord[]
): AuditArchiveSummary {
  const items = Array.isArray(archive) ? archive : [];
  const seenPickIds = new Set<string>();
  const flaggedCounts: Partial<Record<DataIntegrityFlag, number>> = {};

  let settledRecords = 0;
  let pendingRecords = 0;
  let abstainedRecords = 0;
  let tamperedRecords = 0;
  let antiLeakageViolations = 0;
  let duplicateRecords = 0;
  let withSnapshot = 0;
  let brierSum = 0;
  let llSum = 0;
  let probMetricsCount = 0;

  for (const r of items) {
    if (seenPickIds.has(r.pickId)) duplicateRecords += 1;
    seenPickIds.add(r.pickId);

    if (!verifyAuditRecordHash(r)) {
      tamperedRecords += 1;
      flaggedCounts.hash_mismatch = (flaggedCounts.hash_mismatch ?? 0) + 1;
    }
    if (!r.antiLeakageOk) antiLeakageViolations += 1;
    if (r.abstained) abstainedRecords += 1;
    if (Object.keys(r.agentSnapshot ?? {}).length >= 3) withSnapshot += 1;

    for (const f of r.dataIntegrityFlags ?? []) {
      flaggedCounts[f] = (flaggedCounts[f] ?? 0) + 1;
    }

    if (r.settlement) {
      settledRecords += 1;
      if (typeof r.settlement.ensembleBrier === "number") {
        brierSum += r.settlement.ensembleBrier;
        probMetricsCount += 1;
      }
      if (typeof r.settlement.logLoss === "number") {
        llSum += r.settlement.logLoss;
      }
    } else if (!r.abstained) {
      pendingRecords += 1;
    }
  }

  const total = items.length;
  const withAgentSnapshotPct = total > 0 ? Math.round((withSnapshot / total) * 100) : 100;

  // Score de integridade 0..100 penalizando adulteração, leakage e duplicados
  const penalty =
    tamperedRecords * 20 +
    antiLeakageViolations * 12 +
    duplicateRecords * 6 +
    (flaggedCounts.invalid_odds ?? 0) * 5 +
    (flaggedCounts.invalid_probability ?? 0) * 8 +
    (total > 0 ? Math.max(0, 100 - withAgentSnapshotPct) * 0.25 : 0);

  return {
    totalRecords: total,
    settledRecords,
    pendingRecords,
    abstainedRecords,
    tamperedRecords,
    antiLeakageViolations,
    duplicateRecords,
    withAgentSnapshotPct,
    avgBrier: probMetricsCount > 0 ? Number((brierSum / probMetricsCount).toFixed(4)) : null,
    avgLogLoss: probMetricsCount > 0 ? Number((llSum / probMetricsCount).toFixed(4)) : null,
    integrityScore: Math.round(clamp(100 - penalty, 0, 100)),
    flaggedCounts,
  };
}
