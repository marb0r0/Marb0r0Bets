import type { MatchDetail, MatchView } from "./football.ts";

export const LIVE_FORECAST_LEDGER_KEY = "marb0ro-bets:live-forecast-ledger:v1";

export type LiveMinuteWindow = "0-45'" | "45-70'" | "70-89'";

export type LiveForecastSnapshot = {
  id: string;
  matchId: string;
  match: string;
  league: string;
  kickoff: string;
  capturedAt: string;
  minute: number;
  minuteWindow: LiveMinuteWindow;
  scoreAtForecast: { home: number; away: number };
  market: string;
  selection: string;
  category: string;
  probability: number;
  fairOdds: number | null;
  studyScore: number;
  reliabilityScore: number;
  paceLabel: string;
  status: "pending" | "settled" | "void";
  outcome?: 0 | 1;
  finalScore?: { home: number; away: number };
  settledAt?: string;
};

export type LiveBucketSummary = {
  key: string;
  settled: number;
  hits: number;
  hitRate: number | null;
  avgProb: number | null;
  brier: number | null;
  logLoss: number | null;
  calibrationGapPp: number | null;
  degraded: boolean;
};

export type LiveLedgerSummary = {
  total: number;
  pending: number;
  settled: number;
  voided: number;
  hits: number;
  hitRate: number | null;
  avgProb: number | null;
  brier: number | null;
  logLoss: number | null;
  calibrationGapPp: number | null;
  byWindow: LiveBucketSummary[];
  byCategory: LiveBucketSummary[];
  degradedCategories: string[];
};

export function resolveLiveMinuteWindow(minute: number): LiveMinuteWindow | null {
  if (!Number.isFinite(minute) || minute < 0 || minute >= 90) return null;
  if (minute <= 45) return "0-45'";
  if (minute <= 70) return "45-70'";
  return "70-89'";
}

export function resolveLiveMarketOutcome(
  market: string,
  finalScore: { home: number; away: number },
  scoreAtForecast: { home: number; away: number },
  options?: { nextGoalSideAfterForecast?: "home" | "away" | "none" | null; homeName?: string; awayName?: string }
): boolean | null {
  const fh = finalScore.home;
  const fa = finalScore.away;
  if (
    !Number.isInteger(fh) ||
    !Number.isInteger(fa) ||
    fh < 0 ||
    fa < 0 ||
    fh < scoreAtForecast.home ||
    fa < scoreAtForecast.away
  ) {
    return null;
  }
  const total = fh + fa;
  const deltaH = fh - scoreAtForecast.home;
  const deltaA = fa - scoreAtForecast.away;
  const deltaTotal = deltaH + deltaA;

  switch (market) {
    case "1":
      return fh > fa;
    case "X":
      return fh === fa;
    case "2":
      return fa > fh;
    case "1X":
      return fh >= fa;
    case "X2":
      return fa >= fh;
    case "12":
      return fh !== fa;
    case "BTTS — Sim":
      return fh >= 1 && fa >= 1;
    case "BTTS — Não":
      return fh === 0 || fa === 0;
    case "Casa over 0,5":
      return fh >= 1;
    case "Casa over 1,5":
      return fh >= 2;
    case "Fora over 0,5":
      return fa >= 1;
    case "Fora over 1,5":
      return fa >= 2;
    case "Casa sem sofrer":
      return fa === 0;
    case "Fora sem sofrer":
      return fh === 0;
    case "Casa vence sem sofrer":
      return fh > fa && fa === 0;
    case "Fora vence sem sofrer":
      return fa > fh && fh === 0;
    case "Casa -1":
      return fh - fa >= 2;
    case "Fora -1":
      return fa - fh >= 2;
    case "Casa +1 (incl. empate)":
      return fh - fa >= -1;
    case "Fora +1 (incl. empate)":
      return fa - fh >= -1;
    case "0–1 golos":
      return total <= 1;
    case "2–3 golos":
      return total >= 2 && total <= 3;
    case "4+ golos":
      return total >= 4;
    case "Mais 0,5 golos restantes":
      return deltaTotal >= 1;
    case "Mais 1,5 golos restantes":
      return deltaTotal >= 2;
    case "Mais 2,5 golos restantes":
      return deltaTotal >= 3;
    case "Menos 1,5 golos restantes":
      return deltaTotal <= 1;
    case "Sem mais golos até ao fim":
      return deltaTotal === 0;
    case "Casa vence o resto do jogo":
      return deltaH > deltaA;
    case "Fora vence o resto do jogo":
      return deltaA > deltaH;
    default: {
      const overMatch = market.match(/^Over\s+(\d+),5$/i);
      if (overMatch) return total > Number(overMatch[1]) + 0.5;
      const underMatch = market.match(/^Under\s+(\d+),5$/i);
      if (underMatch) return total < Number(underMatch[1]) + 0.5;

      if (market.startsWith("Próximo golo:")) {
        if (deltaTotal === 0) return false;
        const target = market.slice("Próximo golo:".length).trim().toLowerCase();
        const homeName = (options?.homeName ?? "").trim().toLowerCase();
        const awayName = (options?.awayName ?? "").trim().toLowerCase();
        // Unambiguous single-side scoring after snapshot
        if (deltaH > 0 && deltaA === 0) {
          if (homeName && target === homeName) return true;
          if (awayName && target === awayName) return false;
        }
        if (deltaA > 0 && deltaH === 0) {
          if (awayName && target === awayName) return true;
          if (homeName && target === homeName) return false;
        }
        if (options?.nextGoalSideAfterForecast === "home") {
          if (homeName && target === homeName) return true;
          if (awayName && target === awayName) return false;
        }
        if (options?.nextGoalSideAfterForecast === "away") {
          if (awayName && target === awayName) return true;
          if (homeName && target === homeName) return false;
        }
        return null;
      }
      return null;
    }
  }
}

