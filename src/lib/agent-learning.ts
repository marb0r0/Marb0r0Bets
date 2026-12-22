import type { ForecastRecord } from "../types.ts";
import { buildFamilyReliabilityMap } from "./agent-family-stats.ts";
import { applyTemperatureScaling, fitTemperatureScaling } from "./evolution-agents.ts";
import type { MatchDetail, MatchView } from "./football.ts";
import { resolveLiveMarketOutcome, resolveLiveMinuteWindow } from "./live-ledger.ts";
import { evaluatePropMarketOutcome } from "./props-markets.ts";

export const AGENT_AUDIT_LEDGER_KEY = "marb0ro-bets:agent-audit-ledger:v1";
export const AGENT_LEARNING_STATE_KEY = "marb0ro-bets:agent-learning-state:v1";

/** Shrinkage constant k in n/(n+k) for per-agent learned weights. */
export const AGENT_WEIGHT_SHRINK_K = 30;
/** Minimum resolved votes before an agent can be labelled "penalizado"/"reforçado". */
export const AGENT_STATUS_MIN_RESOLVED = 20;
/** Quarantine: this many resolved votes with Brier at/above the threshold retires the agent. */
export const AGENT_QUARANTINE_MIN_RESOLVED = 40;
export const AGENT_QUARANTINE_BRIER = 0.28;
export const AGENT_QUARANTINE_WEIGHT = 0.1;

export type AgentVoteSnapshot = {
  id: string;
  agent: string;
  family: string;
  vote: "1" | "X" | "2" | "neutro";
  confidence: number;
  status: "executed" | "waiting" | "blocked";
};

export type AgentErrorCause =
  | "sobreconfianca"
  | "divergencia_mercado"
  | "disciplina_cartao"
  | "baixas_lesoes"
  | "variancia_minima"
  | "ritmo_live"
  | "amostra_curta"
  | "erro_direcional";

export type AgentMarketForecastSnapshot = {
  specialist: string;
  group: string;
  market: string;
  probability: number;
  /** null means the final feed could not resolve this market objectively. */
  outcome?: boolean | null;
};

export type MarketSpecialistPerformanceStat = {
  key: string;
  specialist: string;
  league: string;
  market: string;
  phase: "pre" | "live";
  resolved: number;
  wins: number;
  hitRate: number;
  avgProbability: number;
  brier: number;
  learnedWeight: number;
  status: "provisória" | "validada" | "degradada";
};

export type DailyAgentPredictionRecord = {
  id: string;
  date: string; // YYYY-MM-DD (Europe/Lisbon)
  phase: "pre" | "live";
  matchId: string;
  match: string;
  league: string;
  leagueId: string;
  kickoff: string;
  capturedAt: string;
  minute?: number;
  minuteWindow?: string;
  scoreAtForecast?: { home: number; away: number };
  market: string;
  selection: string;
  category: string;
  probability: number;
  rawProbability?: number;
  fairMarketProb?: number | null;
  odds?: number | null;
  action: "apostar" | "apoio_principal" | "observar" | "nao_apostar" | "live_estudo";
  reliabilityScore: number;
  votes: AgentVoteSnapshot[];
  specialistForecasts?: AgentMarketForecastSnapshot[];
  contextFlags?: {
    injuryDiff?: number;
    marketGapWarning?: boolean;
    steamAgainst?: boolean;
    shortSample?: boolean;
    paceLabel?: string;
    paceRatio?: number;
    redCardAtCapture?: boolean;
    liveRedCardDuringMatch?: boolean;
  };
  status: "pending" | "won" | "lost" | "void";
  actualOutcome?: "1" | "X" | "2";
  finalScore?: { home: number; away: number };
  settledAt?: string;
  rootCause?: AgentErrorCause;
  rootCauseLabel?: string;
  lessonNote?: string;
  weightDeltasApplied?: string[];
  /** Fase 1 (imutabilidade): versão e ciclo de vida do snapshot pré-jogo. */
  snapshotVersion?: number;
  snapshotStage?: "initial" | "update" | "final_pre";
  previousSnapshotId?: string | null;
  isLatestSnapshot?: boolean;
};

export type AgentPerformanceStat = {
  key: string; // `${phase}:${agentId}`
  id: string;
  agent: string;
  family: string;
  phase: "pre" | "live";
  resolved: number;
  wins: number;
  losses: number;
  hitRate: number;
  avgConfidence: number;
  brier: number;
  calibrationGapPp: number;
  learnedWeight: number;
  status: "reforçado" | "neutro" | "penalizado";
};

export type LeagueMarketBiasStat = {
  key: string; // `${league}|${market}`
  league: string;
  market: string;
  resolved: number;
  wins: number;
  actualHitRate: number;
  expectedHitRate: number;
  calibrationGapPp: number;
  brier: number;
  probMultiplier: number;
  status: "normal" | "sobreconfiante" | "subavaliado";
};

export type LiveCategoryBiasStat = {
  category: string;
  resolved: number;
  wins: number;
  actualHitRate: number;
  expectedHitRate: number;
  brier: number;
  scoreAdjustment: number;
  probMultiplier: number;
  status: "normal" | "penalizado" | "reforçado";
};

export type AgentLearningState = {
  updatedAt: string;
  settledCount: number;
  preSettledCount: number;
  liveSettledCount: number;
  temperature: number;
  temperatureActive: boolean;
  temperatureImprovement: number;
  recentWindowHitRate: number | null;
  recentWindowBrier: number | null;
  baselineBrier: number | null;
  recentDeltaBrier: number | null;
  lastLesson: string | null;
  agentStats: Record<string, AgentPerformanceStat>;
  agentWeightsPre: Record<string, number>;
  agentWeightsLive: Record<string, number>;
  familyWeightsPre: Record<string, number>;
  familyWeightsLive: Record<string, number>;
  leagueMarketBias: Record<string, LeagueMarketBiasStat>;
  liveCategoryBias: Record<string, LiveCategoryBiasStat>;
  marketSpecialistStats: Record<string, MarketSpecialistPerformanceStat>;
};

export type DailyAgentReport = {
  date: string;
  dateLabel: string;
  total: number;
  settled: number;
  pending: number;
  voided: number;
  won: number;
  lost: number;
  preWon: number;
  preLost: number;
  prePending: number;
  liveWon: number;
  liveLost: number;
  livePending: number;
  hitRate: number | null;
  avgProb: number | null;
  brier: number | null;
  calibrationGapPp: number | null;
  simulatedProfitUnits: number | null;
  pricedCount: number;
  topErrorCause: string | null;
  lessonsSummary: string[];
  wonItems: DailyAgentPredictionRecord[];
  lostItems: DailyAgentPredictionRecord[];
  pendingItems: DailyAgentPredictionRecord[];
};

function isValidSpecialistForecast(item: AgentMarketForecastSnapshot): boolean {
  return Boolean(
    item &&
      typeof item.specialist === "string" &&
      item.specialist.trim().length > 0 &&
      typeof item.group === "string" &&
      item.group.trim().length > 0 &&
      typeof item.market === "string" &&
      item.market.trim().length > 0 &&
      typeof item.probability === "number" &&
      Number.isFinite(item.probability) &&
      item.probability >= 0 &&
      item.probability <= 1
  );
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function toLisbonDateKey(isoOrDate: string | Date): string {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Lisbon",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(d);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const day = parts.find((p) => p.type === "day")?.value;
    if (y && m && day) return `${y}-${m}-${day}`;
  } catch {
    // fallback below
  }
  return d.toISOString().slice(0, 10);
}

export function formatLisbonDateLabel(dateKey: string): string {
  const today = toLisbonDateKey(new Date());
  const yesterday = toLisbonDateKey(new Date(Date.now() - 86_400_000));
  const parsed = new Date(`${dateKey}T12:00:00Z`);
  const formatted = Number.isNaN(parsed.getTime())
    ? dateKey
    : parsed.toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon",
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
  if (dateKey === today) return `Hoje · ${formatted}`;
  if (dateKey === yesterday) return `Ontem · ${formatted}`;
  return formatted;
}

export function emptyAgentLearningState(): AgentLearningState {
  return {
    updatedAt: new Date(0).toISOString(),
    settledCount: 0,
    preSettledCount: 0,
    liveSettledCount: 0,
    temperature: 1,
    temperatureActive: false,
    temperatureImprovement: 0,
    recentWindowHitRate: null,
    recentWindowBrier: null,
    baselineBrier: null,
    recentDeltaBrier: null,
    lastLesson: null,
    agentStats: {},
    agentWeightsPre: {},
    agentWeightsLive: {},
    familyWeightsPre: {},
    familyWeightsLive: {},
    leagueMarketBias: {},
    liveCategoryBias: {},
    marketSpecialistStats: {},
  };
}

