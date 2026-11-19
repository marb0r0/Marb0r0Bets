/** Fiabilidade histórica por família de agente (feedback → pesos do consenso v2) */

import { reliabilityFromScore } from "./agent-quality.ts";
import { buildHoldoutFamilyReliability } from "./agent-evolution.ts";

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

function saveFamilyStats(storage: SimpleStorage, map: Record<string, FamilyStat>): void {
  storage.setItem(AGENT_FAMILY_STATS_KEY, JSON.stringify(map));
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

/** Prefere holdout temporal (tips antigas); fallback para stats acumuladas. */
export function buildFamilyReliabilityMap(storage: SimpleStorage): Record<string, number> {
  try {
    const holdout = buildHoldoutFamilyReliability(storage, { holdoutDays: 14 });
    if (Object.keys(holdout).length >= 1) {
      // Mistura holdout (70%) com acumulado (30%) quando ambos existem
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
  } catch {
    /* fallback */
  }
  const stats = loadFamilyStats(storage);
  const map: Record<string, number> = {};
  for (const [fam, s] of Object.entries(stats)) {
    const accuracy = s.observations > 0 ? s.hits / s.observations : null;
    const brier = s.observations > 0 ? s.brierSum / s.observations : null;
    map[fam] = reliabilityFromScore({
      observations: s.observations,
      accuracy,
      brier,
    });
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
