/** Leitura do ramo público `dados`, criado pela recolha gratuita. Não usa a base de dados. */
import { isNbaLive, type NbaLive } from "../src/lib/conversa-nba.ts";
import { isPaceModel, type PaceModel } from "../src/lib/conversa-cantos.ts";
import type { SpecialFile } from "../src/lib/especiais.ts";
import { createHash } from "node:crypto";
import { unpackHistory, type HistoryRow } from "../src/lib/espn-month.ts";
import type { FinalsFile } from "../src/lib/ao-vivo.ts";
import { setClubElo, type ClubEloFile } from "../src/lib/club-elo.ts";
import { setCouncil, type CouncilFile, type CouncilStates } from "../src/lib/conselho.ts";
import { setMarketRatings, type MarketFile } from "../src/lib/market-strength.ts";
import type { PublicPicks } from "../src/lib/day-picks.ts";
import type { AbsenceWeight } from "../src/lib/baixas.ts";
import type { SeasonFile } from "../src/lib/epoca.ts";
import type { EloFile } from "../src/lib/elo.ts";
import type { EvidenceSummary } from "../src/lib/evidence.ts";
import type { Learning } from "../src/lib/learning.ts";
import { OPEN_LEAGUE_IDS, type OpenFile } from "../src/lib/open-leagues.ts";
import { COLLECTED_LEAGUE_IDS, PRIORITY_LEAGUE_IDS } from "../src/lib/priority-leagues.ts";
import { checkSeals, type SealBlock, type SealHead } from "../src/lib/selo.ts";
import type { PointsFile } from "../src/lib/pontos.ts";
import { groupOfLeague, leaguesOf } from "../src/lib/ligas-modalidades.ts";
import type { DayBets } from "../src/lib/apostas-dia.ts";
import type { ArchiveIndex, ArchiveMonth } from "../src/lib/arquivo.ts";
import type { Evolution } from "../src/lib/evolucao.ts";
import type { PlacesFile } from "../src/lib/lugares.ts";
import type { LiveFile } from "../src/lib/conversa.ts";
import type { LiveMeasure } from "../src/lib/vivo-medida.ts";
import type { CountFile } from "../src/lib/contagem.ts";
import type { PublicSportPicks } from "../src/lib/escolhas-modalidades.ts";
import { isMulti, type MultiFile } from "../src/lib/multiplas.ts";
import type { AgentFile } from "../src/lib/agentes-aprender.ts";
import { VERIFIED } from "../src/lib/resultados-verificados.ts";
import { applyManual, isManual, manualMultis, mergeManual, type Manual, type ManualFile } from "../src/lib/resultado-manual.ts";
import { onGameDay } from "../src/lib/hora.ts";
import type { TeamProfile } from "../src/lib/team-profile.ts";
import type { HistoricalMatchResult } from "../src/lib/team-strength.ts";

const BASE = "https://raw.githubusercontent.com/marb0r0/Marb0r0Bets/dados";
const TTL_MS = 10 * 60_000, RETRY_MS = 60_000;
type Entry = { at: number; ok: boolean; value: unknown };
const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();

export function resetDadosForTests(): void { cache.clear(); inflight.clear(); manualKept = null; }