export function loadAgentAuditLedger(storage: Storage): DailyAgentPredictionRecord[] {
  try {
    const raw = storage.getItem(AGENT_AUDIT_LEDGER_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter(
          (x): x is DailyAgentPredictionRecord =>
            Boolean(
              x &&
                typeof x.id === "string" &&
                typeof x.date === "string" &&
                typeof x.matchId === "string" &&
                typeof x.market === "string" &&
                typeof x.probability === "number" &&
                Number.isFinite(x.probability)
            )
        )
      : [];
  } catch {
    return [];
  }
}

export const AGENT_AUDIT_LEDGER_MAX_RECORDS = 4000;

export function saveAgentAuditLedger(
  storage: Storage,
  records: DailyAgentPredictionRecord[]
): void {
  try {
    storage.setItem(
      AGENT_AUDIT_LEDGER_KEY,
      JSON.stringify(records.slice(-AGENT_AUDIT_LEDGER_MAX_RECORDS))
    );
  } catch {
    // storage may be unavailable
  }
}

/**
 * Funde snapshots locais e do servidor preservando imutabilidade por ID:
 * nunca sobrescreve probabilidade, odds ou votos de um snapshot já criado.
 */
export function mergeImmutableAgentSnapshots(
  local: DailyAgentPredictionRecord[],
  remote: DailyAgentPredictionRecord[] | undefined | null,
  maxRecords = AGENT_AUDIT_LEDGER_MAX_RECORDS
): DailyAgentPredictionRecord[] {
  const byId = new Map<string, DailyAgentPredictionRecord>();
  const combined = [
    ...(Array.isArray(local) ? local : []),
    ...(Array.isArray(remote) ? remote : []),
  ];
  for (const rec of combined) {
    if (!rec || typeof rec.id !== "string") continue;
    const existing = byId.get(rec.id);
    if (!existing) {
      byId.set(rec.id, rec);
      continue;
    }
    // Só permite avançar estado de liquidação (pending -> won/lost/void), nunca alterar a previsão original
    if (existing.status === "pending" && rec.status !== "pending") {
      byId.set(rec.id, {
        ...existing,
        status: rec.status,
        actualOutcome: rec.actualOutcome,
        finalScore: rec.finalScore,
        settledAt: rec.settledAt,
        rootCause: rec.rootCause,
        rootCauseLabel: rec.rootCauseLabel,
        lessonNote: rec.lessonNote,
        weightDeltasApplied: rec.weightDeltasApplied,
        specialistForecasts: existing.specialistForecasts,
      });
    }
  }
  return [...byId.values()]
    .sort((a, b) => Date.parse(a.capturedAt) - Date.parse(b.capturedAt))
    .slice(-maxRecords);
}

/** Devolve apenas o snapshot pré-jogo mais recente por jogo (para relatórios sem dupla contagem). */
export function getLatestPreMatchSnapshots(
  records: DailyAgentPredictionRecord[]
): DailyAgentPredictionRecord[] {
  const latestByMatch = new Map<string, DailyAgentPredictionRecord>();
  const nonPre: DailyAgentPredictionRecord[] = [];
  for (const rec of records) {
    if (rec.phase !== "pre") {
      nonPre.push(rec);
      continue;
    }
    const prev = latestByMatch.get(rec.matchId);
    if (!prev) {
      latestByMatch.set(rec.matchId, rec);
      continue;
    }
    const prevVer = prev.snapshotVersion ?? 1;
    const curVer = rec.snapshotVersion ?? 1;
    if (
      curVer > prevVer ||
      (curVer === prevVer && Date.parse(rec.capturedAt) > Date.parse(prev.capturedAt))
    ) {
      latestByMatch.set(rec.matchId, rec);
    }
  }
  return [...latestByMatch.values(), ...nonPre];
}

export function loadAgentLearningState(storage: Storage): AgentLearningState {
  try {
    const raw = storage.getItem(AGENT_LEARNING_STATE_KEY);
    if (!raw) return emptyAgentLearningState();
    const parsed = JSON.parse(raw) as Partial<AgentLearningState>;
    if (!parsed || typeof parsed !== "object") return emptyAgentLearningState();
    return {
      ...emptyAgentLearningState(),
      ...parsed,
      agentStats: parsed.agentStats ?? {},
      agentWeightsPre: parsed.agentWeightsPre ?? {},
      agentWeightsLive: parsed.agentWeightsLive ?? {},
      familyWeightsPre: parsed.familyWeightsPre ?? {},
      familyWeightsLive: parsed.familyWeightsLive ?? {},
      leagueMarketBias: parsed.leagueMarketBias ?? {},
      liveCategoryBias: parsed.liveCategoryBias ?? {},
      marketSpecialistStats: parsed.marketSpecialistStats ?? {},
    };
  } catch {
    return emptyAgentLearningState();
  }
}

export function saveAgentLearningState(
  storage: Storage,
  state: AgentLearningState
): void {
  try {
    storage.setItem(AGENT_LEARNING_STATE_KEY, JSON.stringify(state));
  } catch {
    // storage may be unavailable
  }
}

export type PreMatchAgentCaptureInput = {
  match: MatchView;
  market: string;
  selection: string;
  probability: number;
  rawProbability?: number;
  fairMarketProb?: number | null;
  odds?: number | null;
  action: "apostar" | "apoio_principal" | "observar" | "nao_apostar";
  reliabilityScore: number;
  votes: AgentVoteSnapshot[];
  specialistForecasts?: AgentMarketForecastSnapshot[];
  contextFlags?: DailyAgentPredictionRecord["contextFlags"];
  capturedAt?: string;
};

function specialistForecastsChanged(
  previous: AgentMarketForecastSnapshot[] = [],
  next: AgentMarketForecastSnapshot[] = []
): boolean {
  if (previous.length !== next.length) return true;
  const keyOf = (item: AgentMarketForecastSnapshot) =>
    `${item.specialist}|${item.group}|${item.market}`;
  const previousByKey = new Map(previous.map((item) => [keyOf(item), item]));
  if (previousByKey.size !== next.length) return true;
  return next.some((item) => {
    const prior = previousByKey.get(keyOf(item));
    return !prior || Math.abs(prior.probability - item.probability) >= 0.005;
  });
}

export function upsertPreMatchAgentPrediction(
  current: DailyAgentPredictionRecord[],
  input: PreMatchAgentCaptureInput
): { records: DailyAgentPredictionRecord[]; changed: boolean } {
  const { match } = input;
  if (match.phase !== "pre") return { records: current, changed: false };
  if (!Number.isFinite(input.probability) || input.probability <= 0 || input.probability >= 1) {
    return { records: current, changed: false };
  }

  const capturedAt = input.capturedAt ?? new Date().toISOString();
  const capturedTs = Date.parse(capturedAt);
  const kickoffTs = Date.parse(match.kickoff);
  const minsToKickoff =
    Number.isFinite(kickoffTs) && Number.isFinite(capturedTs)
      ? (kickoffTs - capturedTs) / 60_000
      : null;

  // Procurar todos os snapshots pré-jogo anteriores deste mesmo jogo
  const matchSnapshots = current.filter((r) => r.phase === "pre" && r.matchId === match.id);
  const prev =
    matchSnapshots.length > 0
      ? matchSnapshots.reduce((best, r) => {
          const bv = best.snapshotVersion ?? 1;
          const rv = r.snapshotVersion ?? 1;
          if (rv > bv) return r;
          if (rv === bv && Date.parse(r.capturedAt) > Date.parse(best.capturedAt)) return r;
          return best;
        })
      : null;

  if (prev && prev.status !== "pending") {
    return { records: current, changed: false };
  }

  const nextVersion = prev ? (prev.snapshotVersion ?? 1) + 1 : 1;
  const stage: "initial" | "update" | "final_pre" =
    nextVersion === 1
      ? "initial"
      : minsToKickoff !== null && minsToKickoff <= 45 && minsToKickoff >= -5
        ? "final_pre"
        : "update";

  const id = nextVersion === 1 ? `pre:${match.id}` : `pre:${match.id}:v${nextVersion}`;
  const entry: DailyAgentPredictionRecord = {
    id,
    date: toLisbonDateKey(match.kickoff || capturedAt),
    phase: "pre",
    matchId: match.id,
    match: `${match.home} vs ${match.away}`,
    league: match.league,
    leagueId: match.leagueId,
    kickoff: match.kickoff,
    capturedAt,
    market: input.market,
    selection: input.selection,
    category: "Resultado 1X2",
    probability: Number(input.probability.toFixed(4)),
    rawProbability:
      input.rawProbability !== undefined ? Number(input.rawProbability.toFixed(4)) : undefined,
    fairMarketProb:
      input.fairMarketProb !== undefined && input.fairMarketProb !== null
        ? Number(input.fairMarketProb.toFixed(4))
        : null,
    odds: input.odds ?? null,
    action: input.action,
    reliabilityScore: Math.round(input.reliabilityScore),
    votes: input.votes,
    specialistForecasts: (input.specialistForecasts ?? []).filter(isValidSpecialistForecast),
    contextFlags: input.contextFlags,
    status: "pending",
    snapshotVersion: nextVersion,
    snapshotStage: stage,
    previousSnapshotId: prev ? prev.id : null,
    isLatestSnapshot: true,
  };

  if (!prev) {
    return {
      records: [...current, entry].slice(-AGENT_AUDIT_LEDGER_MAX_RECORDS),
      changed: true,
    };
  }

  // Só cria nova versão se houver informação realmente nova/mais rica (NUNCA altera o snapshot anterior!)
  const upgraded =
    (entry.odds !== null && prev.odds === null) ||
    entry.reliabilityScore > prev.reliabilityScore + 2 ||
    entry.votes.filter((v) => v.status === "executed").length >
      prev.votes.filter((v) => v.status === "executed").length ||
    specialistForecastsChanged(prev.specialistForecasts, entry.specialistForecasts) ||
    (entry.action === "apostar" && prev.action !== "apostar") ||
    (stage === "final_pre" && prev.snapshotStage !== "final_pre");

  if (!upgraded) return { records: current, changed: false };

  // Marca apenas o flag de navegação `isLatestSnapshot = false` nos antigos —
  // probabilidade, odds, votos, capturedAt e contexto do snapshot original ficam 100% IMUTÁVEIS.
  const next = current.map((rec) =>
    rec.phase === "pre" && rec.matchId === match.id && rec.isLatestSnapshot !== false
      ? { ...rec, isLatestSnapshot: false }
      : rec
  );
  next.push(entry);
  return {
    records: next.slice(-AGENT_AUDIT_LEDGER_MAX_RECORDS),
    changed: true,
  };
}

export type LiveAgentCaptureInput = {
  match: MatchView;
  minute: number;
  scoreAtForecast: { home: number; away: number };
  market: string;
  selection: string;
  category: string;
  probability: number;
  fairOdds: number | null;
  reliabilityScore: number;
  votes: AgentVoteSnapshot[];
  specialistForecasts?: AgentMarketForecastSnapshot[];
  contextFlags?: DailyAgentPredictionRecord["contextFlags"];
  capturedAt?: string;
};

export function captureLiveAgentPrediction(
  current: DailyAgentPredictionRecord[],
  input: LiveAgentCaptureInput
): { records: DailyAgentPredictionRecord[]; changed: boolean } {
  const window = resolveLiveMinuteWindow(input.minute);
  if (!window) return { records: current, changed: false };
  if (input.reliabilityScore < 50) return { records: current, changed: false };
  if (!Number.isFinite(input.probability) || input.probability < 0.05 || input.probability > 0.96) {
    return { records: current, changed: false };
  }

  const id = `live:${input.match.id}:${window}`;
  if (current.some((r) => r.id === id)) {
    return { records: current, changed: false };
  }

  const validSpecialists = (input.specialistForecasts ?? []).filter(isValidSpecialistForecast);

  const entry: DailyAgentPredictionRecord = {
    id,
    date: toLisbonDateKey(input.match.kickoff || input.capturedAt || new Date().toISOString()),
    phase: "live",
    matchId: input.match.id,
    match: `${input.match.home} vs ${input.match.away}`,
    league: input.match.league,
    leagueId: input.match.leagueId,
    kickoff: input.match.kickoff,
    capturedAt: input.capturedAt ?? new Date().toISOString(),
    minute: input.minute,
    minuteWindow: window,
    scoreAtForecast: input.scoreAtForecast,
    market: input.market,
    selection: input.selection,
    category: input.category,
    probability: Number(input.probability.toFixed(4)),
    odds: input.fairOdds,
    action: "live_estudo",
    reliabilityScore: Math.round(input.reliabilityScore),
    votes: input.votes,
    ...(validSpecialists.length > 0 ? { specialistForecasts: validSpecialists } : {}),
    contextFlags: input.contextFlags,
    status: "pending",
  };

  return { records: [...current, entry].slice(-4000), changed: true };
}

const ERROR_CAUSE_LABELS: Record<AgentErrorCause, string> = {
  disciplina_cartao: "Expulsão / disciplina em campo",
  sobreconfianca: "Sobreconfiança estatística (prob. ≥ 64%)",
  divergencia_mercado: "Divergência vs mercado justo",
  ritmo_live: "Inversão de ritmo live pós-leitura",
  variancia_minima: "Variância de margem mínima (1 golo)",
  baixas_lesoes: "Impacto de baixas / lesões",
  amostra_curta: "Amostra histórica reduzida",
  erro_direcional: "Leitura direcional contrariada",
};

export function classifyPredictionError(
  rec: DailyAgentPredictionRecord,
  match: MatchView,
  detail?: MatchDetail | null
): {
  cause: AgentErrorCause;
  label: string;
  lesson: string;
  deltas: string[];
} {
  const fh = match.homeScore ?? 0;
  const fa = match.awayScore ?? 0;
  const goalMargin = Math.abs(fh - fa);

  const redCardInTimeline = Boolean(
    detail?.timeline?.some((ev) => {
      if (ev.type !== "red-card") return false;
      if (rec.phase === "pre") return true;
      return ev.minuteNum === null || rec.minute === undefined || ev.minuteNum > rec.minute;
    })
  );

  const wrongAgentsCount = rec.votes.filter(
    (v) => v.status === "executed" && v.vote !== "neutro" && v.vote !== (fh > fa ? "1" : fh === fa ? "X" : "2")
  ).length;

  let cause: AgentErrorCause = "erro_direcional";
  let lesson = `Reavaliada fiabilidade dos ${wrongAgentsCount} agente(s) desalinhados no cálculo seguinte.`;
  const deltas: string[] = [];

  if (redCardInTimeline || rec.contextFlags?.liveRedCardDuringMatch) {
    cause = "disciplina_cartao";
    lesson = "Cartão vermelho alterou a taxa esperada de golos; peso disciplinar preservado sem penalizar excessivamente o modelo base.";
    deltas.push("Fator disciplinar marcado como anomalia");
  } else if (
    rec.phase === "pre" &&
    rec.fairMarketProb &&
    rec.probability - rec.fairMarketProb >= 0.1
  ) {
    cause = "divergencia_mercado";
    lesson = `Modelo apontou +${((rec.probability - rec.fairMarketProb) * 100).toFixed(1)} p.p. acima do mercado justo; reforçada compressão ao mercado nesta liga.`;
    deltas.push(`Viés ${rec.league} · ${rec.market} comprimido`);
  } else if (rec.phase === "live") {
    cause = "ritmo_live";
    const startH = rec.scoreAtForecast?.home ?? 0;
    const startA = rec.scoreAtForecast?.away ?? 0;
    const goalsAfter = fh - startH + (fa - startA);
    lesson =
      goalsAfter === 0
        ? "Ritmo ofensivo travou após a captura sem concretização; penalizado peso dos agentes de ritmo neste mercado."
        : `Ocorreram ${goalsAfter} golo(s) após o min. ${rec.minute ?? "?"}'; ajustado peso da categoria ${rec.category}.`;
    deltas.push(`Categoria "${rec.category}" reavaliada`);
  } else if (rec.probability >= 0.64) {
    cause = "sobreconfianca";
    lesson = `Previsão com ${(rec.probability * 100).toFixed(0)}% falhou; temperatura de calibração e pesos dos agentes mais agressivos ajustados.`;
    deltas.push("Temperatura / compressão de sobreconfiança ativada");
  } else if (rec.contextFlags?.shortSample) {
    cause = "amostra_curta";
    lesson = "Histórico curto da equipa reduziu estabilidade do prior; reforçada regressão à média da liga.";
    deltas.push("Regressão de amostra curta reforçada");
  } else if (Math.abs(rec.contextFlags?.injuryDiff ?? 0) >= 2) {
    cause = "baixas_lesoes";
    lesson = "Diferencial de ausências afetou o desempenho real; peso do agente de disponibilidade reforçado.";
    deltas.push("Peso de Disponibilidade ajustado");
  } else if (goalMargin <= 1 && (rec.market === "1" || rec.market === "2" || rec.market === "X")) {
    cause = "variancia_minima";
    lesson = `Decidido pela margem mínima (${fh}–${fa}); ajuste gradual aplicado aos agentes que divergiram.`;
    deltas.push("Peso dos agentes ajustado suavemente");
  }

  return {
    cause,
    label: ERROR_CAUSE_LABELS[cause],
    lesson,
    deltas,
  };
}

const SUPPORTED_SPECIALIST_SETTLEMENT_GROUPS = new Set([
  "Resultado",
  "Dupla hipótese",
  "Total de golos",
  "Intervalo de golos",
  "Ambas marcam",
  "Golos por equipa",
  "Baliza inviolada",
  "Vence a zero",
  "Handicap europeu",
  "Handicap asiático",
  "Cantos",
  "Cartões",
  "Cartoes",
  "Remates enquadrados",
  "Marcadores",
]);

function parseSpecialistThreshold(market: string): { direction: "over" | "under"; line: number } | null {
  const match = market.trim().match(/^(over|under|mais de|menos de)\s+(\d+(?:[.,]\d+)?)$/i);
  if (!match) return null;
  const line = Number(match[2].replace(",", "."));
  if (!Number.isFinite(line) || line < 0 || line > 100) return null;
  const label = match[1].toLowerCase();
  return { direction: label === "over" || label === "mais de" ? "over" : "under", line };
}

function readFinalStatisticPair(
  detail: MatchDetail | undefined,
  acceptedNames: string[],
): { home: number; away: number } | null {
  if (!detail || detail.status !== "available") return null;
  const accepted = new Set(acceptedNames.map((name) => name.toLowerCase().replace(/[^a-z0-9]/g, "")));
  const statistic = detail.statistics.find((item) =>
    accepted.has(item.name.toLowerCase().replace(/[^a-z0-9]/g, "")),
  );
  if (!statistic) return null;
  const parseCount = (value: string) => /^\d+$/.test(value.trim()) ? Number(value.trim()) : null;
  const home = parseCount(statistic.home);
  const away = parseCount(statistic.away);
  if (home === null || away === null || !Number.isSafeInteger(home) || !Number.isSafeInteger(away)) return null;
  return { home, away };
}

/** Resolve only explicit full-time statistics; never infer cards, shots, scorers or corners from unrelated events. */
function resolveCornerOrCardSpecialistOutcome(
  group: string,
  market: string,
  detail: MatchDetail | undefined,
  specialist?: string,
): boolean | null {
  if (!detail || detail.status !== "available") return null;
  const normalizedGroup = group.trim().toLowerCase();
  const threshold = parseSpecialistThreshold(market);
  if (threshold) {
    let acceptedNames: string[] | null = null;
    if (normalizedGroup === "cantos") {
      acceptedNames = ["Corner Kicks", "Won Corners", "Corners", "Cantos"];
    } else if (
      normalizedGroup === "cartões amarelos" ||
      normalizedGroup === "cartoes amarelos" ||
      normalizedGroup === "cartões" ||
      normalizedGroup === "cartoes"
    ) {
      acceptedNames = ["Yellow Cards", "Yellow Card", "Cartões amarelos"];
    } else if (normalizedGroup === "cartões vermelhos" || normalizedGroup === "cartoes vermelhos") {
      acceptedNames = ["Red Cards", "Red Card", "Cartões vermelhos"];
    } else if (normalizedGroup === "remates enquadrados") {
      acceptedNames = ["Shots on Target", "Shots on Goal", "Remates enquadrados"];
    }
    if (!acceptedNames) return null;

    const pair = readFinalStatisticPair(detail, acceptedNames);
    if (!pair) return null;
    const total = pair.home + pair.away;
    // A whole-number line can push; boolean outcomes cannot represent a push, so leave it unresolved.
    if (total === threshold.line) return null;
    return threshold.direction === "over" ? total > threshold.line : total < threshold.line;
  }

  // Handle descriptive prop market strings ("Cantos Over 8,5", "Remates Enq. Over 7,5", "Cartões Over 3,5", "Jogador a marcar: ...")
  const lineMatch = market.match(/(\d+(?:[.,]\d+)?)/);
  const propLine = lineMatch ? Number(lineMatch[1].replace(",", ".")) : null;
  if (propLine !== null && Number.isFinite(propLine) && Math.abs(propLine - Math.round(propLine)) < 1e-9) {
    // Guard against pushing on integer prop lines when evaluatePropMarketOutcome uses strict inequalities
    const lowerMarket = market.trim().toLowerCase();
    const pair =
      normalizedGroup === "cantos" || lowerMarket.includes("cantos")
        ? readFinalStatisticPair(detail, ["Corner Kicks", "Won Corners", "Corners", "Cantos"])
        : normalizedGroup === "remates enquadrados" || lowerMarket.includes("remat") || lowerMarket.includes("rem. enq")
          ? readFinalStatisticPair(detail, ["Shots on Target", "Shots on Goal", "Remates enquadrados"])
          : normalizedGroup.startsWith("cart") || lowerMarket.includes("cart")
            ? readFinalStatisticPair(detail, ["Yellow Cards", "Yellow Card", "Cartões amarelos"])
            : null;
    if (pair) {
      const targetVal = lowerMarket.startsWith("casa ")
        ? pair.home
        : lowerMarket.startsWith("fora ")
          ? pair.away
          : pair.home + pair.away;
      if (targetVal === propLine) return null;
    }
  }

  const propVerdict = evaluatePropMarketOutcome(market, { detail }, specialist);
  if (propVerdict === "won") return true;
  if (propVerdict === "lost") return false;
  return null;
}

/** Resultado de um mercado do estudo com os números finais do jogo; `null` se não se sabe ou se devolve o dinheiro. */
export function resolveStudyMarket(
  market: string,
  goals: [home: number, away: number],
  stats?: { cantos?: [number, number]; enquadrados?: [number, number]; amarelos?: [number, number] },
): boolean | null {
  const byGoals = /cantos|remates|cart/i.test(market) ? null : resolvePreMatchOutcome(market, goals[0], goals[1]);
  if (byGoals !== null || !stats) return byGoals;
  const row = (name: string, pair?: [number, number]) => (pair ? [{ name, home: String(pair[0]), away: String(pair[1]), category: "" }] : []);
  const [group, wanted] = /cantos/i.test(market) ? ["Cantos", stats.cantos] as const
    : /remates/i.test(market) ? ["Remates enquadrados", stats.enquadrados] as const
      : /cart/i.test(market) ? ["Cartões", stats.amarelos] as const : ["", undefined] as const;
  if (!wanted) return null;
  const detail = {
    status: "available", timeline: [],
    statistics: [...row("Cantos", stats.cantos), ...row("Remates enquadrados", stats.enquadrados), ...row("Cartões amarelos", stats.amarelos)],
  } as unknown as MatchDetail;
  return resolveCornerOrCardSpecialistOutcome(group, market, detail);
}

function resolvePreMatchOutcome(market: string, fh: number, fa: number): boolean | null {
  const m = market.trim().toUpperCase();
  if (m === "1") return fh > fa;
  if (m === "X") return fh === fa;
  if (m === "2") return fa > fh;
  if (m === "1X") return fh >= fa;
  if (m === "X2") return fa >= fh;
  if (m === "12") return fh !== fa;
  return (
    resolvePreMatchSpecialistOutcome("Handicap asiático", market, fh, fa) ??
    resolvePreMatchSpecialistOutcome("Handicap europeu", market, fh, fa) ??
    resolvePreMatchSpecialistOutcome("Total de golos", market, fh, fa) ??
    resolvePreMatchSpecialistOutcome("Ambas marcam", market, fh, fa) ??
    resolvePreMatchSpecialistOutcome("Golos por equipa", market, fh, fa)
  );
}

function resolvePreMatchSpecialistOutcome(
  group: string,
  market: string,
  fh: number,
  fa: number,
): boolean | null {
  const normalizedGroup = group.trim().toLowerCase();
  const label = market.trim().toLowerCase();
  if (normalizedGroup === "dupla hipótese" || normalizedGroup === "dupla hipotese") {
    const basic = resolvePreMatchOutcome(market, fh, fa);
    if (basic !== null) return basic;
    const incl = label.match(/^(casa|fora|home|away)\s*\+\s*1\s*\(incl\.\s*empate\)$/i);
    if (incl) {
      return /^(casa|home)$/i.test(incl[1]) ? fh >= fa : fa >= fh;
    }
  }
  if (normalizedGroup === "golos por equipa") {
    const teamMarket = market.trim().match(/^(casa|fora)\s+(over|under)\s+(\d+(?:[.,]\d+)?)$/i);
    if (!teamMarket) return null;
    const line = Number(teamMarket[3].replace(",", "."));
    if (!Number.isFinite(line) || line < 0 || line > 100) return null;
    const goals = teamMarket[1].toLowerCase() === "casa" ? fh : fa;
    if (goals === line) return null;
    return teamMarket[2].toLowerCase() === "over" ? goals > line : goals < line;
  }
  if (normalizedGroup === "total de golos" || normalizedGroup === "intervalo de golos") {
    const threshold = parseSpecialistThreshold(market);
    if (!threshold) return null;
    const total = fh + fa;
    if (total === threshold.line) return null;
    return threshold.direction === "over" ? total > threshold.line : total < threshold.line;
  }
  if (normalizedGroup === "ambas marcam") {
    if (/^(btts\s*[—-]\s*sim|ambas marcam\s*[—-]\s*sim)$/.test(label)) return fh > 0 && fa > 0;
    if (/^(btts\s*[—-]\s*não|btts\s*[—-]\s*nao|ambas marcam\s*[—-]\s*não|ambas marcam\s*[—-]\s*nao)$/.test(label)) return fh === 0 || fa === 0;
  }
  if (normalizedGroup === "baliza inviolada" || normalizedGroup === "vence a zero") {
    const cleanSheet = label.match(/^(casa|fora|home|away)\s*(?:[—-]\s*)?(?:baliza inviolada\s*)?(sim|não|nao|yes|no)$/i);
    const winToNil = label.match(/^(casa|fora|home|away)\s*(?:vence a zero\s*)?(?:[—-]\s*)?(sim|não|nao|yes|no)$/i);
    const match = normalizedGroup === "baliza inviolada" ? cleanSheet : winToNil;
    if (!match) return null;
    const isHome = /^(casa|home)$/i.test(match[1]);
    const yes = /^(sim|yes)$/i.test(match[2]);
    const achieved = normalizedGroup === "baliza inviolada"
      ? (isHome ? fa === 0 : fh === 0)
      : (isHome ? fh > fa && fa === 0 : fa > fh && fh === 0);
    return yes ? achieved : !achieved;
  }
  if (normalizedGroup === "handicap asiático" || normalizedGroup === "handicap asiatico" || normalizedGroup === "asian handicap") {
    const handicap =
      label.match(/^(casa|fora|home|away)\s*\(\s*([+-]?\d+(?:[.,]\d+)?)\s*\)$/i) ??
      label.match(/^(casa|fora|home|away)\s+([+-]?\d+(?:[.,]\d+)?)\s*\(\s*(?:dnb|ah)\s*\)$/i);
    if (!handicap) return null;
    const line = Number(handicap[2].replace(",", "."));
    if (!Number.isFinite(line) || Math.abs(line) > 20) return null;
    // Quarter-goal lines split the stake and need half-win/half-loss settlement,
    // which this boolean outcome model cannot represent safely.
    if (Math.abs(line * 4 - Math.round(line * 4)) > 1e-9 || Math.abs(line * 2 - Math.round(line * 2)) > 1e-9) return null;
    const adjustedHome = fh + ( /^(casa|home)$/i.test(handicap[1]) ? line : -line );
    if (adjustedHome === fa) return null; // Asian push: stake returned, not a win or loss.
    const isHome = /^(casa|home)$/i.test(handicap[1]);
    return isHome ? adjustedHome > fa : adjustedHome < fa;
  }
  if (normalizedGroup === "handicap europeu") {
    const incl = label.match(/^(casa|fora|home|away)\s*\+\s*1\s*\(incl\.\s*empate\)$/i);
    if (incl) {
      return /^(casa|home)$/i.test(incl[1]) ? fh >= fa : fa >= fh;
    }
    const handicap = label.match(/^(1|x|2|casa|empate|fora)\s*\(\s*([+-]?\d+(?:[.,]\d+)?)\s*\)$/i);
    if (!handicap) return null;
    const line = Number(handicap[2].replace(",", "."));
    if (!Number.isFinite(line) || Math.abs(line) > 20 || !Number.isInteger(line)) return null;
    const adjustedHome = fh + line;
    const result = adjustedHome > fa ? "1" : adjustedHome === fa ? "x" : "2";
    const selection = /^(1|casa)$/i.test(handicap[1]) ? "1"
      : /^(x|empate)$/i.test(handicap[1]) ? "x" : "2";
    return result === selection;
  }
  return null;
}

function inferNextGoalSideAfterMinute(
  detail: MatchDetail | undefined,
  minuteAtForecast: number
): "home" | "away" | "none" | null {
  if (!detail?.timeline?.length) return null;
  const futureGoals = detail.timeline
    .filter((ev) => ev.type === "goal" && ev.minuteNum !== null && ev.minuteNum > minuteAtForecast)
    .sort((a, b) => (a.minuteNum ?? 999) - (b.minuteNum ?? 999));
  if (!futureGoals.length) return null;
  return futureGoals[0].side ?? null;
}

export function settleAgentAuditLedger(
  current: DailyAgentPredictionRecord[],
  matches: MatchView[],
  detailsById?: Record<string, MatchDetail>
): { records: DailyAgentPredictionRecord[]; settledCount: number } {
  if (!current.length || !matches.length) return { records: current, settledCount: 0 };

  const finishedById = new Map<string, MatchView>();
  for (const m of matches) {
    if (
      m.phase === "post" &&
      m.homeScore !== null &&
      m.awayScore !== null &&
      Number.isInteger(m.homeScore) &&
      Number.isInteger(m.awayScore) &&
      m.homeScore >= 0 &&
      m.awayScore >= 0
    ) {
      finishedById.set(m.id, m);
    }
  }
  if (!finishedById.size) return { records: current, settledCount: 0 };

  let settledCount = 0;
  const nowIso = new Date().toISOString();

  const next = current.map((rec) => {
    if (rec.status !== "pending") return rec;
    const match = finishedById.get(rec.matchId);
    if (!match || match.homeScore === null || match.awayScore === null) return rec;
    const fh = match.homeScore;
    const fa = match.awayScore;
    const actualOutcome: "1" | "X" | "2" = fh > fa ? "1" : fh === fa ? "X" : "2";
    const detail = detailsById?.[match.id];

    let resolved: boolean | null = null;
    if (rec.phase === "pre") {
      resolved = resolvePreMatchOutcome(rec.market, fh, fa);
    } else {
      const nextGoalSide =
        rec.minute !== undefined ? inferNextGoalSideAfterMinute(detail, rec.minute) : null;
      resolved = resolveLiveMarketOutcome(
        rec.market,
        { home: fh, away: fa },
        rec.scoreAtForecast ?? { home: 0, away: 0 },
        {
          nextGoalSideAfterForecast: nextGoalSide,
          homeName: match.home,
          awayName: match.away,
        }
      );
    }

    settledCount++;
    const isPropGroup = (grp: string) =>
      [
        "Cantos",
        "Cartões amarelos",
        "Cartões vermelhos",
        "Cartoes amarelos",
        "Cartoes vermelhos",
        "Cartões",
        "Cartoes",
        "Remates enquadrados",
        "Marcadores",
      ].includes(grp.trim());

    const specialistForecasts = rec.specialistForecasts?.map((forecast) => ({
      ...forecast,
      outcome: isPropGroup(forecast.group)
        ? resolveCornerOrCardSpecialistOutcome(forecast.group, forecast.market, detail, forecast.specialist)
        : forecast.group.split(" / ").some((group) => SUPPORTED_SPECIALIST_SETTLEMENT_GROUPS.has(group))
          ? rec.phase === "pre"
            ? (forecast.group === "Resultado" || forecast.group === "Resultado 1X2"
                ? resolvePreMatchOutcome(forecast.market, fh, fa)
                : resolvePreMatchSpecialistOutcome(forecast.group.split(" / ")[0], forecast.market, fh, fa))
            : resolveLiveMarketOutcome(
                forecast.market,
                { home: fh, away: fa },
                rec.scoreAtForecast ?? { home: 0, away: 0 },
                { homeName: match.home, awayName: match.away }
              )
          : null,
    }));

    if (resolved === null) {
      return {
        ...rec,
        specialistForecasts,
        status: "void" as const,
        actualOutcome,
        finalScore: { home: fh, away: fa },
        settledAt: nowIso,
      };
    }

    if (resolved) {
      return {
        ...rec,
        specialistForecasts,
        status: "won" as const,
        actualOutcome,
        finalScore: { home: fh, away: fa },
        settledAt: nowIso,
        lessonNote:
          rec.phase === "live"
            ? `Acerto live em ${rec.market} (${rec.scoreAtForecast?.home ?? 0}–${rec.scoreAtForecast?.away ?? 0} → ${fh}–${fa}); reforçado peso dos agentes alinhados.`
            : `Acerto pré-jogo em ${rec.market} (${fh}–${fa}); validação positiva dos agentes concordantes.`,
      };
    }

    const diag = classifyPredictionError(rec, match, detail);
    return {
      ...rec,
      specialistForecasts,
      status: "lost" as const,
      actualOutcome,
      finalScore: { home: fh, away: fa },
      settledAt: nowIso,
      rootCause: diag.cause,
      rootCauseLabel: diag.label,
      lessonNote: diag.lesson,
      weightDeltasApplied: diag.deltas,
    };
  });

  return settledCount > 0 ? { records: next, settledCount } : { records: current, settledCount: 0 };
}

export function recomputeAgentLearningState(
  auditRecords: DailyAgentPredictionRecord[],
  forecastRecords: ForecastRecord[] = [],
  storage?: Storage
): AgentLearningState {
  const sortChrono = (list: DailyAgentPredictionRecord[]) =>
    [...list].sort((a, b) => {
      const ta = Date.parse(a.settledAt ?? a.kickoff ?? a.capturedAt);
      const tb = Date.parse(b.settledAt ?? b.kickoff ?? b.capturedAt);
      return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0);
    });

  const recencyWeight = (idx: number, total: number): number =>
    clamp(Math.pow(0.5, (total - 1 - idx) / 25), 0.35, 1.0);

  const settled = sortChrono(
    auditRecords.filter((r) => r.status === "won" || r.status === "lost")
  );

  type AgentAcc = {
    id: string;
    agent: string;
    family: string;
    phase: "pre" | "live";
    resolved: number;
    wins: number;
    weightSum: number;
    winsSum: number;
    confSum: number;
    brierSum: number;
  };
  const agentAcc = new Map<string, AgentAcc>();

  type FamAcc = {
    family: string;
    phase: "pre" | "live";
    resolved: number;
    wins: number;
    weightSum: number;
    winsSum: number;
    brierSum: number;
  };
  const famAcc = new Map<string, FamAcc>();

  type LmAcc = {
    league: string;
    market: string;
    resolved: number;
    wins: number;
    weightSum: number;
    winsSum: number;
    probSum: number;
    brierSum: number;
  };
  const lmAcc = new Map<string, LmAcc>();

  type CatAcc = {
    category: string;
    resolved: number;
    wins: number;
    weightSum: number;
    winsSum: number;
    probSum: number;
    brierSum: number;
  };
  const catAcc = new Map<string, CatAcc>();

  for (let idx = 0; idx < settled.length; idx++) {
    const rec = settled[idx];
    const w = recencyWeight(idx, settled.length);
    const pickWon = rec.status === "won";
    const pickOutcome: 0 | 1 = pickWon ? 1 : 0;

    // 1. League × Market tracking (recency weighted)
    const lmKey = `${rec.league}|${rec.market}`;
    const prevLm = lmAcc.get(lmKey) ?? {
      league: rec.league,
      market: rec.market,
      resolved: 0,
      wins: 0,
      weightSum: 0,
      winsSum: 0,
      probSum: 0,
      brierSum: 0,
    };
    prevLm.resolved += 1;
    if (pickWon) prevLm.wins += 1;
    prevLm.weightSum += w;
    prevLm.winsSum += w * pickOutcome;
    prevLm.probSum += w * rec.probability;
    prevLm.brierSum += w * (rec.probability - pickOutcome) ** 2;
    lmAcc.set(lmKey, prevLm);

    // 2. Live category tracking (recency weighted)
    if (rec.phase === "live") {
      const catKey = rec.category || "Geral";
      const prevCat = catAcc.get(catKey) ?? {
        category: catKey,
        resolved: 0,
        wins: 0,
        weightSum: 0,
        winsSum: 0,
        probSum: 0,
        brierSum: 0,
      };
      prevCat.resolved += 1;
      if (pickWon) prevCat.wins += 1;
      prevCat.weightSum += w;
      prevCat.winsSum += w * pickOutcome;
      prevCat.probSum += w * rec.probability;
      prevCat.brierSum += w * (rec.probability - pickOutcome) ** 2;
      catAcc.set(catKey, prevCat);
    }

    // 3. Individual agent & family attribution
    // Agent votes currently encode only 1X2 directions. Do not infer their skill
    // from unrelated markets (O/U, BTTS, double chance, handicaps, etc.): a winning
    // market pick is not evidence that an agent's 1X2 vote was correct.
    if (rec.market !== "1" && rec.market !== "X" && rec.market !== "2") continue;
    if (!rec.actualOutcome) continue;
    for (const v of rec.votes) {
      if (v.status !== "executed" || v.vote === "neutro") continue;
      const agentHit: 0 | 1 = v.vote === rec.actualOutcome ? 1 : 0;

      const conf = clamp(Number.isFinite(v.confidence) ? v.confidence : 0.6, 0.35, 0.96);
      const brier = (conf - agentHit) ** 2;
      const aKey = `${rec.phase}:${v.id}`;
      const prevA = agentAcc.get(aKey) ?? {
        id: v.id,
        agent: v.agent,
        family: v.family || "Geral",
        phase: rec.phase,
        resolved: 0,
        wins: 0,
        weightSum: 0,
        winsSum: 0,
        confSum: 0,
        brierSum: 0,
      };
      prevA.resolved += 1;
      prevA.wins += agentHit;
      prevA.weightSum += w;
      prevA.winsSum += w * agentHit;
      prevA.confSum += w * conf;
      prevA.brierSum += w * brier;
      agentAcc.set(aKey, prevA);

      const fKey = `${rec.phase}:${(v.family || "geral").toLowerCase()}`;
      const prevF = famAcc.get(fKey) ?? {
        family: (v.family || "geral").toLowerCase(),
        phase: rec.phase,
        resolved: 0,
        wins: 0,
        weightSum: 0,
        winsSum: 0,
        brierSum: 0,
      };
      prevF.resolved += 1;
      prevF.wins += agentHit;
      prevF.weightSum += w;
      prevF.winsSum += w * agentHit;
      prevF.brierSum += w * brier;
      famAcc.set(fKey, prevF);
    }
  }

  // Specialist settlements + multi-market League×Market feedback (for secondary markets)
  type SpecialistAcc = {
    specialist: string;
    league: string;
    market: string;
    phase: "pre" | "live";
    resolved: number;
    wins: number;
    weightSum: number;
    winsSum: number;
    probabilitySum: number;
    brierSum: number;
  };
  const specialistAcc = new Map<string, SpecialistAcc>();
  // Specialist forecasts have their own objective settlement. A primary 1X2
  // pick can be void/unsupported while a goals, BTTS, corners or cards line
  // still has a fully known outcome; do not discard that independent evidence.
  const specialistSettled = sortChrono(
    auditRecords.filter(
      (rec) => rec.status === "won" || rec.status === "lost" || rec.status === "void"
    )
  );
  for (let idx = 0; idx < specialistSettled.length; idx++) {
    const rec = specialistSettled[idx];
    const wSpec = recencyWeight(idx, specialistSettled.length);
    for (const forecast of rec.specialistForecasts ?? []) {
      if (!isValidSpecialistForecast(forecast) || typeof forecast.outcome !== "boolean") continue;
      const actual = forecast.outcome ? 1 : 0;
      const brierItem = (forecast.probability - actual) ** 2;

      const key = `${rec.phase}:${rec.league}:${forecast.specialist}:${forecast.market}`;
      const acc = specialistAcc.get(key) ?? {
        specialist: forecast.specialist,
        league: rec.league,
        market: forecast.market,
        phase: rec.phase,
        resolved: 0,
        wins: 0,
        weightSum: 0,
        winsSum: 0,
        probabilitySum: 0,
        brierSum: 0,
      };
      acc.resolved += 1;
      acc.wins += actual;
      acc.weightSum += wSpec;
      acc.winsSum += wSpec * actual;
      acc.probabilitySum += wSpec * forecast.probability;
      acc.brierSum += wSpec * brierItem;
      specialistAcc.set(key, acc);

      // Feed secondary pre-match markets (O/U, BTTS, DC, Team Goals, Cards/Corners) into leagueMarketBias
      // without double-counting the primary pick market already counted above.
      if (rec.phase === "pre" && forecast.market !== rec.market) {
        const lmSpecKey = `${rec.league}|${forecast.market}`;
        const prevLmSpec = lmAcc.get(lmSpecKey) ?? {
          league: rec.league,
          market: forecast.market,
          resolved: 0,
          wins: 0,
          weightSum: 0,
          winsSum: 0,
          probSum: 0,
          brierSum: 0,
        };
        prevLmSpec.resolved += 1;
        if (actual === 1) prevLmSpec.wins += 1;
        prevLmSpec.weightSum += wSpec;
        prevLmSpec.winsSum += wSpec * actual;
        prevLmSpec.probSum += wSpec * forecast.probability;
        prevLmSpec.brierSum += wSpec * brierItem;
        lmAcc.set(lmSpecKey, prevLmSpec);
      }
    }
  }

  const agentStats: Record<string, AgentPerformanceStat> = {};
  const agentWeightsPre: Record<string, number> = {};
  const agentWeightsLive: Record<string, number> = {};

  for (const [key, acc] of agentAcc.entries()) {
    const denom = acc.weightSum || 1;
    const hitRate = acc.winsSum / denom;
    const brier = acc.brierSum / denom;
    const avgConf = acc.confSum / denom;
    const gapPp = (hitRate - avgConf) * 100;
    // Empirical-Bayes style shrinkage toward neutral weight 1.0: n/(n+30) (n=14 → 0.32, n=60 → 0.67).
    // The previous n/14 let a handful of results swing a weight by ±40%, which is mostly noise.
    const shrink = acc.resolved / (acc.resolved + AGENT_WEIGHT_SHRINK_K);
    // Reference baseline Brier ~0.235, hitRate ~0.50
    const brierSignal = (0.235 - brier) * 2.2;
    const hitSignal = (hitRate - 0.5) * 0.55;
    const rawDelta = (brierSignal * 0.65 + hitSignal * 0.35) * shrink;
    // Automatic retirement: an agent that stays clearly worse than a coin-flip-level Brier after a real
    // sample is quarantined (near-zero weight) instead of keeping a 45% vote forever.
    const quarantined =
      acc.resolved >= AGENT_QUARANTINE_MIN_RESOLVED && brier >= AGENT_QUARANTINE_BRIER;
    const learnedWeight = quarantined
      ? AGENT_QUARANTINE_WEIGHT
      : Number(clamp(1.0 + rawDelta, 0.45, 1.4).toFixed(3));
    // Status needs a minimum sample so a streak of 5 results cannot label an agent.
    const statusMin = AGENT_STATUS_MIN_RESOLVED;
    const status: AgentPerformanceStat["status"] =
      quarantined || (acc.resolved >= statusMin && (brier >= 0.27 || hitRate <= 0.42))
        ? "penalizado"
        : acc.resolved >= statusMin && brier <= 0.21 && hitRate >= 0.56
          ? "reforçado"
          : "neutro";

    agentStats[key] = {
      key,
      id: acc.id,
      agent: acc.agent,
      family: acc.family,
      phase: acc.phase,
      resolved: acc.resolved,
      wins: acc.wins,
      losses: acc.resolved - acc.wins,
      hitRate: Number(hitRate.toFixed(4)),
      avgConfidence: Number(avgConf.toFixed(4)),
      brier: Number(brier.toFixed(4)),
      calibrationGapPp: Number(gapPp.toFixed(1)),
      learnedWeight,
      status,
    };

    if (acc.phase === "pre") agentWeightsPre[acc.id] = learnedWeight;
    else agentWeightsLive[acc.id] = learnedWeight;
  }

  // Merge manual tip journal family reliability if storage is supplied
  const tipFamilyMap = storage ? buildFamilyReliabilityMap(storage) : {};
  const familyWeightsPre: Record<string, number> = {};
  const familyWeightsLive: Record<string, number> = {};

  for (const [famKey, rel] of Object.entries(tipFamilyMap)) {
    familyWeightsPre[famKey.toLowerCase()] = Number(clamp(0.6 + rel * 0.8, 0.5, 1.35).toFixed(3));
  }

  for (const acc of famAcc.values()) {
    const denom = acc.weightSum || 1;
    const avgBrier = acc.brierSum / denom;
    const hitRate = acc.winsSum / denom;
    const shrink = Math.min(1, acc.resolved / 18);
    const autoWeight = clamp(
      1.0 + ((0.235 - avgBrier) * 2.0 + (hitRate - 0.5) * 0.45) * shrink,
      0.48,
      1.38
    );
    if (acc.phase === "pre") {
      const prev = familyWeightsPre[acc.family];
      familyWeightsPre[acc.family] = Number(
        (prev !== undefined ? prev * 0.35 + autoWeight * 0.65 : autoWeight).toFixed(3)
      );
    } else {
      familyWeightsLive[acc.family] = Number(autoWeight.toFixed(3));
    }
  }

  // League x Market calibration bias
  const leagueMarketBias: Record<string, LeagueMarketBiasStat> = {};
  for (const [key, acc] of lmAcc.entries()) {
    const denom = acc.weightSum || 1;
    const actualHitRate = acc.winsSum / denom;
    const expectedHitRate = acc.probSum / denom;
    const gapPp = (actualHitRate - expectedHitRate) * 100;
    const brier = acc.brierSum / denom;
    let status: LeagueMarketBiasStat["status"] = "normal";
    let probMultiplier = 1.0;

    if (acc.resolved >= 6 && (gapPp <= -10 || (brier >= 0.28 && gapPp < 0))) {
      status = "sobreconfiante";
      const severity = Math.min(1, acc.resolved / 18);
      probMultiplier = Number(
        clamp(1 + (gapPp / 100) * 0.38 * severity, 0.85, 0.96).toFixed(3)
      );
    } else if (acc.resolved >= 8 && gapPp >= 10 && brier <= 0.21) {
      status = "subavaliado";
      probMultiplier = 1.03;
    }

    leagueMarketBias[key] = {
      key,
      league: acc.league,
      market: acc.market,
      resolved: acc.resolved,
      wins: acc.wins,
      actualHitRate: Number(actualHitRate.toFixed(4)),
      expectedHitRate: Number(expectedHitRate.toFixed(4)),
      calibrationGapPp: Number(gapPp.toFixed(1)),
      brier: Number(brier.toFixed(4)),
      probMultiplier,
      status,
    };
  }

  // Live category bias
  const liveCategoryBias: Record<string, LiveCategoryBiasStat> = {};
  for (const [cat, acc] of catAcc.entries()) {
    const denom = acc.weightSum || 1;
    const actualHitRate = acc.winsSum / denom;
    const expectedHitRate = acc.probSum / denom;
    const gapPp = (actualHitRate - expectedHitRate) * 100;
    const brier = acc.brierSum / denom;
    let status: LiveCategoryBiasStat["status"] = "normal";
    let scoreAdjustment = 0;
    let probMultiplier = 1.0;

    if (acc.resolved >= 5 && (brier >= 0.27 || actualHitRate < 0.45 || gapPp <= -12)) {
      status = "penalizado";
      scoreAdjustment = -Math.round(clamp(8 + Math.max(0, -gapPp - 8) * 0.25, 8, 16));
      probMultiplier = Number(clamp(1 + (gapPp / 100) * 0.25, 0.88, 0.97).toFixed(3));
    } else if (acc.resolved >= 6 && actualHitRate >= 0.62 && brier <= 0.21) {
      status = "reforçado";
      scoreAdjustment = 5;
      probMultiplier = 1.02;
    }

    liveCategoryBias[cat] = {
      category: cat,
      resolved: acc.resolved,
      wins: acc.wins,
      actualHitRate: Number(actualHitRate.toFixed(4)),
      expectedHitRate: Number(expectedHitRate.toFixed(4)),
      brier: Number(brier.toFixed(4)),
      scoreAdjustment,
      probMultiplier,
      status,
    };
  }

  const marketSpecialistStats: Record<string, MarketSpecialistPerformanceStat> = {};
  for (const [key, acc] of specialistAcc) {
    const denom = acc.weightSum || 1;
    const hitRate = acc.winsSum / denom;
    const avgProbability = acc.probabilitySum / denom;
    const brier = acc.brierSum / denom;
    const shrink = Math.min(1, acc.resolved / 20);
    const learnedWeight = Number(clamp(1 + ((0.22 - brier) * 0.65) * shrink, 0.85, 1.15).toFixed(3));
    const status: MarketSpecialistPerformanceStat["status"] = acc.resolved < 20
      ? "provisória"
      : brier >= 0.28 || hitRate < avgProbability - 0.1
        ? "degradada"
        : "validada";
    marketSpecialistStats[key] = {
      key,
      specialist: acc.specialist,
      league: acc.league,
      market: acc.market,
      phase: acc.phase,
      resolved: acc.resolved,
      wins: acc.wins,
      hitRate: Number(hitRate.toFixed(4)),
      avgProbability: Number(avgProbability.toFixed(4)),
      brier: Number(brier.toFixed(4)),
      learnedWeight: status === "provisória" ? 1 : learnedWeight,
      status,
    };
  }

  // Rolling game-to-game progression telemetry (last 15 vs earlier baseline when >= 20)
  let recentWindowHitRate: number | null = null;
  let recentWindowBrier: number | null = null;
  let baselineBrier: number | null = null;
  let recentDeltaBrier: number | null = null;
  let lastLesson: string | null = null;

  if (settled.length > 0) {
    const recentSlice = settled.slice(-15);
    const recentWins = recentSlice.filter((r) => r.status === "won").length;
    recentWindowHitRate = Number((recentWins / recentSlice.length).toFixed(4));
    recentWindowBrier = Number(
      (
        recentSlice.reduce((sum, r) => {
          const y = r.status === "won" ? 1 : 0;
          return sum + (r.probability - y) ** 2;
        }, 0) / recentSlice.length
      ).toFixed(4)
    );
    if (settled.length >= 20) {
      const priorSlice = settled.slice(0, settled.length - 15);
      if (priorSlice.length > 0) {
        baselineBrier = Number(
          (
            priorSlice.reduce((sum, r) => {
              const y = r.status === "won" ? 1 : 0;
              return sum + (r.probability - y) ** 2;
            }, 0) / priorSlice.length
          ).toFixed(4)
        );
        recentDeltaBrier = Number((baselineBrier - recentWindowBrier).toFixed(4));
      }
    }
    for (let i = settled.length - 1; i >= 0; i--) {
      const note = settled[i].lessonNote?.trim();
      if (note) {
        lastLesson = note;
        break;
      }
    }
  }

  // Temperature calibration requires complete 1X2 distributions with known outcomes.
  // A single selected-outcome probability cannot reconstruct the other two probabilities
  // without inventing information, so audit picks are deliberately excluded here.
  const tempSampleRecords: Array<{
    home: number;
    draw: number;
    away: number;
    result?: "home" | "draw" | "away";
  }> = [...forecastRecords];

  const ts = fitTemperatureScaling(tempSampleRecords);
  const temperatureActive = ts.eligible && ts.sample >= 20 && ts.improvement >= 0.002;
  // Blend conservatively halfway toward optimal T and bound within [0.88, 1.42]
  const temperature = temperatureActive
    ? Number(clamp(1 + (ts.temperature - 1) * 0.65, 0.88, 1.42).toFixed(2))
    : 1;

  return {
    updatedAt: new Date().toISOString(),
    settledCount: settled.length,
    preSettledCount: settled.filter((r) => r.phase === "pre").length,
    liveSettledCount: settled.filter((r) => r.phase === "live").length,
    temperature,
    temperatureActive,
    temperatureImprovement: ts.improvement,
    recentWindowHitRate,
    recentWindowBrier,
    baselineBrier,
    recentDeltaBrier,
    lastLesson,
    agentStats,
    agentWeightsPre,
    agentWeightsLive,
    familyWeightsPre,
    familyWeightsLive,
    leagueMarketBias,
    liveCategoryBias,
    marketSpecialistStats,
  };
}

