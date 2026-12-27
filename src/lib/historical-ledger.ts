import type { HistoricalMatchResult } from "./team-strength.ts";

export const HISTORICAL_RESULTS_KEY = "marb0ro-bets:historical-results:v1";
export const HISTORICAL_RESULTS_SCHEMA = "marb0ro-historical-results/v1";
export const MAX_HISTORICAL_RESULTS = 50000;
/** O que fica gravado no navegador: os jogos mais recentes, para sobrar espaço para apostas e banca. */
export const MAX_STORED_RESULTS = 6000;

/** Origem dos jogos que vêm da recolha gratuita (ramo `dados`). */
export const COLLECTED_SOURCE = "Recolha automática";

export type StoredHistoricalResult = HistoricalMatchResult & { id: string; source?: string };
export type HistoricalImportReport = {
  imported: number;
  duplicates: number;
  invalid: number;
  total: number;
  persisted?: boolean;
};

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

type ExportPayload = {
  schema: typeof HISTORICAL_RESULTS_SCHEMA;
  exportedAt: string;
  results: StoredHistoricalResult[];
};

function cleanText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.trim().replace(/\s+/g, " ");
  return cleaned.length > 0 && cleaned.length <= 120 ? cleaned : null;
}

function canonical(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en");
}

export function historicalResultId(row: HistoricalMatchResult): string {
  return [
    row.leagueId, new Date(row.kickoff).toISOString(),
    row.home, row.away
  ].map(canonical).join("::");
}

export function validateHistoricalResult(value: unknown): StoredHistoricalResult | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const leagueId = cleanText(row.leagueId);
  const kickoff = typeof row.kickoff === "string" ? row.kickoff : "";
  const home = cleanText(row.home);
  const away = cleanText(row.away);
  const homeGoals = row.homeGoals;
  const awayGoals = row.awayGoals;
  const optionalPairs = [
    ["homeCorners", "awayCorners"],
    ["homeYellowCards", "awayYellowCards"],
    ["homeRedCards", "awayRedCards"],
    ["homeShotsOnTarget", "awayShotsOnTarget"],
    ["homeTotalShots", "awayTotalShots"],
  ] as const;
  const optionalStats: Record<string, number> = {};
  for (const [homeKey, awayKey] of optionalPairs) {
    const homeValue = row[homeKey];
    const awayValue = row[awayKey];
    const hasHome = homeValue !== undefined && homeValue !== null;
    const hasAway = awayValue !== undefined && awayValue !== null;
    if (hasHome !== hasAway) return null;
    if (!hasHome) continue;
    if (!Number.isInteger(homeValue) || (homeValue as number) < 0 || (homeValue as number) > 100
      || !Number.isInteger(awayValue) || (awayValue as number) < 0 || (awayValue as number) > 100) return null;
    optionalStats[homeKey] = homeValue as number;
    optionalStats[awayKey] = awayValue as number;
  }
  if (!leagueId || !home || !away || canonical(home) === canonical(away)
    || !Number.isFinite(Date.parse(kickoff))
    || !Number.isInteger(homeGoals) || (homeGoals as number) < 0 || (homeGoals as number) > 30
    || !Number.isInteger(awayGoals) || (awayGoals as number) < 0 || (awayGoals as number) > 30) return null;
  const normalizedKickoff = new Date(kickoff).toISOString();
  const base: HistoricalMatchResult = { leagueId, kickoff: normalizedKickoff, home, away, homeGoals: homeGoals as number, awayGoals: awayGoals as number, ...optionalStats };
  const suppliedId = typeof row.id === "string" && row.id.length <= 500 ? row.id : "";
  const source = cleanText(row.source) ?? undefined;
  return { ...base, id: suppliedId || historicalResultId(base), ...(source ? { source } : {}) };
}

export function normalizeHistoricalResults(values: unknown): { results: StoredHistoricalResult[]; invalid: number; duplicates: number } {
  if (!Array.isArray(values)) return { results: [], invalid: 1, duplicates: 0 };
  const results: StoredHistoricalResult[] = [];
  const seen = new Set<string>();
  let invalid = 0;
  let duplicates = 0;
  for (const value of values) {
    const row = validateHistoricalResult(value);
    if (!row) { invalid++; continue; }
    const id = historicalResultId(row);
    if (seen.has(id)) { duplicates++; continue; }
    seen.add(id);
    results.push({ ...row, id });
    if (results.length >= MAX_HISTORICAL_RESULTS) break;
  }
  return { results, invalid, duplicates };
}

/** O histórico é lido dezenas de vezes por minuto e raramente muda: enquanto o texto guardado for o mesmo, não se volta a interpretar. */
let lastRead: { raw: string; results: StoredHistoricalResult[] } | null = null;
export function loadHistoricalResults(storage: KeyValueStorage): StoredHistoricalResult[] {
  try {
    const raw = storage.getItem(HISTORICAL_RESULTS_KEY);
    if (!raw) return [];
    if (lastRead?.raw === raw) return lastRead.results.slice();
    const parsed: unknown = JSON.parse(raw);
    const values = Array.isArray(parsed) ? parsed
      : parsed && typeof parsed === "object" && Array.isArray((parsed as Record<string, unknown>).results)
        ? (parsed as { results: unknown[] }).results : [];
    const { results } = normalizeHistoricalResults(values);
    lastRead = { raw, results };
    return results.slice();
  } catch {
    return [];
  }
}

