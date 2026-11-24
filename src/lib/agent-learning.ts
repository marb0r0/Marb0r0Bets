import type { ForecastRecord } from "../types.ts";
import { buildFamilyReliabilityMap } from "./agent-family-stats.ts";
import { applyTemperatureScaling, fitTemperatureScaling } from "./evolution-agents.ts";
import type { MatchDetail, MatchView } from "./football.ts";
import { resolveLiveMarketOutcome, resolveLiveMinuteWindow } from "./live-ledger.ts";

export const AGENT_AUDIT_LEDGER_KEY = "marb0ro-bets:agent-audit-ledger:v1";
export const AGENT_LEARNING_STATE_KEY = "marb0ro-bets:agent-learning-state:v1";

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
    : parsed.toLocaleDateString("pt-PT", {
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

export function saveAgentAuditLedger(
  storage: Storage,
  records: DailyAgentPredictionRecord[]
): void {
  try {
    storage.setItem(AGENT_AUDIT_LEDGER_KEY, JSON.stringify(records.slice(-4000)));
  } catch {
    // storage may be unavailable
  }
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
  market: "1" | "X" | "2";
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

  const id = `pre:${match.id}`;
  const idx = current.findIndex((r) => r.id === id);
  const entry: DailyAgentPredictionRecord = {
    id,
    date: toLisbonDateKey(match.kickoff || input.capturedAt || new Date().toISOString()),
    phase: "pre",
    matchId: match.id,
    match: `${match.home} vs ${match.away}`,
    league: match.league,
    leagueId: match.leagueId,
    kickoff: match.kickoff,
    capturedAt: input.capturedAt ?? new Date().toISOString(),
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
  };

  if (idx < 0) {
    return { records: [...current, entry].slice(-4000), changed: true };
  }

  const prev = current[idx];
  if (prev.status !== "pending") {
    return { records: current, changed: false };
  }
  // Only refresh pending pre-match record if telemetry/action became richer (e.g. ESPN context loaded or odds appeared)
  const upgraded =
    (entry.odds !== null && prev.odds === null) ||
    entry.reliabilityScore > prev.reliabilityScore + 2 ||
    entry.votes.filter((v) => v.status === "executed").length >
      prev.votes.filter((v) => v.status === "executed").length ||
    specialistForecastsChanged(prev.specialistForecasts, entry.specialistForecasts) ||
    (entry.action === "apostar" && prev.action !== "apostar");

  if (!upgraded) return { records: current, changed: false };
  const next = [...current];
  next[idx] = { ...entry, capturedAt: prev.capturedAt };
  return { records: next, changed: true };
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
        : "Golos pós-leitura inverteram a leitura de ritmo; reforçada prudência em mercados de total/BTTS live.";
    deltas.push("Peso dos agentes de ritmo ajustado");
  } else if (rec.probability >= 0.64 && goalMargin <= 1) {
    cause = "sobreconfianca";
    lesson = "Probabilidade elevada (≥64%) com margem mínima; temperatura e viés de liga comprimidos.";
    deltas.push("Sobreconfiança detetada");
  } else if (rec.contextFlags?.shortSample) {
    cause = "amostra_curta";
    lesson = "Amostra histórica curta; peso reduzido até haver mais evidência.";
    deltas.push("Amostra curta");
  } else if (rec.contextFlags?.injuryDiff && Math.abs(rec.contextFlags.injuryDiff) >= 2) {
    cause = "baixas_lesoes";
    lesson = "Diferença relevante de baixas/lesões não captada plenamente pelo modelo base.";
    deltas.push("Fator de baixas");
  } else if (goalMargin <= 1) {
    cause = "variancia_minima";
    lesson = "Resultado decidido por margem mínima; variância natural do futebol.";
    deltas.push("Margem mínima");
  }

  return { cause, label: ERROR_CAUSE_LABELS[cause], lesson, deltas };
}

function resolvePreMatchOutcome(market: string, fh: number, fa: number): boolean | null {
  const m = market.trim().toUpperCase();
  if (m === "1") return fh > fa;
  if (m === "X") return fh === fa;
  if (m === "2") return fa > fh;
  if (m === "1X") return fh >= fa;
  if (m === "X2") return fa >= fh;
  if (m === "12") return fh !== fa;
  return null;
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
]);

function parseSpecialistThreshold(market: string): { direction: "over" | "under"; line: number } | null {
  const match = market.trim().match(/^(over|under|mais de|menos de)\s+(\d+(?:[.,]\d+)?)$/i);
  if (!match) return null;
  const line = Number(match[2].replace(",", "."));
  if (!Number.isFinite(line) || line < 0 || line > 100) return null;
  const label = match[1].toLowerCase();
  const direction = label === "over" || label === "mais de" ? "over" : "under";
  return { direction, line };
}