export function loadLiveLedger(storage: Storage): LiveForecastSnapshot[] {
  try {
    const raw = storage.getItem(LIVE_FORECAST_LEDGER_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter(
          (x): x is LiveForecastSnapshot =>
            Boolean(
              x &&
                typeof x.id === "string" &&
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

export function saveLiveLedger(storage: Storage, records: LiveForecastSnapshot[]): void {
  try {
    storage.setItem(LIVE_FORECAST_LEDGER_KEY, JSON.stringify(records.slice(-3000)));
  } catch {
    // storage may be unavailable
  }
}

export function captureLiveSnapshot(
  current: LiveForecastSnapshot[],
  input: Omit<LiveForecastSnapshot, "id" | "minuteWindow" | "capturedAt" | "status"> & {
    capturedAt?: string;
  }
): { records: LiveForecastSnapshot[]; added: boolean } {
  const minuteWindow = resolveLiveMinuteWindow(input.minute);
  if (!minuteWindow) return { records: current, added: false };
  if (input.reliabilityScore < 50) return { records: current, added: false };
  if (!Number.isFinite(input.probability) || input.probability < 0.05 || input.probability > 0.96) {
    return { records: current, added: false };
  }
  const id = `${input.matchId}:${minuteWindow}`;
  if (current.some((x) => x.id === id)) {
    return { records: current, added: false };
  }
  const entry: LiveForecastSnapshot = {
    ...input,
    id,
    minuteWindow,
    capturedAt: input.capturedAt ?? new Date().toISOString(),
    status: "pending",
  };
  return { records: [...current, entry].slice(-3000), added: true };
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

export function settleLiveSnapshots(
  current: LiveForecastSnapshot[],
  matches: MatchView[],
  detailsById?: Record<string, MatchDetail>
): { records: LiveForecastSnapshot[]; settledCount: number } {
  if (!current.length || !matches.length) return { records: current, settledCount: 0 };
  const finishedById = new Map<string, MatchView>();
  for (const m of matches) {
    if (
      m.phase === "post" &&
      m.homeScore !== null &&
      m.awayScore !== null &&
      Number.isInteger(m.homeScore) &&
      Number.isInteger(m.awayScore)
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
    const nextGoalSide = inferNextGoalSideAfterMinute(detailsById?.[match.id], rec.minute);
    const resolved = resolveLiveMarketOutcome(
      rec.market,
      { home: match.homeScore, away: match.awayScore },
      rec.scoreAtForecast,
      {
        nextGoalSideAfterForecast: nextGoalSide,
        homeName: match.home,
        awayName: match.away,
      }
    );
    settledCount++;
    if (resolved === null) {
      return {
        ...rec,
        status: "void" as const,
        finalScore: { home: match.homeScore, away: match.awayScore },
        settledAt: nowIso,
      };
    }
    return {
      ...rec,
      status: "settled" as const,
      outcome: (resolved ? 1 : 0) as 0 | 1,
      finalScore: { home: match.homeScore, away: match.awayScore },
      settledAt: nowIso,
    };
  });

  return settledCount > 0 ? { records: next, settledCount } : { records: current, settledCount: 0 };
}

function summarizeBucket(key: string, items: LiveForecastSnapshot[]): LiveBucketSummary {
  const valid = items.filter(
    (x) => x.status === "settled" && (x.outcome === 0 || x.outcome === 1)
  );
  if (!valid.length) {
    return {
      key,
      settled: 0,
      hits: 0,
      hitRate: null,
      avgProb: null,
      brier: null,
      logLoss: null,
      calibrationGapPp: null,
      degraded: false,
    };
  }
  let hits = 0;
  let sumProb = 0;
  let sumBrier = 0;
  let sumLogLoss = 0;
  for (const r of valid) {
    const p = Math.min(0.999, Math.max(0.001, r.probability));
    const y = r.outcome === 1 ? 1 : 0;
    hits += y;
    sumProb += p;
    sumBrier += (p - y) * (p - y);
    sumLogLoss += -(y * Math.log(p) + (1 - y) * Math.log(1 - p));
  }
  const n = valid.length;
  const hitRate = hits / n;
  const avgProb = sumProb / n;
  const brier = sumBrier / n;
  const logLoss = sumLogLoss / n;
  const calibrationGapPp = (hitRate - avgProb) * 100;
  const degraded = n >= 12 && (brier > 0.27 || calibrationGapPp < -12);

  return {
    key,
    settled: n,
    hits,
    hitRate: Number(hitRate.toFixed(4)),
    avgProb: Number(avgProb.toFixed(4)),
    brier: Number(brier.toFixed(4)),
    logLoss: Number(logLoss.toFixed(4)),
    calibrationGapPp: Number(calibrationGapPp.toFixed(1)),
    degraded,
  };
}

export function summarizeLiveLedger(records: LiveForecastSnapshot[]): LiveLedgerSummary {
  const pending = records.filter((r) => r.status === "pending").length;
  const voided = records.filter((r) => r.status === "void").length;
  const overall = summarizeBucket("all", records);

  const windows: LiveMinuteWindow[] = ["0-45'", "45-70'", "70-89'"];
  const byWindow = windows.map((w) =>
    summarizeBucket(
      w,
      records.filter((r) => r.minuteWindow === w)
    )
  );

  const categories = Array.from(new Set(records.map((r) => r.category))).sort((a, b) =>
    a.localeCompare(b)
  );
  const byCategory = categories
    .map((cat) =>
      summarizeBucket(
        cat,
        records.filter((r) => r.category === cat)
      )
    )
    .filter((b) => b.settled > 0)
    .sort((a, b) => b.settled - a.settled);

  const degradedCategories = byCategory.filter((c) => c.degraded).map((c) => c.key);

  return {
    total: records.length,
    pending,
    settled: overall.settled,
    voided,
    hits: overall.hits,
    hitRate: overall.hitRate,
    avgProb: overall.avgProb,
    brier: overall.brier,
    logLoss: overall.logLoss,
    calibrationGapPp: overall.calibrationGapPp,
    byWindow,
    byCategory,
    degradedCategories,
  };
}