export function applyLearnedCalibration(
  triple: { home: number; draw: number; away: number },
  league: string,
  learningState?: AgentLearningState | null
): {
  probabilities: { home: number; draw: number; away: number };
  appliedNotes: string[];
} {
  if (!learningState) {
    return { probabilities: triple, appliedNotes: [] };
  }

  let next = { ...triple };
  const notes: string[] = [];

  if (learningState.temperatureActive && Math.abs(learningState.temperature - 1) >= 0.03) {
    next = applyTemperatureScaling(next, learningState.temperature);
    notes.push(`Temperatura T=${learningState.temperature.toFixed(2)} aplicada`);
  }

  const b1 = learningState.leagueMarketBias[`${league}|1`];
  const bX = learningState.leagueMarketBias[`${league}|X`];
  const b2 = learningState.leagueMarketBias[`${league}|2`];

  let adjustedBias = false;
  if (b1 && (b1.status === "sobreconfiante" || b1.status === "subavaliado")) {
    next.home *= b1.probMultiplier;
    adjustedBias = true;
  }
  if (bX && (bX.status === "sobreconfiante" || bX.status === "subavaliado")) {
    next.draw *= bX.probMultiplier;
    adjustedBias = true;
  }
  if (b2 && (b2.status === "sobreconfiante" || b2.status === "subavaliado")) {
    next.away *= b2.probMultiplier;
    adjustedBias = true;
  }

  if (adjustedBias) {
    const sum = next.home + next.draw + next.away || 1;
    next = {
      home: next.home / sum,
      draw: next.draw / sum,
      away: next.away / sum,
    };
    notes.push(`Correção histórica de viés em ${league}`);
  }

  return { probabilities: next, appliedNotes: notes };
}