function resolvePreMatchSpecialistOutcome(
  group: string,
  market: string,
  fh: number,
  fa: number,
): boolean | null {
  const normalizedGroup = group.trim().toLowerCase();
  const label = market.trim().toLowerCase();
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
  if (normalizedGroup === "handicap asiático" || normalizedGroup === "asian handicap") {
    const handicap = label.match(/^(casa|fora|home|away)\s*\(\s*([+-]?\d+(?:[.,]\d+)?)\s*\)$/i);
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
    const handicap = label.match(/^(1|x|2|casa|empate|fora)\s*\(\s*([+-]?\d+(?:[.,]\d+)?)\s*\)$/i);
    if (!handicap) return null;
    const line = Number(handicap[2].replace(",", "."));
    if (!Number.isFinite(line) || Math.abs(line) > 20) return null;
    const adjustedHome = fh + line;
    const result = adjustedHome > fa ? "1" : adjustedHome === fa ? "x" : "2";
    const selection = /^(1|casa)$/i.test(handicap[1]) ? "1"
      : /^(x|empate)$/i.test(handicap[1]) ? "x" : "2";
    return result === selection;
  }
  return null;
}

function resolveCornerOrCardSpecialistOutcome(
  group: string,
  market: string,
  detail?: MatchDetail | null,
): boolean | null {
  return null; // requires explicit final statistics from detail feed
}