/** `null` quando o ficheiro ainda não existe ou o GitHub não responde; usa a última cópia boa se houver. */
async function readData<T>(name: string, fetcher: typeof fetch = fetch): Promise<T | null> {
  const entry = cache.get(name);
  if (entry && Date.now() - entry.at < (entry.ok ? TTL_MS : RETRY_MS)) return entry.value as T | null;
  const running = inflight.get(name);
  if (running) return running as Promise<T | null>;
  const task = (async () => {
    try {
      const ask = () => fetcher(`${BASE}/${name}`, { signal: AbortSignal.timeout(8000) });
      let response = await ask();
      if (response.status >= 500 || response.status === 429) {
        await new Promise((resolve) => setTimeout(resolve, 200 + Math.random() * 300));
        response = await ask();
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const value = await response.json() as T;
      cache.set(name, { at: Date.now(), ok: true, value });
      return value;
    } catch {
      const value = (entry?.value ?? null) as T | null;
      cache.set(name, { at: Date.now(), ok: false, value });
      return value;
    } finally {
      inflight.delete(name);
    }
  })();
  inflight.set(name, task);
  return task;
}

export const loadAgents = (fetcher?: typeof fetch) => readData<AgentFile>("agentes.json", fetcher);
export const loadLearning = (fetcher?: typeof fetch) => readData<Learning>("aprendizagem.json", fetcher);
export const loadOpenGames = (fetcher?: typeof fetch) => readData<OpenFile>("abertos/jogos.json", fetcher);
/** Resultados fechados pela fonte ao vivo antes de a principal os publicar. */
export const loadFinals = (fetcher?: typeof fetch) => readData<FinalsFile>("abertos/finais.json", fetcher);
type SportResult = [string, number, string, string, number, number];
/** Resultados do grupo de uma prova das outras modalidades, do mais antigo para o mais recente. */
export async function loadSportRows(league: string, fetcher?: typeof fetch): Promise<SportResult[] | null> {
  const parts = await Promise.all(leaguesOf(groupOfLeague(league)).map((l) => readData<SportResult[]>(`modalidades/${l.slug}.json`, fetcher)));
  const rows = parts.flatMap((part) => part ?? []);
  return rows.length ? (parts.length > 1 ? rows.sort((a, b) => a[1] - b[1]) : rows) : null;
}
export const loadPoints = (fetcher?: typeof fetch) => readData<PointsFile>("pontos.json", fetcher);
/** A recolha do GitHub também usa este ficheiro e corre sem pacotes: os controlos só se carregam no servidor. */
const recommendationsPaused = async (): Promise<boolean> => process.env.RECOMMENDATIONS_PAUSED === "1" || import("./acessos.ts").then((m) => m.recommendationsPaused()).catch(() => false);
export async function loadSportPicks(fetcher?: typeof fetch): Promise<PublicSportPicks | null> {
  const raw = await readData<PublicSportPicks>("escolhas-modalidades.json", fetcher);
  if (!Array.isArray(raw?.escolhas)) return null;
  const file = { ...raw, escolhas: onGameDay(applyManual(raw.escolhas, await loadManual(fetcher), true)) };
  return (await recommendationsPaused()) ? { ...file, escolhas: file.escolhas.filter((p) => p.won !== undefined) } : file;
}
/** Cantos, remates e números dos jogadores. */
export async function loadSpecials(fetcher?: typeof fetch): Promise<SpecialFile | null> {
  const raw = await readData<SpecialFile>("especiais.json", fetcher);
  if (!Array.isArray(raw?.escolhas)) return null;
  const file = { ...raw, escolhas: onGameDay(applyManual(raw.escolhas, await loadManual(fetcher))) };
  return (await recommendationsPaused()) ? { ...file, escolhas: file.escolhas.filter((p) => p.won !== undefined) } : file;
}
/** Ritmo dos cantos e remates dentro do jogo, para as contas ao minuto. */
export const loadPace = async (fetcher?: typeof fetch): Promise<PaceModel | null> => { const file = await readData<unknown>("ritmo.json", fetcher); return isPaceModel(file) ? file : null; };
/** O que se espera dos jogadores da NBA, para as contas nas pausas do jogo. */
export const loadNbaLive = async (sport: "nba" | "nhl", fetcher?: typeof fetch): Promise<NbaLive | null> => { const file = await readData<unknown>(`${sport}-vivo.json`, fetcher); return isNbaLive(file) ? file : null; };
export const loadDayBets = (fetcher?: typeof fetch) => readData<DayBets>("apostas-dia.json", fetcher);
export const loadArchiveIndex = (fetcher?: typeof fetch) => readData<ArchiveIndex>("arquivo/indice.json", fetcher);
export const loadArchiveMonth = async (month: string, fetcher?: typeof fetch): Promise<ArchiveMonth | null> => {
  const file = /^20\d{2}-(0[1-9]|1[0-2])$/.test(month) ? await readData<ArchiveMonth>(`arquivo/${month}.json`, fetcher) : null;
  return file ? { ...file, ...(Array.isArray(file.modalidades) ? { modalidades: onGameDay(file.modalidades) } : {}), ...(Array.isArray(file.vivo) ? { vivo: onGameDay(file.vivo) } : {}) } : null;
};
export const loadEvolution = (fetcher?: typeof fetch) => readData<Evolution>("evolucao.json", fetcher);
export const loadPlaces = (fetcher?: typeof fetch) => readData<PlacesFile>("lugares.json", fetcher);
export const loadCounts = (fetcher?: typeof fetch) => readData<CountFile>("contagem.json", fetcher);
/** Apostas ao vivo já guardadas pela recolha. */
export const loadLiveTest = (fetcher?: typeof fetch) => readData<LiveFile>("vivo-teste.json", fetcher);
export async function loadMultis(fetcher?: typeof fetch): Promise<MultiFile | null> {
  const file = await readData<MultiFile>("multiplas.json", fetcher);
  return Array.isArray(file?.lista) ? { ...file, lista: manualMultis(file.lista.filter(isMulti), await loadManual(fetcher), Date.now()) } : null;
}
export async function loadLiveTips(fetcher?: typeof fetch): Promise<LiveFile | null> {
  const file = await readData<LiveFile>("vivo.json", fetcher);
  return Array.isArray(file?.apostas) ? { ...file, apostas: onGameDay(applyManual(file.apostas, await loadManual(fetcher))) } : file;
}
/** O acerto das apostas ao vivo em cada altura do jogo, medido em jogos acabados. */
export const loadLiveMeasure = (fetcher?: typeof fetch) => readData<LiveMeasure>("vivo-medida.json", fetcher);
export const loadCouncil = (fetcher?: typeof fetch) => readData<CouncilFile>("conselho.json", fetcher);
export const loadMarket = (fetcher?: typeof fetch) => readData<MarketFile>("mercado.json", fetcher);
/** Carrega o Elo de clubes, as odds dos jogos anteriores e o conselho para os jogos lidos a seguir. Sem eles a previsão fica com o modelo base. */
export async function primeClubElo(fetcher?: typeof fetch): Promise<void> {
  const [clubs, council, states, market] = await Promise.all([readData<ClubEloFile>("clubes.json", fetcher), loadCouncil(fetcher), readData<CouncilStates>("conselho-equipas.json", fetcher), loadMarket(fetcher)]);
  setClubElo(clubs);
  setCouncil(council, states);
  setMarketRatings(market);
}
/** Os resultados postos à mão ou de outra fonte: os já guardados e os que ainda só estão na memória do servidor. */
let manualKept: { at: number; list: Manual[] } | null = null;
export async function loadManual(fetcher?: typeof fetch): Promise<Manual[]> {
  if (manualKept && Date.now() - manualKept.at < 20_000) return manualKept.list;
  const [file, own] = await Promise.all([readData<ManualFile>("manuais.json", fetcher).catch(() => null), import("./memoria.ts").then((m) => m.sharedStore("resultados-v1").get<Manual[]>("lista")).catch(() => null)]);
  const list = mergeManual(VERIFIED, (Array.isArray(file?.lista) ? file.lista : []).filter(isManual), (Array.isArray(own) ? own : []).filter(isManual));
  manualKept = { at: Date.now(), list };
  return list;
}
export const forgetManual = (): void => { manualKept = null; };
export async function loadPublicPicks(fetcher?: typeof fetch): Promise<PublicPicks | null> {
  const raw = await readData<PublicPicks>("escolhas.json", fetcher);
  if (!Array.isArray(raw?.escolhas)) return null;
  const manual = await loadManual(fetcher), file = manual.length ? { ...raw, escolhas: applyManual(raw.escolhas, manual, true), ...(raw.destaques ? { destaques: applyManual(raw.destaques, manual, true) } : {}) } : raw;
  // Travão do administrador: esconde o que está por jogar e mantém os resultados à vista.
  return (await recommendationsPaused()) ? { ...file, pausa: true, escolhas: file.escolhas.filter((p) => p.won !== undefined), ...(file.destaques ? { destaques: file.destaques.filter((p) => p.won !== undefined) } : {}) } : file;
}
/** Os registos são conferidos em cada recolha; aqui volta a conferir-se a corrente dos últimos meses. */
const SEAL_MONTHS = 3;
export async function loadSeal(seen: number | null, fetcher?: typeof fetch): Promise<{ selo: SealHead; visto: string | null } | null> {
  const head = await readData<SealHead>("selo.json", fetcher);
  if (!head || !Array.isArray(head.meses) || !Array.isArray(head.alterados)) return null;
  const months = head.meses.filter((m) => /^\d{4}-\d{2}$/.test(m)).slice(-SEAL_MONTHS);
  const blocks = (await Promise.all(months.map((m) => readData<SealBlock[]>(`selos/${m}.json`, fetcher)))).flatMap((list) => (Array.isArray(list) ? list : []));
  const visto = blocks.find((b) => b.n === seen)?.selo ?? null;
  // Cópias de recolhas diferentes não se comparam: uma diferença de minutos parecia uma alteração.
  if (blocks.at(-1)?.selo !== head.selo) return { selo: head, visto };
  const broken = checkSeals((text) => createHash("sha256").update(text).digest("hex"), blocks, { livros: {}, escolhas: [] }).alterados.filter((k) => k.startsWith("bloco"));
  return { selo: { ...head, alterados: [...new Set([...head.alterados, ...broken])] }, visto };
}
export const loadClubs = (fetcher?: typeof fetch) => readData<ClubEloFile>("clubes.json", fetcher);
export const loadSeason = (fetcher?: typeof fetch) => readData<SeasonFile>("epoca.json", fetcher);
export const loadElo = (fetcher?: typeof fetch) => readData<EloFile>("elo.json", fetcher);
export const loadAbsenceWeight = (fetcher?: typeof fetch) => readData<AbsenceWeight>("baixas.json", fetcher);
export const loadSummary = (fetcher?: typeof fetch) => readData<EvidenceSummary>("resumo.json", fetcher);

export async function loadProfiles(ids: string[], fetcher?: typeof fetch): Promise<Record<string, TeamProfile>> {
  const all = await readData<Record<string, TeamProfile>>("equipas.json", fetcher);
  return Object.fromEntries(ids.flatMap((id) => (all && Object.hasOwn(all, id) ? [[id, all[id]]] : [])));
}

export async function loadLeagueHistory(league: string, fetcher?: typeof fetch): Promise<HistoricalMatchResult[]> {
  if (!COLLECTED_LEAGUE_IDS.includes(league) && !OPEN_LEAGUE_IDS.has(league)) return [];
  const rows = await readData<HistoryRow[]>(`historico/${league}.json`, fetcher);
  return Array.isArray(rows) ? unpackHistory(league, rows) : [];
}

export const loadAllHistory = async (fetcher?: typeof fetch): Promise<HistoricalMatchResult[]> =>
  (await Promise.all(PRIORITY_LEAGUE_IDS.map((league) => loadLeagueHistory(league, fetcher)))).flat();
