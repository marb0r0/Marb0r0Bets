import type { SpecialFile } from "./especiais";
import type { ClubEloFile } from "./club-elo.ts";
import type { CouncilFile } from "./conselho.ts";
import type { SeasonFile } from "./epoca.ts";
import type { MarketFile } from "./market-strength.ts";
import type { PublicPicks } from "./day-picks.ts";
import type { EloFile } from "./elo.ts";
import type { EvidenceSummary } from "./evidence.ts";
import type { DayBets } from "./apostas-dia.ts";
import type { ArchiveMonth } from "./arquivo.ts";
import type { Evolution } from "./evolucao.ts";
import type { LiveMeasure } from "./vivo-medida.ts";
import type { LiveFile } from "./conversa.ts";
import type { CountFile } from "./contagem.ts";
import type { MultiFile } from "./multiplas.ts";
import type { PlacesFile } from "./lugares.ts";
import type { PublicSportPicks } from "./escolhas-modalidades.ts";
import type { PointsFile } from "./pontos.ts";
import type { Learning } from "./learning.ts";
import { readSeen, rewritten, SEAL_SEEN_KEY, type SealHead } from "./selo.ts";
import type { TeamProfile } from "./team-profile.ts";
import type { HistoricalMatchResult } from "./team-strength.ts";
import { timeoutSignal } from "./timeout-signal.ts";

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

export type SealStatus = { selo: SealHead; refeito: boolean };
let seal: Promise<SealStatus | null> | null = null;
/** Estado do selo. Este aparelho guarda o último que viu: se esse bloco mudar, alguém refez a corrente. */
export function fetchSeal(): Promise<SealStatus | null> {
  seal ??= (async () => {
    const seen = readSeen(window.localStorage);
    const reply = await get<{ selo: SealHead | null; visto: string | null }>(`selo${seen ? `?n=${seen.n}` : ""}`);
    if (!reply?.selo || !Array.isArray(reply.selo.alterados)) { seal = null; return null; }
    const refeito = rewritten(seen, reply.visto, reply.selo.n);
    if (!refeito && (!seen || reply.selo.n > seen.n)) {
      try { window.localStorage.setItem(SEAL_SEEN_KEY, JSON.stringify({ n: reply.selo.n, selo: reply.selo.selo })); } catch { /* sem espaço: fica só a conferência do servidor */ }
    }
    return { selo: reply.selo, refeito };
  })();
  return seal;
}

let multis: Promise<MultiFile | null> | null = null, multisAt = 0;
/** As múltiplas já fechadas, dos últimos dois meses. As de agora vêm com a conversa. */
export function fetchMultis(): Promise<MultiFile | null> {
  if (Date.now() - multisAt > 10 * 60_000) multis = null;
  if (!multis) { multisAt = Date.now(); multis = get<{ multiplas: MultiFile | null }>("multiplas").then((r) => { if (!r?.multiplas) multis = null; return r?.multiplas ?? null; }); }
  return multis;
}
let clubs: Promise<ClubEloFile | null> | null = null;
export function fetchClubs(): Promise<ClubEloFile | null> {
  clubs ??= get<{ clubes: ClubEloFile | null }>("clubes").then((r) => { if (!r?.clubes?.clubes) clubs = null; return r?.clubes?.clubes ? r.clubes : null; });
  return clubs;
}
let council: Promise<CouncilFile | null> | null = null;
export function fetchCouncil(): Promise<CouncilFile | null> {
  council ??= get<{ conselho: CouncilFile | null }>("conselho").then((r) => { if (!r?.conselho?.grupos) council = null; return r?.conselho?.grupos ? r.conselho : null; });
  return council;
}
export type MarketSummary = Pick<MarketFile, "em" | "odds" | "grupos">;
let market: Promise<MarketSummary | null> | null = null;
export function fetchMarket(): Promise<MarketSummary | null> {
  market ??= get<{ mercado: MarketSummary | null }>("mercado").then((r) => { if (!r?.mercado?.grupos) market = null; return r?.mercado?.grupos ? r.mercado : null; });
  return market;
}
let season: Promise<SeasonFile | null> | null = null;
export function fetchSeason(): Promise<SeasonFile | null> {
  season ??= get<{ epoca: SeasonFile | null }>("epoca").then((r) => { if (!r?.epoca?.ligas) season = null; return r?.epoca?.ligas ? r.epoca : null; });
  return season;
}

let elo: Promise<EloFile | null> | null = null;
export function fetchElo(): Promise<EloFile | null> {
  elo ??= get<{ elo: EloFile | null }>("elo").then((r) => {
    if (!r?.elo) elo = null;
    return r?.elo ?? null;
  });
  return elo;
}

let points: Promise<PointsFile | null> | null = null;
export function fetchPoints(): Promise<PointsFile | null> {
  points ??= get<{ pontos: PointsFile | null }>("pontos").then((r) => {
    if (!r?.pontos) points = null;
    return r?.pontos ?? null;
  });
  return points;
}
/** Guarda a resposta uns minutos: a app fica aberta horas e estes registos mudam ao longo do dia. */
function kept<T>(load: () => Promise<T | null>, ms = 4 * 60_000): () => Promise<T | null> {
  let task: Promise<T | null> | null = null, until = 0;
  return () => {
    if (!task || Date.now() > until) {
      const own = load().then((value) => { if (value === null && task === own) task = null; return value; });
      task = own; until = Date.now() + ms;
    }
    return task;
  };
}
export const fetchPublicPicks = kept<PublicPicks>(() => get<{ escolhas: PublicPicks | null }>("escolhas").then((r) => (Array.isArray(r?.escolhas?.escolhas) ? r.escolhas : null)), 2 * 60_000);
export const fetchPlaces = kept<PlacesFile>(() => get<{ lugares: PlacesFile | null }>("lugares").then((r) => r?.lugares ?? null), 15 * 60_000);
export const fetchSportPicks = kept<PublicSportPicks>(() => get<{ escolhas: PublicSportPicks | null }>("escolhas-modalidades").then((r) => (Array.isArray(r?.escolhas?.escolhas) ? r.escolhas : null)));
export const fetchSpecials = kept<SpecialFile>(() => get<{ especiais: SpecialFile | null }>("especiais").then((r) => (Array.isArray(r?.especiais?.escolhas) ? r.especiais : null)), 50_000);
export const fetchDayBets = kept<DayBets>(() => get<{ apostas: DayBets | null }>("apostas-dia").then((r) => r?.apostas ?? null));
export const fetchArchiveMonths = kept<string[]>(() => get<{ meses: string[] }>("arquivo").then((r) => (Array.isArray(r?.meses) ? r.meses : null)));
export const fetchArchive = (month: string) => get<{ arquivo: ArchiveMonth | null }>(`arquivo?mes=${month}`).then((r) => r?.arquivo ?? null);
export const fetchEvolution = kept<Evolution>(() => get<{ evolucao: Evolution | null }>("evolucao").then((r) => r?.evolucao ?? null));
export const fetchCounts = kept<CountFile>(() => get<{ contagem: CountFile | null }>("contagem").then((r) => r?.contagem ?? null), 2 * 60_000);

export const fetchLiveMeasure = kept<LiveMeasure>(() => get<{ medida: LiveMeasure | null }>("vivo-medida").then((r) => r?.medida ?? null), 30 * 60_000);
export const fetchLiveFile = kept<LiveFile>(() => get<{ vivo: LiveFile | null }>("vivo").then((r) => (Array.isArray(r?.vivo?.apostas) ? r.vivo : null)), 2 * 60_000);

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