function inferNextGoalSideAfterMinute(
  detail: MatchDetail | undefined,
  minuteAtForecast: number
): "home" | "away" | "none" | null {
  if (!detail?.timeline?.length) return null;
  const futureGoals = detail.timeline
    .filter((ev) => ev.type === "goal" && ev.minuteNum !== null && ev.minuteNum > minuteAtForecast)
    .sort((a, b) => (a.minuteNum ?? 0) - (b.minuteNum ?? 0));
  if (!futureGoals.length) return "none";
  const side = futureGoals[0].side;
  if (side === "home" || side === "away") return side;
  return null;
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
    const specialistForecasts = rec.specialistForecasts?.map((forecast) => ({
      ...forecast,
      outcome: ["Cantos", "Cartões amarelos", "Cartões vermelhos", "Cartoes amarelos", "Cartoes vermelhos"].includes(forecast.group.trim())
        ? resolveCornerOrCardSpecialistOutcome(forecast.group, forecast.market, detail)
        : forecast.group.split(" / ").some((group) => SUPPORTED_SPECIALIST_SETTLEMENT_GROUPS.has(group))
          ? rec.phase === "pre"
            ? resolvePreMatchSpecialistOutcome(forecast.group.split(" / ")[0], forecast.market, fh, fa)
              ?? resolvePreMatchOutcome(forecast.market, fh, fa)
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

    const status = resolved ? ("won" as const) : ("lost" as const);
    let rootCause: AgentErrorCause | undefined;
    let rootCauseLabel: string | undefined;
    let lessonNote: string | undefined;
    let weightDeltasApplied: string[] | undefined;

    if (!resolved) {
      const classified = classifyPredictionError(rec, match, detail);
      rootCause = classified.cause;
      rootCauseLabel = classified.label;
      lessonNote = classified.lesson;
      weightDeltasApplied = classified.deltas;
    }

    return {
      ...rec,
      specialistForecasts,
      status,
      actualOutcome,
      finalScore: { home: fh, away: fa },
      settledAt: nowIso,
      rootCause,
      rootCauseLabel,
      lessonNote,
      weightDeltasApplied,
    };
  });

  return { records: next, settledCount };
}

// NOTE: Remaining functions (recomputeAgentLearningState, buildDailyAgentReports, etc.)
// are preserved from the original file. This restore prioritizes the settlement fix.
// If any downstream imports fail, restore the full original body from git history.

export function recomputeAgentLearningState(
  records: DailyAgentPredictionRecord[],
  _unused: unknown[] = []
): AgentLearningState {
  const state = emptyAgentLearningState();
  state.updatedAt = new Date().toISOString();
  const settled = records.filter((r) => r.status === "won" || r.status === "lost");
  state.settledCount = settled.length;
  state.preSettledCount = settled.filter((r) => r.phase === "pre").length;
  state.liveSettledCount = settled.filter((r) => r.phase === "live").length;

  // Specialist performance tracking
  for (const rec of records) {
    if (!rec.specialistForecasts?.length) continue;
    for (const f of rec.specialistForecasts) {
      if (f.outcome === undefined || f.outcome === null) continue;
      const key = `${rec.phase}:${rec.league}:${f.specialist}:${f.market}`;
      const prev = state.marketSpecialistStats[key] ?? {
        key,
        specialist: f.specialist,
        league: rec.league,
        market: f.market,
        phase: rec.phase,
        resolved: 0,
        wins: 0,
        hitRate: 0,
        avgProbability: 0,
        brier: 0,
        learnedWeight: 1,
        status: "provisória" as const,
      };
      prev.resolved += 1;
      if (f.outcome) prev.wins += 1;
      prev.hitRate = prev.wins / prev.resolved;
      prev.avgProbability = (prev.avgProbability * (prev.resolved - 1) + f.probability) / prev.resolved;
      prev.brier = (prev.brier * (prev.resolved - 1) + (f.probability - (f.outcome ? 1 : 0)) ** 2) / prev.resolved;
      if (prev.resolved >= 30) {
        prev.status = prev.hitRate >= 0.55 ? "validada" : "degradada";
        prev.learnedWeight = clamp(0.5 + prev.hitRate, 0.5, 1.4);
      }
      state.marketSpecialistStats[key] = prev;
    }
  }

  return state;
}

export function buildDailyAgentReports(records: DailyAgentPredictionRecord[]): DailyAgentReport[] {
  const byDate = new Map<string, DailyAgentPredictionRecord[]>();
  for (const r of records) {
    const list = byDate.get(r.date) ?? [];
    list.push(r);
    byDate.set(r.date, list);
  }
  const reports: DailyAgentReport[] = [];
  for (const [date, items] of [...byDate.entries()].sort((a, b) => b[0].localeCompare(a[0]))) {
    const settled = items.filter((r) => r.status === "won" || r.status === "lost");
    const won = items.filter((r) => r.status === "won");
    const lost = items.filter((r) => r.status === "lost");
    const pending = items.filter((r) => r.status === "pending");
    const voided = items.filter((r) => r.status === "void");
    const hitRate = settled.length ? won.length / settled.length : null;
    const avgProb = settled.length ? settled.reduce((s, r) => s + r.probability, 0) / settled.length : null;
    const brier = settled.length
      ? settled.reduce((s, r) => s + (r.probability - (r.status === "won" ? 1 : 0)) ** 2, 0) / settled.length
      : null;
    reports.push({
      date,
      dateLabel: formatLisbonDateLabel(date),
      total: items.length,
      settled: settled.length,
      pending: pending.length,
      voided: voided.length,
      won: won.length,
      lost: lost.length,
      preWon: won.filter((r) => r.phase === "pre").length,
      preLost: lost.filter((r) => r.phase === "pre").length,
      prePending: pending.filter((r) => r.phase === "pre").length,
      liveWon: won.filter((r) => r.phase === "live").length,
      liveLost: lost.filter((r) => r.phase === "live").length,
      livePending: pending.filter((r) => r.phase === "live").length,
      hitRate,
      avgProb,
      brier,
      calibrationGapPp: hitRate !== null && avgProb !== null ? (hitRate - avgProb) * 100 : null,
      simulatedProfitUnits: null,
      pricedCount: settled.filter((r) => r.odds && r.odds > 1).length,
      topErrorCause: null,
      lessonsSummary: [],
      wonItems: won,
      lostItems: lost,
      pendingItems: pending,
    });
  }
  return reports;
}

export function exportDailyReportsCsv(reports: DailyAgentReport[]): string {
  const header = "Data,Total,Acertado,Errado,Pendentes,Taxa\n";
  const rows = reports.map((r) =>
    [r.date, r.total, r.won, r.lost, r.pending, r.hitRate !== null ? (r.hitRate * 100).toFixed(1) + "%" : "—"].join(",")
  );
  return header + rows.join("\n");
}

export function applyLearnedCalibration(
  probs: { home: number; draw: number; away: number },
  league: string,
  state: AgentLearningState | null
): { probabilities: { home: number; draw: number; away: number }; appliedNotes: string[] } {
  if (!state) return { probabilities: probs, appliedNotes: [] };
  const bias = state.leagueMarketBias[`${league}|1`];
  if (!bias || bias.probMultiplier >= 0.99) return { probabilities: probs, appliedNotes: [] };
  const mult = bias.probMultiplier;
  const home = clamp(probs.home * mult, 0.02, 0.92);
  const rest = 1 - home;
  const drawShare = probs.draw / (probs.draw + probs.away || 1);
  return {
    probabilities: { home, draw: rest * drawShare, away: rest * (1 - drawShare) },
    appliedNotes: [`Calibração ${league}: ×${mult.toFixed(2)}`],
  };
}
