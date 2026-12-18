/**
 * Regras operacionais do tipster (disciplina, filtros e checklist).
 */
import type { ConfidenceGrade } from "./tipster-engine.ts";

export const TIPSTER_DISCIPLINE_KEY = "marb0ro-bets:tipster-discipline:v1";

export type DisciplineState = {
  dailyTips: Record<string, number>;
  consecutiveLosses: number;
  pausedUntil: string | null;
  pauseReason: string | null;
  updatedAt: string;
};

export type TipsterRulesConfig = {
  maxActionableTipsPerDay: number;
  minHoursToKickoff: number;
  oddSweetMin: number;
  oddSweetMax: number;
  maxSameLeagueTips: number;
  sameLeagueStakeFactor: number;
  leagueBanRoi: number;
  leagueBanMinSample: number;
  losingStreakPause: number;
  pauseHours: number;
  drawdownPausePct: number;
  allowedMarkets: Array<"1" | "X" | "2">;
};

export const DEFAULT_TIPSTER_RULES: TipsterRulesConfig = {
  maxActionableTipsPerDay: 3,
  minHoursToKickoff: 3,
  oddSweetMin: 1.6,
  oddSweetMax: 2.2,
  maxSameLeagueTips: 1,
  sameLeagueStakeFactor: 0.7,
  leagueBanRoi: -0.05,
  leagueBanMinSample: 30,
  losingStreakPause: 5,
  pauseHours: 48,
  drawdownPausePct: 0.08,
  allowedMarkets: ["1", "X", "2"],
};

