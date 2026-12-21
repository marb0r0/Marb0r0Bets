// P6: Versioned auditable export of immutable prediction snapshots + ledger (JSON/CSV).
// Pure browser + Node 22 TypeScript module (formula-injection safe CSV + integrity digest).

import type { PredictionAuditRecord } from "./prediction-audit.ts";

export const AUDIT_EXPORT_SCHEMA_VERSION = "1.0.0";

export interface VersionedAuditExportJson {
  schemaVersion: string;
  exportedAt: string;
  modelVersion: string;
  recordCount: number;
  settledCount: number;
  integrityChecksum: string;
  records: PredictionAuditRecord[];
}

function fnv1aHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

export function buildVersionedAuditExportJson(
  records: PredictionAuditRecord[],
  options: { modelVersion?: string; exportedAt?: string } = {}
): VersionedAuditExportJson {
  const safeRecords = Array.isArray(records) ? records : [];
  const exportedAt = options.exportedAt ?? new Date().toISOString();
  const modelVersion = options.modelVersion ?? "unknown";
  const settledCount = safeRecords.filter((r) => r.settlement !== null).length;
  const canonicalPayload = JSON.stringify({
    schemaVersion: AUDIT_EXPORT_SCHEMA_VERSION,
    modelVersion,
    records: safeRecords.map((r) => ({
      auditId: r.auditId,
      payloadHash: r.payloadHash,
      emittedAt: r.emittedAt,
      outcome: r.settlement?.outcome ?? "PENDING",
    })),
  });

  return {
    schemaVersion: AUDIT_EXPORT_SCHEMA_VERSION,
    exportedAt,
    modelVersion,
    recordCount: safeRecords.length,
    settledCount,
    integrityChecksum: fnv1aHex(canonicalPayload),
    records: safeRecords,
  };
}

/** Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) and escapes RFC 4180 CSV cells. */
function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildVersionedAuditExportCsv(records: PredictionAuditRecord[]): string {
  const header = [
    "schema_version",
    "audit_id",
    "payload_hash",
    "model_version",
    "config_hash",
    "pick_id",
    "match_id",
    "league",
    "home",
    "away",
    "phase",
    "market",
    "selection",
    "odds",
    "model_prob",
    "calibrated_prob",
    "fair_odds_prob",
    "edge",
    "ev",
    "historical_matches",
    "emitted_at",
    "kickoff",
    "anti_leakage_ok",
    "abstained",
    "outcome",
    "ensemble_brier",
    "log_loss",
    "settled_at",
  ];
  const rows = (Array.isArray(records) ? records : []).map((r) =>
    [
      AUDIT_EXPORT_SCHEMA_VERSION,
      r.auditId,
      r.payloadHash,
      r.modelVersion ?? "",
      r.configHash ?? "",
      r.pickId,
      r.matchId,
      r.league,
      r.home,
      r.away,
      r.phase,
      r.market,
      r.selection,
      r.odds,
      r.modelProb,
      r.calibratedProb ?? "",
      r.fairOddsProb ?? "",
      r.edge ?? "",
      r.ev ?? "",
      r.historicalMatches,
      r.emittedAt,
      r.kickoff ?? "",
      r.antiLeakageOk,
      r.abstained,
      r.settlement?.outcome ?? "PENDING",
      r.settlement?.ensembleBrier ?? "",
      r.settlement?.logLoss ?? "",
      r.settlement?.settledAt ?? "",
    ]
      .map(escapeCsvCell)
      .join(",")
  );
  return [header.join(","), ...rows].join("\n");
}