export function buildDailyAgentReports(
  records: DailyAgentPredictionRecord[]
): DailyAgentReport[] {
  const byDate = new Map<string, DailyAgentPredictionRecord[]>();
  for (const r of records) {
    const list = byDate.get(r.date) ?? [];
    list.push(r);
    byDate.set(r.date, list);
  }

  const reports: DailyAgentReport[] = [];
  for (const [date, items] of byDate.entries()) {
    const wonItems = items
      .filter((r) => r.status === "won")
      .sort((a, b) => a.kickoff.localeCompare(b.kickoff));
    const lostItems = items
      .filter((r) => r.status === "lost")
      .sort((a, b) => a.kickoff.localeCompare(b.kickoff));
    const pendingItems = items
      .filter((r) => r.status === "pending")
      .sort((a, b) => a.kickoff.localeCompare(b.kickoff));
    const voided = items.filter((r) => r.status === "void").length;

    const settled = [...wonItems, ...lostItems];
    const settledCount = settled.length;
    const hitRate = settledCount > 0 ? Number((wonItems.length / settledCount).toFixed(4)) : null;
    const avgProb =
      settledCount > 0
        ? Number(
            (settled.reduce((s, r) => s + r.probability, 0) / settledCount).toFixed(4)
          )
        : null;
    const brier =
      settledCount > 0
        ? Number(
            (
              settled.reduce((s, r) => {
                const y = r.status === "won" ? 1 : 0;
                return s + (r.probability - y) ** 2;
              }, 0) / settledCount
            ).toFixed(4)
          )
        : null;
    const calibrationGapPp =
      hitRate !== null && avgProb !== null
        ? Number(((hitRate - avgProb) * 100).toFixed(1))
        : null;

    let pricedCount = 0;
    let profitSum = 0;
    for (const r of settled) {
      if (typeof r.odds === "number" && Number.isFinite(r.odds) && r.odds > 1) {
        pricedCount++;
        profitSum += r.status === "won" ? r.odds - 1 : -1;
      }
    }

    const causeCounts = new Map<string, number>();
    const lessonsSet = new Set<string>();
    for (const l of lostItems) {
      if (l.rootCauseLabel) {
        causeCounts.set(l.rootCauseLabel, (causeCounts.get(l.rootCauseLabel) ?? 0) + 1);
      }
      if (l.lessonNote) lessonsSet.add(l.lessonNote);
      for (const d of l.weightDeltasApplied ?? []) lessonsSet.add(d);
    }
    const topErrorCause =
      Array.from(causeCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

    reports.push({
      date,
      dateLabel: formatLisbonDateLabel(date),
      total: items.length,
      settled: settledCount,
      pending: pendingItems.length,
      voided,
      won: wonItems.length,
      lost: lostItems.length,
      preWon: wonItems.filter((r) => r.phase === "pre").length,
      preLost: lostItems.filter((r) => r.phase === "pre").length,
      prePending: pendingItems.filter((r) => r.phase === "pre").length,
      liveWon: wonItems.filter((r) => r.phase === "live").length,
      liveLost: lostItems.filter((r) => r.phase === "live").length,
      livePending: pendingItems.filter((r) => r.phase === "live").length,
      hitRate,
      avgProb,
      brier,
      calibrationGapPp,
      simulatedProfitUnits: pricedCount > 0 ? Number(profitSum.toFixed(2)) : null,
      pricedCount,
      topErrorCause,
      lessonsSummary: Array.from(lessonsSet).slice(0, 5),
      wonItems,
      lostItems,
      pendingItems,
    });
  }

  return reports.sort((a, b) => b.date.localeCompare(a.date));
}

export function exportDailyReportsCsv(reports: DailyAgentReport[]): string {
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = [
    "Data",
    "Fase",
    "Estado",
    "Liga",
    "Jogo",
    "Mercado",
    "Seleção",
    "Probabilidade",
    "Odd",
    "Placar Final",
    "Causa do Erro",
    "Lição / Ajuste",
  ].join(",");

  const rows: string[] = [header];
  for (const rep of reports) {
    for (const r of [...rep.wonItems, ...rep.lostItems, ...rep.pendingItems]) {
      const score = r.finalScore ? `${r.finalScore.home}-${r.finalScore.away}` : "";
      rows.push(
        [
          esc(r.date),
          esc(r.phase === "pre" ? "Pré-jogo" : `Live ${r.minuteWindow ?? ""}`.trim()),
          esc(r.status === "won" ? "Acertado" : r.status === "lost" ? "Errado" : r.status),
          esc(r.league),
          esc(r.match),
          esc(r.market),
          esc(r.selection),
          esc((r.probability * 100).toFixed(1) + "%"),
          esc(r.odds ? r.odds.toFixed(2) : ""),
          esc(score),
          esc(r.rootCauseLabel ?? ""),
          esc(r.lessonNote ?? ""),
        ].join(",")
      );
    }
  }
  return rows.join("\n");
}

export type AgentEvolutionPoint = {
  label: string;
  resolved: number;
  hitRatePct: number;
  brier: number;
  cumulativeHitRatePct: number;
  cumulativeBrier: number;
};

export function buildAgentEvolutionSeries(
  records: DailyAgentPredictionRecord[],
  phaseFilter: "all" | "pre" | "live" = "all"
): AgentEvolutionPoint[] {
  const settled = records
    .filter(
      (r) =>
        (r.status === "won" || r.status === "lost") &&
        (phaseFilter === "all" || r.phase === phaseFilter)
    )
    .sort((a, b) => {
      const ta = Date.parse(a.settledAt ?? a.kickoff ?? a.capturedAt);
      const tb = Date.parse(b.settledAt ?? b.kickoff ?? b.capturedAt);
      return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0);
    });

  if (settled.length < 2) return [];

  const distinctDates = Array.from(new Set(settled.map((r) => r.date))).sort((a, b) =>
    a.localeCompare(b)
  );

  // When data spans >= 2 days, show chronological daily progression; otherwise group by 5-game blocks
  const buckets: Array<{ label: string; items: DailyAgentPredictionRecord[] }> = [];
  if (distinctDates.length >= 2) {
    for (const date of distinctDates) {
      const items = settled.filter((r) => r.date === date);
      const parts = date.split("-");
      const shortLabel = parts.length === 3 ? `${parts[2]}/${parts[1]}` : date;
      buckets.push({ label: shortLabel, items });
    }
  } else if (settled.length >= 6) {
    const chunkSize = 5;
    for (let i = 0; i < settled.length; i += chunkSize) {
      const slice = settled.slice(i, i + chunkSize);
      if (slice.length < 2 && buckets.length > 0) {
        buckets[buckets.length - 1].items.push(...slice);
      } else {
        buckets.push({ label: `J${i + 1}–${i + slice.length}`, items: slice });
      }
    }
  } else {
    return [];
  }

  let cumCount = 0;
  let cumWins = 0;
  let cumBrier = 0;

  return buckets.map((bucket) => {
    const wins = bucket.items.filter((r) => r.status === "won").length;
    const brierSum = bucket.items.reduce((sum, r) => {
      const y = r.status === "won" ? 1 : 0;
      return sum + (r.probability - y) ** 2;
    }, 0);
    const n = bucket.items.length;
    cumCount += n;
    cumWins += wins;
    cumBrier += brierSum;
    return {
      label: bucket.label,
      resolved: n,
      hitRatePct: Number(((wins / n) * 100).toFixed(1)),
      brier: Number((brierSum / n).toFixed(4)),
      cumulativeHitRatePct: Number(((cumWins / cumCount) * 100).toFixed(1)),
      cumulativeBrier: Number((cumBrier / cumCount).toFixed(4)),
    };
  });
}