export interface SimpleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const todayKey = (now = Date.now()) => {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function defaultDiscipline(): DisciplineState {
  return {
    dailyTips: {},
    consecutiveLosses: 0,
    pausedUntil: null,
    pauseReason: null,
    updatedAt: new Date().toISOString(),
  };
}

export function loadDiscipline(storage: SimpleStorage): DisciplineState {
  try {
    const raw = storage.getItem(TIPSTER_DISCIPLINE_KEY);
    if (!raw) return defaultDiscipline();
    const p = JSON.parse(raw) as Partial<DisciplineState>;
    return {
      dailyTips: p.dailyTips && typeof p.dailyTips === "object" ? p.dailyTips : {},
      consecutiveLosses: Number(p.consecutiveLosses) || 0,
      pausedUntil: typeof p.pausedUntil === "string" ? p.pausedUntil : null,
      pauseReason: typeof p.pauseReason === "string" ? p.pauseReason : null,
      updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : new Date().toISOString(),
    };
  } catch {
    return defaultDiscipline();
  }
}

export function saveDiscipline(
  storage: SimpleStorage,
  state: DisciplineState,
  opts?: { preserveUpdatedAt?: boolean }
): DisciplineState {
  const preservedTime =
    opts?.preserveUpdatedAt &&
    typeof state.updatedAt === "string" &&
    Number.isFinite(Date.parse(state.updatedAt))
      ? state.updatedAt
      : new Date().toISOString();
  const next = { ...state, updatedAt: preservedTime };
  try {
    storage.setItem(TIPSTER_DISCIPLINE_KEY, JSON.stringify(next));
  } catch {
    // storage unavailable
  }
  return next;
}

export function isPaused(state: DisciplineState, now = Date.now()): boolean {
  if (!state.pausedUntil) return false;
  const t = Date.parse(state.pausedUntil);
  return Number.isFinite(t) && t > now;
}

export function registerActionableTip(storage: SimpleStorage): DisciplineState {
  const state = loadDiscipline(storage);
  const day = todayKey();
  const dailyTips = { ...state.dailyTips, [day]: (state.dailyTips[day] ?? 0) + 1 };
  return saveDiscipline(storage, { ...state, dailyTips });
}

export function registerTipResult(
  storage: SimpleStorage,
  won: boolean,
  cfg: TipsterRulesConfig = DEFAULT_TIPSTER_RULES
): DisciplineState {
  const state = loadDiscipline(storage);
  if (won) {
    return saveDiscipline(storage, {
      ...state,
      consecutiveLosses: 0,
      pausedUntil: null,
      pauseReason: null,
    });
  }
  const consecutiveLosses = state.consecutiveLosses + 1;
  let pausedUntil = state.pausedUntil;
  let pauseReason = state.pauseReason;
  if (consecutiveLosses >= cfg.losingStreakPause) {
    pausedUntil = new Date(Date.now() + cfg.pauseHours * 3600_000).toISOString();
    pauseReason = `${consecutiveLosses} derrotas seguidas — pausa de ${cfg.pauseHours}h.`;
  }
  return saveDiscipline(storage, { ...state, consecutiveLosses, pausedUntil, pauseReason });
}

export function pauseForDrawdown(
  storage: SimpleStorage,
  drawdownPct: number,
  cfg: TipsterRulesConfig = DEFAULT_TIPSTER_RULES
): DisciplineState {
  const state = loadDiscipline(storage);
  if (!Number.isFinite(drawdownPct) || drawdownPct < cfg.drawdownPausePct) return state;
  return saveDiscipline(storage, {
    ...state,
    pausedUntil: new Date(Date.now() + cfg.pauseHours * 3600_000).toISOString(),
    pauseReason: `Drawdown ${(drawdownPct * 100).toFixed(1)}% ≥ ${(cfg.drawdownPausePct * 100).toFixed(0)}% — pausa ${cfg.pauseHours}h.`,
  });
}

export type CandidateLike = {
  matchId: string;
  league: string;
  market: "1" | "X" | "2";
  odds: number;
  kickoff: string;
  grade: ConfidenceGrade;
  edge: number;
  expectedValue: number;
  probability: number;
  consensusPct?: number | null;
  historicalMatches?: number;
  recommendedStakePct: number;
};

export type RuleDecision = {
  accept: boolean;
  stakeFactor: number;
  reasons: string[];
  cautions: string[];
  checklist: Array<{ id: string; label: string; ok: boolean }>;
  transparencyScore: number;
};

function hoursToKickoff(kickoff: string, now: number): number | null {
  const t = Date.parse(kickoff);
  if (!Number.isFinite(t)) return null;
  return (t - now) / 3600_000;
}

/** Máx 1 tip por liga e 2 por janela de 3h (correlação). */
function filterCorrelatedLocal<T extends { matchId: string; league: string; kickoff: string; expectedValue: number }>(
  candidates: T[],
  maxPerLeague = 1
): T[] {
  const sorted = [...candidates].sort((a, b) => b.expectedValue - a.expectedValue);
  const out: T[] = [];
  const leagueCount = new Map<string, number>();
  const hourBuckets = new Map<string, number>();
  for (const c of sorted) {
    const day = c.kickoff.slice(0, 10);
    const hour = new Date(c.kickoff).getUTCHours();
    const bucket = `${day}|${Number.isFinite(hour) ? Math.floor(hour / 3) : "invalid"}`;
    const lc = leagueCount.get(c.league) ?? 0;
    const hc = hourBuckets.get(bucket) ?? 0;
    if (lc >= maxPerLeague) continue;
    if (hc >= 2) continue;
    leagueCount.set(c.league, lc + 1);
    hourBuckets.set(bucket, hc + 1);
    out.push(c);
  }
  return out;
}

export function transparencyScore(c: CandidateLike, consensusPct: number | null, now = Date.now()): number {
  let s = 0;
  s += Math.min(25, (c.historicalMatches ?? 0) >= 25 ? 25 : ((c.historicalMatches ?? 0) / 25) * 25);
  s += Math.min(25, Math.max(0, c.edge) / 0.12 * 25);
  s += consensusPct !== null ? Math.min(25, consensusPct * 25) : 8;
  const h = hoursToKickoff(c.kickoff, now);
  s += h !== null && h >= 3 ? 15 : h !== null && h >= 1 ? 8 : 0;
  if (c.grade === "A+") s += 10;
  else if (c.grade === "A") s += 6;
  else if (c.grade === "B") s += 2;
  return Math.round(Math.max(0, Math.min(100, s)));
}

export function evaluateCandidateRules(
  c: CandidateLike,
  ctx: {
    discipline: DisciplineState;
    selectedLeaguesToday: string[];
    leagueRoi?: { roi: number; sample: number } | null;
    onlyAPlus?: boolean;
    now?: number;
    cfg?: TipsterRulesConfig;
  }
): RuleDecision {
  const cfg = ctx.cfg ?? DEFAULT_TIPSTER_RULES;
  const now = ctx.now ?? Date.now();
  const reasons: string[] = [];
  const cautions: string[] = [];
  let stakeFactor = 1;
  let accept = true;
  const day = todayKey(now);
  const tipsToday = ctx.discipline.dailyTips[day] ?? 0;
  const paused = isPaused(ctx.discipline, now);
  const hours = hoursToKickoff(c.kickoff, now);
  const consensus = c.consensusPct ?? null;

  if (!Number.isFinite(c.odds) || c.odds <= 1) {
    return {
      accept: false,
      stakeFactor: 0,
      reasons: [],
      cautions: ["Odd inválida."],
      checklist: [{ id: "odds", label: "Odd inválida", ok: false }],
      transparencyScore: 0,
    };
  }
  if (!Number.isFinite(c.probability) || c.probability < 0 || c.probability > 1) {
    return {
      accept: false,
      stakeFactor: 0,
      reasons: [],
      cautions: ["Probabilidade inválida."],
      checklist: [{ id: "prob", label: "Probabilidade inválida", ok: false }],
      transparencyScore: 0,
    };
  }

  const checklist = [
    { id: "pause", label: paused ? `Em pausa: ${ctx.discipline.pauseReason ?? "disciplina"}` : "Sem pausa ativa", ok: !paused },
    { id: "daily", label: `Tips A+/A hoje: ${tipsToday}/${cfg.maxActionableTipsPerDay}`, ok: tipsToday < cfg.maxActionableTipsPerDay },
    {
      id: "kickoff",
      label: hours === null ? "Kickoff inválido" : hours >= cfg.minHoursToKickoff ? `≥${cfg.minHoursToKickoff}h (${hours.toFixed(1)}h)` : `Poucas horas (${hours.toFixed(1)}h)`,
      ok: hours !== null && hours >= cfg.minHoursToKickoff,
    },
    { id: "market", label: `Mercado ${c.market} permitido`, ok: cfg.allowedMarkets.includes(c.market) },
    { id: "odds", label: `Odd ${c.odds.toFixed(2)} (sweet ${cfg.oddSweetMin}–${cfg.oddSweetMax})`, ok: c.odds >= cfg.oddSweetMin && c.odds <= cfg.oddSweetMax },
    {
      id: "league",
      label: ctx.leagueRoi && ctx.leagueRoi.sample >= cfg.leagueBanMinSample ? `ROI liga ${(ctx.leagueRoi.roi * 100).toFixed(1)}%` : "ROI liga sem amostra ban",
      ok: !(ctx.leagueRoi && ctx.leagueRoi.sample >= cfg.leagueBanMinSample && ctx.leagueRoi.roi <= cfg.leagueBanRoi),
    },
    { id: "grade", label: ctx.onlyAPlus ? `Só A+ (${c.grade})` : `Grau ${c.grade}`, ok: ctx.onlyAPlus ? c.grade === "A+" : c.grade === "A+" || c.grade === "A" || c.grade === "B" },
  ];

  if (paused) { accept = false; cautions.push(ctx.discipline.pauseReason ?? "Pausa disciplinar."); }
  if (tipsToday >= cfg.maxActionableTipsPerDay && (c.grade === "A+" || c.grade === "A")) { accept = false; cautions.push(`Limite diário ${cfg.maxActionableTipsPerDay} tips.`); }
  if (hours === null || hours < cfg.minHoursToKickoff) { accept = false; cautions.push(`<${cfg.minHoursToKickoff}h ao kickoff ou data inválida.`); }
  if (!cfg.allowedMarkets.includes(c.market)) { accept = false; cautions.push("Mercado fora da whitelist."); }
  if (ctx.onlyAPlus && c.grade !== "A+") { accept = false; cautions.push("Modo só A+."); }
  if (ctx.leagueRoi && ctx.leagueRoi.sample >= cfg.leagueBanMinSample && ctx.leagueRoi.roi <= cfg.leagueBanRoi) {
    accept = false; cautions.push(`Liga banida ROI ${(ctx.leagueRoi.roi * 100).toFixed(1)}%.`);
  }
  if (c.odds < cfg.oddSweetMin || c.odds > cfg.oddSweetMax) { stakeFactor *= 0.6; cautions.push("Odd fora do sweet spot — stake ×0.6."); }
  else reasons.push("Odd no sweet spot.");
  const sameLeague = ctx.selectedLeaguesToday.filter((l) => l === c.league).length;
  if (sameLeague >= cfg.maxSameLeagueTips) { stakeFactor *= cfg.sameLeagueStakeFactor; cautions.push(`Mesma liga — stake ×${cfg.sameLeagueStakeFactor}.`); }
  if (c.grade === "A+" || c.grade === "A") reasons.push(`Grau ${c.grade}.`);
  if (consensus !== null && Number.isFinite(consensus) && consensus >= 0.72) reasons.push(`Consenso ${(consensus * 100).toFixed(0)}%.`);
  const score = transparencyScore(c, consensus !== null && Number.isFinite(consensus) ? consensus : null, now);
  if (score >= 70) reasons.push(`Transparência ${score}/100.`);
  else cautions.push(`Transparência ${score}/100.`);

  return { accept, stakeFactor: Math.max(0.25, Math.min(1, stakeFactor)), reasons, cautions, checklist, transparencyScore: score };
}

export function applyTipsterRulesToCandidates<T extends CandidateLike>(
  candidates: T[],
  ctx: {
    discipline: DisciplineState;
    leagueRoiMap?: Record<string, { roi: number; sample: number }>;
    onlyAPlus?: boolean;
    now?: number;
    cfg?: TipsterRulesConfig;
    skipCorrelationFilter?: boolean;
  }
): Array<T & { ruleDecision: RuleDecision; recommendedStakePct: number }> {
  if (!Array.isArray(candidates)) return [];
  const ranked = ctx.skipCorrelationFilter ? candidates : filterCorrelatedLocal(candidates, 1);
  const selectedLeagues: string[] = [];
  const out: Array<T & { ruleDecision: RuleDecision; recommendedStakePct: number }> = [];
  for (const c of ranked) {
    if (!c || typeof c.matchId !== "string") continue;
    const decision = evaluateCandidateRules(c, {
      discipline: ctx.discipline,
      selectedLeaguesToday: selectedLeagues,
      leagueRoi: ctx.leagueRoiMap?.[c.league] ?? null,
      onlyAPlus: ctx.onlyAPlus,
      now: ctx.now,
      cfg: ctx.cfg,
    });
    if (!decision.accept) continue;
    if (c.grade === "A+" || c.grade === "A") selectedLeagues.push(c.league);
    const stakePct = Number.isFinite(c.recommendedStakePct)
      ? Math.max(0, c.recommendedStakePct * decision.stakeFactor)
      : 0;
    out.push({ ...c, ruleDecision: decision, recommendedStakePct: stakePct });
  }
  return out;
}