/** Fica com os jogos mais recentes, pela ordem original, e sem o `id`, que se volta a calcular ao ler. */
export function serializeHistoricalResults(rows: StoredHistoricalResult[], max = MAX_STORED_RESULTS): { json: string; kept: StoredHistoricalResult[] } {
  let kept = rows;
  if (rows.length > max) {
    const recent = new Set([...rows].sort((a, b) => b.kickoff.localeCompare(a.kickoff)).slice(0, max));
    kept = rows.filter((row) => recent.has(row));
  }
  return { json: JSON.stringify(kept, (key, value) => (key === "id" ? undefined : value)), kept };
}

export function saveHistoricalResults(storage: KeyValueStorage, values: unknown): StoredHistoricalResult[] {
  const normalized = normalizeHistoricalResults(values);
  try {
    const { json, kept } = serializeHistoricalResults(normalized.results);
    storage.setItem(HISTORICAL_RESULTS_KEY, json);
    return kept;
  } catch {
    try {
      const { json, kept } = serializeHistoricalResults(normalized.results, 3000);
      storage.setItem(HISTORICAL_RESULTS_KEY, json);
      return kept;
    } catch {
      // Ignore storage quota / private mode restrictions
    }
  }
  return normalized.results;
}

export function mergeHistoricalResults(
  storage: KeyValueStorage,
  incoming: unknown
): HistoricalImportReport {
  const existing = loadHistoricalResults(storage);
  const normalized = normalizeHistoricalResults(incoming);
  const merged = [...existing];
  const indexes = new Map(existing.map((row, index) => [historicalResultId(row), index]));
  let imported = 0;
  let duplicates = normalized.duplicates;
  for (const row of normalized.results) {
    const id = historicalResultId(row);
    const existingIndex = indexes.get(id);
    if (existingIndex !== undefined) {
      duplicates++;
      const current = merged[existingIndex];
      const enriched = { ...current } as StoredHistoricalResult;
      for (const key of [
        "homeCorners",
        "awayCorners",
        "homeYellowCards",
        "awayYellowCards",
        "homeRedCards",
        "awayRedCards",
        "homeShotsOnTarget",
        "awayShotsOnTarget",
        "homeTotalShots",
        "awayTotalShots",
      ] as const) {
        if (enriched[key] === undefined && row[key] !== undefined) enriched[key] = row[key];
      }
      merged[existingIndex] = enriched;
      continue;
    }
    indexes.set(id, merged.length);
    merged.push(row);
    imported++;
  }
  if (merged.length > MAX_HISTORICAL_RESULTS) {
    const overflow = merged.length - MAX_HISTORICAL_RESULTS;
    merged.splice(0, overflow);
  }
  let persisted = true;
  let finalTotal = merged.length;
  try {
    const { json, kept } = serializeHistoricalResults(merged);
    storage.setItem(HISTORICAL_RESULTS_KEY, json);
    finalTotal = kept.length;
  } catch {
    try {
      const { json, kept } = serializeHistoricalResults(merged, 3000);
      storage.setItem(HISTORICAL_RESULTS_KEY, json);
      finalTotal = kept.length;
    } catch {
      persisted = false;
      finalTotal = existing.length;
    }
  }
  return persisted
    ? { imported, duplicates, invalid: normalized.invalid, total: finalTotal }
    : { imported: 0, duplicates, invalid: normalized.invalid, total: finalTotal, persisted: false };
}

export function exportHistoricalResults(storage: KeyValueStorage): string {
  const payload: ExportPayload = {
    schema: HISTORICAL_RESULTS_SCHEMA,
    exportedAt: new Date().toISOString(),
    results: loadHistoricalResults(storage)
  };
  return JSON.stringify(payload, null, 2);
}

export function importHistoricalResults(storage: KeyValueStorage, json: string): HistoricalImportReport {
  if (typeof json !== "string" || json.length > 25_000_000) {
    throw new RangeError("Ficheiro histórico demasiado grande ou inválido.");
  }
  let parsed: unknown;
  try { parsed = JSON.parse(json); }
  catch { throw new TypeError("O ficheiro não contém JSON válido."); }
  if (!parsed || typeof parsed !== "object") throw new TypeError("Formato de histórico inválido.");
  const payload = parsed as Record<string, unknown>;
  if (payload.schema !== HISTORICAL_RESULTS_SCHEMA || !Array.isArray(payload.results)) {
    throw new TypeError("Versão ou estrutura do histórico não suportada.");
  }
  return mergeHistoricalResults(storage, payload.results);
}
