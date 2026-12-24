import type { PublicPicks } from "./day-picks";
import type { EloFile } from "./elo";
import type { EvidenceSummary } from "./evidence";
import type { Learning } from "./learning";
import type { TeamProfile } from "./team-profile";
import type { HistoricalMatchResult } from "./team-strength";
import { timeoutSignal } from "./timeout-signal";

async function get<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(`/api/dados/${path}`, { signal: timeoutSignal(12_000) });
    return response.ok ? await response.json() as T : null;
  } catch {
    return null;
  }
}

let summary: Promise<EvidenceSummary | null> | null = null;
export function fetchEvidenceSummary(): Promise<EvidenceSummary | null> {
  summary ??= get<{ resumo: EvidenceSummary | null }>("resumo").then((r) => {
    if (!r?.resumo) summary = null;
    return r?.resumo ?? null;
  });
  return summary;
}

let learning: Promise<Learning | null> | null = null;
export function fetchLearning(): Promise<Learning | null> {
  learning ??= get<{ aprendizagem: Learning | null }>("aprendizagem").then((r) => {
    if (!r?.aprendizagem) learning = null;
    return r?.aprendizagem ?? null;
  });
  return learning;
}

let picks: Promise<PublicPicks | null> | null = null;
export function fetchPublicPicks(): Promise<PublicPicks | null> {
  picks ??= get<{ escolhas: PublicPicks | null }>("escolhas").then((r) => {
    if (!Array.isArray(r?.escolhas?.escolhas)) picks = null;
    return picks ? r!.escolhas : null;
  });
  return picks;
}

let elo: Promise<EloFile | null> | null = null;
export function fetchElo(): Promise<EloFile | null> {
  elo ??= get<{ elo: EloFile | null }>("elo").then((r) => {
    if (!r?.elo) elo = null;
    return r?.elo ?? null;
  });
  return elo;
}

const profiles = new Map<string, Promise<Record<string, TeamProfile>>>();
export function fetchTeamProfiles(homeId: string, awayId: string): Promise<Record<string, TeamProfile>> {
  const key = `${homeId},${awayId}`;
  const known = profiles.get(key);
  if (known) return known;
  const task = get<{ equipas: Record<string, TeamProfile> }>(`equipas?ids=${key}`).then((r) => {
    if (!r) profiles.delete(key);
    return r?.equipas ?? {};
  });
  profiles.set(key, task);
  return task;
}

export const fetchLeagueHistory = async (leagueId: string): Promise<HistoricalMatchResult[]> =>
  (await get<{ jogos: HistoricalMatchResult[] }>(`historico?liga=${encodeURIComponent(leagueId)}`))?.jogos ?? [];
