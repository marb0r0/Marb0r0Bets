/** Fiabilidade histórica por família de agente (feedback → pesos do consenso v2) */

import { reliabilityFromScore } from "./agent-quality.ts";
import { loadTipJournal } from "./tip-journal.ts";

export const AGENT_FAMILY_STATS_KEY = "marb0ro-bets:agent-family-stats:v1";

export type FamilyStat = {
  family: string;
  observations: number;
  hits: number;
  brierSum: number;
  updatedAt: string;
};

export interface SimpleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function loadFamilyStats(storage: SimpleStorage): Record<string, FamilyStat> {
  try {
    const parsed = JSON.parse(storage.getItem(AGENT_FAMILY_STATS_KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, FamilyStat> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, Partial<FamilyStat>>)) {
      if (!v || typeof v !== "object") continue;
      out[k.toLowerCase()] = {
        family: k.toLowerCase(),
        observations: Number(v.observations) || 0,
        hits: Number(v.hits) || 0,
        brierSum: Number(v.brierSum) || 0,
        updatedAt: typeof v.updatedAt === "string" ? v.updatedAt : new Date().toISOString(),
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function saveFamilyStats(storage: SimpleStorage, map: Record<string, FamilyStat>): void {
  try {
    storage.setItem(AGENT_FAMILY_STATS_KEY, JSON.stringify(map));
  } catch {
    // storage unavailable
  }
}

export function mergeFamilyStats(
  local: Record<string, FamilyStat>,
  remote: unknown
): Record<string, FamilyStat> {
  if (!remote || typeof remote !== "object" || Array.isArray(remote)) return local;
  const merged: Record<string, FamilyStat> = { ...local };
  for (const [rawKey, rawVal] of Object.entries(remote as Record<string, unknown>)) {
    if (!rawVal || typeof rawVal !== "object" || Array.isArray(rawVal)) continue;
    const val = rawVal as Partial<FamilyStat>;
    const key = rawKey.toLowerCase();
    const candidate: FamilyStat = {
      family: key,
      observations: Math.max(0, Number(val.observations) || 0),
      hits: Math.max(0, Number(val.hits) || 0),
      brierSum: Math.max(0, Number(val.brierSum) || 0),
      updatedAt: typeof val.updatedAt === "string" ? val.updatedAt : new Date(0).toISOString(),
    };
    const prev = merged[key];
    if (!prev) {
      merged[key] = candidate;
      continue;
    }
    const candTime = Date.parse(candidate.updatedAt);
    const prevTime = Date.parse(prev.updatedAt);
    if (
      candidate.observations > prev.observations ||
      (candidate.observations === prev.observations &&
        Number.isFinite(candTime) &&
        (!Number.isFinite(prevTime) || candTime > prevTime))
    ) {
      merged[key] = candidate;
    }
  }
  return merged;
}

export function recordFamilyOutcome(
  storage: SimpleStorage,
  family: string,
  correct: boolean,
  confidence = 0.7
): FamilyStat {
  const key = (family || "geral").toLowerCase();
  const map = loadFamilyStats(storage);
  const prev = map[key] ?? {
    family: key,
    observations: 0,
    hits: 0,
    brierSum: 0,
    updatedAt: new Date().toISOString(),
  };
  const p = Math.max(0.01, Math.min(0.99, confidence));
  const y = correct ? 1 : 0;
  const next: FamilyStat = {
    family: key,
    observations: prev.observations + 1,
    hits: prev.hits + (correct ? 1 : 0),
    brierSum: prev.brierSum + (p - y) ** 2,
    updatedAt: new Date().toISOString(),
  };
  map[key] = next;
  saveFamilyStats(storage, map);
  return next;
}

/** Holdout: pesos só com tips capturadas há mais de 14 dias. */
function holdoutReliability(storage: SimpleStorage, holdoutDays = 14): Record<string, number> {
  const cutoff = Date.now() - holdoutDays * 86400_000;
  const journal = loadTipJournal(storage);
  const byFam: Record<string, { n: number; hits: number; brier: number }> = {};
  for (const tip of journal) {
    if (tip.outcome !== "won" && tip.outcome !== "lost") continue;
    const t = Date.parse(tip.capturedAt);
    if (!Number.isFinite(t) || t > cutoff) continue;
    const fams = tip.agentFamilies?.length ? tip.agentFamilies : ["geral"];
    const y = tip.outcome === "won" ? 1 : 0;
    const p = Math.max(0.01, Math.min(0.99, tip.probability));
    for (const f of fams) {
      const k = f.toLowerCase();
      const prev = byFam[k] ?? { n: 0, hits: 0, brier: 0 };
      prev.n += 1;
      prev.hits += y;
      prev.brier += (p - y) ** 2;
      byFam[k] = prev;
    }
  }
  const map: Record<string, number> = {};
  for (const [fam, s] of Object.entries(byFam)) {
    map[fam] = reliabilityFromScore({
      observations: s.n,
      accuracy: s.n ? s.hits / s.n : null,
      brier: s.n ? s.brier / s.n : null,
    });
  }
  return map;
}

export function buildFamilyReliabilityMap(storage: SimpleStorage): Record<string, number> {
  const holdout = holdoutReliability(storage, 14);
  const stats = loadFamilyStats(storage);
  const map: Record<string, number> = { ...holdout };
  for (const [fam, s] of Object.entries(stats)) {
    const acc = reliabilityFromScore({
      observations: s.observations,
      accuracy: s.observations > 0 ? s.hits / s.observations : null,
      brier: s.observations > 0 ? s.brierSum / s.observations : null,
    });
    map[fam] = holdout[fam] !== undefined ? 0.7 * holdout[fam] + 0.3 * acc : acc;
  }
  return map;
}

export function recordTipFamiliesOutcome(
  storage: SimpleStorage,
  families: string[] | undefined,
  correct: boolean,
  confidence = 0.7
): void {
  const list = families && families.length ? families : ["geral"];
  for (const f of list) recordFamilyOutcome(storage, f, correct, confidence);
}
